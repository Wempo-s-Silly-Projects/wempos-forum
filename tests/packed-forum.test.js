// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// An old forum kept in packs, end to end: it goes in the way the import page
// sends it, and then people read it, write to it and moderate it.
import assert from "node:assert/strict";
import { createHash, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { assertNewUsernameAllowed } from "../api/session.js";
import { UNLISTED_ADDONS } from "../public/js/import-readers/addons.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { runPackedUpload, sendForum } from "../public/js/import-readers/upload-run.js";
import { wakeForWrite } from "../api/packed/wake.js";
import { answer, call, count, fileOf, importWorld, ORIGIN, row, seedPost, seedUser, send as sendRaw, session } from "./helpers/import.js";

const MYBB = readFileSync(new URL("./fixtures/import-mybb/mybb18-phpmyadmin.sql", import.meta.url));
const REQUEST = {
  source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", harmlessAddons: [UNLISTED_ADDONS], sampleMatches: true,
  consent: { ownerOfForum: true, membersTold: true },
};
const START = 1_200_000_000;

const world = async (fill) => {
  const made = await importWorld();
  row(made.env, "INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('bulk-actions', 1, 1)");
  forgetOwnerConfig();
  const live = seedUser(made.env, { username: "newcomer" });
  const result = await fill(made);
  const as = await session(made.env, live);
  const get = async (path, who) => answer(await call(made.env, path, { as: who ?? {} }));
  const send = (path, body = {}, who = as, method = "POST") => call(made.env, path, { method, as: who, body });
  const first = Number(row(made.env, "SELECT first_post FROM packed_forums").first_post);
  return { ...made, live, as, result, get, send, first };
};
const mybbWorld = () => world(({ io }) => runPackedUpload(fileOf(MYBB), REQUEST, io));

/** Topics as { by, pinned, locked, replies: [[author, answers which reply (0 = the topic), text], ...] }. */
async function* batchesOf(topics) {
  const people = ["ann", "ben", "cat", "dan"];
  yield {
    places: [{ sourceId: "1", name: "Chatter", kind: "forum" }], missing: [], posts: [],
    members: people.map((name, index) => ({ sourceId: String(index), displayName: name, sourceUsername: name, joinedAt: START, isBot: false, anonymise: false })),
  };
  for (const [number, { by = "ann", replies = [], ...topic }] of topics.entries()) {
    const id = (n) => String((number + 1) * 1000 + n);
    const post = (n, author, more) => ({
      sourceId: id(n), placeId: "1", authorId: String(people.indexOf(author)), createdAt: START + number * 1000 + n, editedAt: null, images: [], reactions: [],
      topicId: id(0), replyToId: null, sourceTopicId: String(number + 1), sourceTopicAliases: [], ...more,
    });
    yield {
      places: [], members: [], missing: [],
      posts: [
        post(0, by, { body: `topic ${number}`, title: null, ...topic }),
        ...replies.map(([author, to, body], index) => post(index + 1, author, { body, replyToId: id(to) })),
      ],
    };
  }
}
const topicWorld = (topics) => world(async ({ io }) => sendForum(await readForum(batchesOf(topics)), { ...REQUEST, fileBytes: 1 }, io));
const save = (send, id, who) => send(`/api/posts/${id}/bookmark`, {}, who, "PUT");
const bodies = (posts) => posts.map(({ body }) => body);

test("a backup becomes packs, and no post costs a row", async () => {
  const { env, result } = await mybbWorld();
  assert.equal(row(env, "SELECT status FROM packed_forums").status, "open");
  assert.deepEqual([result.summary.posts, result.summary.topics, result.summary.members], [5, 3, 5], "and the member who never posted");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_threads"), 1);
  // Only the thread that was pinned over there is awake.
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts"), 3);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts WHERE pinned_at IS NOT NULL"), 1);
});

test("a guest opens a packed thread like any other", async () => {
  const { get, first } = await topicWorld([{ locked: true, replies: [["ben", 0, "one"], ["cat", 1, "under one"], ["dan", 0, "two"]] }]);
  const post = await get(`/api/posts/${first}`);
  assert.deepEqual([post.body, post.author.username, post.locked, post.replyCount], ["topic 0", "ann", true, undefined]);
  assert.deepEqual(bodies(post.replies), ["one", "two"]);
  assert.deepEqual(post.replies.map(({ subReplyCount }) => subReplyCount), [1, 0]);
  const { replies } = await get(`/api/posts/${post.replies[0].id}/replies`);
  assert.deepEqual(bodies(replies), ["under one"]);
});

test("the feeds list packed threads in with the new ones, page after page", async () => {
  const { env, live, get } = await topicWorld(Array.from({ length: 45 }, (_, n) => ({ replies: n % 2 ? [["ben", 0, "hi"]] : [] })));
  seedPost(env, { authorId: live, body: "brand new" });
  const newestFirst = ["brand new", ...Array.from({ length: 45 }, (_, n) => `topic ${44 - n}`)];
  for (const query of ["", "sort=new&", "board=general&"]) {
    const seen = [];
    for (let before = ""; before !== null;) {
      const page = await get(`/api/posts?${query}${before && `before=${before}`}`);
      seen.push(...page.posts);
      before = page.nextBefore;
    }
    assert.deepEqual(bodies(seen), newestFirst, query);
    assert.deepEqual(seen.slice(1, 3).map(({ replyCount }) => replyCount), [0, 1]);
  }
  const { posts } = await get("/api/posts?unanswered=1");
  assert.deepEqual(bodies(posts).slice(0, 3), ["brand new", "topic 44", "topic 42"]);
});

test("a reply wakes a short thread, and it goes on as if nothing happened", async () => {
  const { env, get, send, first } = await topicWorld([{ replies: [["ben", 0, "one"], ["cat", 1, "under one"]] }, {}]);
  const before = await get(`/api/posts/${first}`);
  const answered = await send(`/api/posts/${first}/replies`, { body: "still here in 2026?" });
  assert.equal(answered.status, 201, await answered.clone().text());
  const after = await get(`/api/posts/${first}`);
  assert.deepEqual(bodies(after.replies), ["one", "still here in 2026?"]);
  assert.deepEqual(after.replies[0], before.replies[0]);
  assert.equal(count(env, "SELECT is_whole AS n FROM packed_awake"), 1);
  const { posts } = await get("/api/posts");
  assert.deepEqual(posts.map(({ body, replyCount }) => [body, replyCount]), [["topic 0", 3], ["topic 1", 0]]);
});

const LONG = [{ replies: Array.from({ length: 200 }, (_, n) => (n % 4 === 1 ? ["cat", n, `under ${n}`] : ["ben", 0, `reply ${n + 1}`])) }, {}];

test("a bookmark in a long thread wakes only what it has to", async () => {
  const { env, get, send, first } = await topicWorld(LONG);
  const before = await get(`/api/posts/${first}`);
  const saved = before.replies.at(-1);
  const answered = await save(send, saved.id);
  assert.ok(answered.ok, await answered.clone().text());
  assert.ok(count(env, "SELECT COUNT(*) AS n FROM posts") <= 3);
  const after = await get(`/api/posts/${first}`);
  assert.deepEqual(bodies(after.replies), bodies(before.replies));
  assert.deepEqual(after.replies.map(({ subReplyCount }) => subReplyCount), before.replies.map(({ subReplyCount }) => subReplyCount));
  assert.equal(after.repliesNextBefore, before.repliesNextBefore);
  assert.deepEqual((await get("/api/posts")).posts.map(({ replyCount }) => replyCount), [0, 200]);
});

test("two people waking the same long thread at once lose nothing", async () => {
  const { get, send, first } = await topicWorld(LONG);
  const { replies } = await get(`/api/posts/${first}`);
  await Promise.all(replies.slice(0, 4).map(({ id }) => save(send, id)));
  assert.deepEqual((await get("/api/posts")).posts.map(({ replyCount }) => replyCount), [0, 200]);
});

test("guests and people who can't see a post wake nothing", async () => {
  const { env, send, first } = await topicWorld([{}]);
  await save(send, first, {});
  await save(send, first, await session(env));
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts"), 0);
});

// ann opens topic 0; ben answers it, cat answers ben, dan answers the topic.
const FAMILY = [{ replies: [["ben", 0, "from ben"], ["cat", 1, "cat to ben"], ["dan", 0, "from dan"]] }, { by: "ben" }, { by: "dan" }];
const idOf = async (get, first, name) => (await get(`/api/posts/${first}`)).replies.find(({ author }) => author.username === name).author.id;
const feedOf = async (get, who) => (await get("/api/posts", who)).posts.map(({ body, replyCount }) => [body, replyCount]);

test("a ban hides a member's old posts and everything under them", async () => {
  const { env, owner, get, send, first } = await topicWorld(FAMILY);
  const ben = await idOf(get, first, "ben");
  const banned = await send(`/api/admin/users/${ben}/bans`, { reason: "spam from 2009" }, owner);
  assert.equal(banned.status, 201, await banned.clone().text());
  assert.deepEqual(bodies((await get(`/api/posts/${first}`)).replies), ["from dan"]);
  assert.deepEqual(await feedOf(get), [["topic 2", 0], ["topic 0", 1]]);
  for (const id of [first + 1, first + 2, first + 4]) assert.equal((await call(env, `/api/posts/${id}`)).status, 404, `post ${id}`);
});

test("a block works both ways on old posts", async () => {
  const { as, get, send, first } = await topicWorld(FAMILY);
  const dan = await idOf(get, first, "dan");
  const blocked = await send(`/api/users/${dan}/block`);
  assert.ok(blocked.ok, await blocked.clone().text());
  assert.deepEqual(bodies((await get(`/api/posts/${first}`, as)).replies), ["from ben"]);
  assert.deepEqual(await feedOf(get, as), [["topic 1", 0], ["topic 0", 2]]);
  assert.deepEqual(await feedOf(get), [["topic 2", 0], ["topic 1", 0], ["topic 0", 3]]);
});

test("a hidden old post is gone for everyone but staff, in short and long threads", async () => {
  for (const topics of [FAMILY, LONG]) {
    const { env, owner, as, get, send, first } = await topicWorld(topics);
    const hidden = await send("/api/admin/bulk-hide", { ids: [first + 1], reason: "not nice" }, owner);
    assert.ok(hidden.ok, await hidden.clone().text());
    for (const id of [first + 1, first + 2]) {
      assert.equal((await call(env, `/api/posts/${id}`)).status, 404, `post ${id}`);
      assert.equal((await call(env, `/api/posts/${id}`, { as })).status, 404, `post ${id}`);
    }
    assert.ok(!JSON.stringify(await get("/api/posts")).includes("from ben"));
  }
});

test("a removed post never comes back out of its pack", async () => {
  const { env, get, send, first } = await topicWorld(FAMILY);
  await save(send, first + 1);
  row(env, "DELETE FROM posts WHERE id = ?", first + 1);
  await save(send, first + 1);
  await save(send, first + 2);
  assert.deepEqual(bodies((await get(`/api/posts/${first}`)).replies), ["from dan"]);
  row(env, "DELETE FROM posts WHERE id = ?", first);
  assert.equal((await call(env, `/api/posts/${first}`)).status, 404);
  assert.equal((await call(env, `/api/posts/${first + 3}`)).status, 404);
  assert.deepEqual(await feedOf(get), [["topic 2", 0], ["topic 1", 0]]);
});

test("a closed account takes its packed posts along", async () => {
  const { env, get, send, first } = await topicWorld(FAMILY);
  const ben = await idOf(get, first, "ben");
  await send(`/api/users/${ben}/block`);
  row(env, "DELETE FROM users WHERE id = ?", ben);
  assert.deepEqual(bodies((await get(`/api/posts/${first}`)).replies), ["from dan"]);
  assert.deepEqual(await feedOf(get), [["topic 2", 0], ["topic 0", 1]]);
  await save(send, first);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM users WHERE id = ?", ben), 0);
  assert.deepEqual(await feedOf(get), [["topic 2", 0], ["topic 0", 1]]);
});

test("a report on an old post reaches staff", async () => {
  const { env, send, first } = await topicWorld(FAMILY);
  const sent = await send(`/api/posts/${first + 2}/reports`, { reason: "spam", details: "still spam" });
  assert.ok(sent.ok, await sent.clone().text());
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM reports"), 1);
});

test("old links lead to the packed post, before and after it wakes", async () => {
  const { env, send, first } = await topicWorld(FAMILY);
  const old = async (path) => (await call(env, path, { headers: { Accept: "text/html", "Sec-Fetch-Dest": "document" } })).headers.get("Location");
  const wanted = [["/showthread.php?tid=1", `/posts/${first}`], ["/forum/showthread.php?tid=1&pid=1002", `/posts/${first}#reply-${first + 2}`], ["/showthread.php?tid=99", null]];
  for (const [path, place] of wanted) assert.equal(await old(path), place, path);
  await save(send, first + 1);
  for (const [path, place] of wanted) assert.equal(await old(path), place, path);
});

const signIn = async (env, username, password) => {
  const as = await session(env);
  let answered = await call(env, "/api/auth/login", { method: "POST", as, body: { username, password } });
  let steps = 1;
  for (let sent = await answered.clone().json(); sent.keepGoing; sent = await answered.clone().json()) {
    answered = await call(env, "/api/auth/login", { method: "POST", as, body: { username, password, keepGoing: sent.keepGoing } });
    steps += 1;
  }
  return { status: answered.status, steps, body: await answered.json() };
};
const passwordWorld = (hash) => world(async ({ io }) => sendForum(await readForum((async function* () {
  for await (const batch of batchesOf([{}])) yield { ...batch, members: batch.members.map((member) => ({ ...member, sourceUsername: `${member.displayName} the Great`, passwordHash: hash })) };
})()), { ...REQUEST, fileBytes: 1 }, io));
const md5 = (text) => createHash("md5").update(text).digest("hex");

test("an old member signs in with the old password, by either name, and keeps their posts", async () => {
  const { env, get, first } = await passwordWorld({ scheme: "mybb-md5", hash: md5(md5("salty") + md5("hunter2")), salt: "salty" });
  assert.equal((await signIn(env, "ann", "hunter3")).status, 401);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM users WHERE username = 'ann'"), 0);
  const { status, body } = await signIn(env, "Ann the Great", "hunter2");
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.user.username, "ann");
  assert.equal((await get(`/api/posts/${first}`)).author.id, body.user.id);
  // From now on it's an ordinary account with our own kind of hash.
  assert.equal((await signIn(env, "ann", "hunter2")).status, 200);
  assert.notEqual(row(env, "SELECT password_hash FROM users WHERE username = 'ann'").password_hash, "!");
});

test("a member who never posted signs in with the old password too", async () => {
  const backup = String(MYBB).replace(`'${"a".repeat(32)}', 'qqqq1111'`, `'${md5(md5("salty") + md5("hunter2"))}', 'salty'`);
  const { env } = await world(({ io }) => runPackedUpload(fileOf(Buffer.from(backup)), REQUEST, io));
  assert.equal((await signIn(env, "Lurker", "hunter3")).status, 401);
  const { status, body } = await signIn(env, "Lurker", "hunter2");
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.user.username, "Lurker");
});

test("a forum with a piece the server turned down never opens", async () => {
  for (const table of ["threads", "cards", "lists", "links", "members", "names", "missing"]) {
    const { env, io } = await importWorld();
    const put = async (path, body) => {
      if (path.includes(`table=${table}`)) throw Object.assign(new Error("turned down"), { status: 400 });
      return io.put(path, body);
    };
    await assert.rejects(runPackedUpload(fileOf(MYBB), REQUEST, { ...io, put }), /turned down/, table);
    assert.equal(row(env, "SELECT status FROM packed_forums").status, "filling", table);
  }
});

test("a slow old password takes more requests, and a wrong one still fails", async () => {
  const rounds = 64_000;
  const hash = pbkdf2Sync("correct horse", "salty", rounds, 32, "sha256").toString("hex");
  const { env } = await passwordWorld({ scheme: "pbkdf2", hash, salt: "salty" });
  const right = await signIn(env, "ben", "correct horse");
  assert.deepEqual([right.status, right.body.user?.username, right.steps > 5], [200, "ben", true]);
  assert.equal((await signIn(env, "cat", "wrong horse")).status, 401);
});

test("a step sent again and again doesn't start on the next account of that name", async () => {
  const slow = { scheme: "pbkdf2", hash: pbkdf2Sync("correct horse", "salty", 64_000, 32, "sha256").toString("hex"), salt: "salty" };
  const argon2 = { scheme: "argon2", hash: "$argon2id$v=19$m=1024,t=2,p=1$b2ZKQWhHbHFFOVBiZ2tSZw$TXinD6w3AcVcgu0Zpnq99o25W3VAZ/xpz4SgZmXlOO4" };
  const { env } = await world(async ({ io }) => sendForum(await readForum((async function* () {
    for await (const batch of batchesOf([{}])) yield { ...batch, members: batch.members.slice(0, 2).map((member, index) => ({ ...member, sourceUsername: "sam", passwordHash: [slow, argon2][index] })) };
  })()), { ...REQUEST, fileBytes: 1 }, io));
  let runs = 0;
  let tries = 0;
  env.ANUBIS = { getByName: () => ({ fetch: async ({ url }) => {
    if (new URL(url).pathname === "/internal/argon2") runs += 1;
    return Response.json({ ok: false });
  } }) };
  env.LOGIN_RATE_LIMITER = { limit: async () => { tries += 1; return { success: true }; } };
  const as = await session(env);
  const send = async (keepGoing) => (await call(env, "/api/auth/login", { method: "POST", as, body: { username: "sam", password: "wrong horse", ...(keepGoing ? { keepGoing } : {}) } })).json();
  const steps = [];
  for (let sent = await send(); sent.keepGoing; sent = await send(sent.keepGoing)) steps.push(sent.keepGoing);
  assert.equal(runs, 1, "the second account still gets its turn");
  const last = steps.findLast((step) => step.length > 10);
  tries = 0;
  for (let n = 0; n < 5; n += 1) await send(last);
  assert.deepEqual([runs, tries], [1, 0]);
});

const post = (env, as, body) => call(env, "/api/auth/login", { method: "POST", as, body });

test("made-up steps never get a password looked at", async () => {
  for (const [hash, status] of [[{ scheme: "mybb-md5", hash: md5(md5("salty") + md5("hunter2")), salt: "salty" }, 200], [{ scheme: "argon2", hash: "$argon2id$x" }, 409]]) {
    const { env } = await passwordWorld(hash);
    const as = await session(env);
    for (const keepGoing of ["0.x", "0.0.x"]) assert.equal((await post(env, as, { username: "ann", password: "hunter2", keepGoing })).status, 409, keepGoing);
    assert.equal((await signIn(env, "ann", "hunter2")).status, status);
    if (status === 200) assert.equal((await post(env, as, { username: "ann", password: "hunter2", keepGoing: "0.x" })).status, 409, "that account isn't on its old password anymore");
  }
});

test("one name is one name for the limit on tries, however it's spelled", async () => {
  const { env } = await topicWorld([{}]);
  const as = await session(env);
  const keys = new Set();
  env.LOGIN_RATE_LIMITER = { limit: async ({ key }) => { keys.add(key); return { success: true }; } };
  for (const username of ["Zo\u00e9", "Zoe\u0301"]) await post(env, as, { username, password: "x", keepGoing: "0." });
  assert.equal(keys.size, 2, "one for the address, one for the account");
});

test("one member can't wake the whole archive in a day", async () => {
  const { env, live, send, first } = await topicWorld([FAMILY[0], {}]);
  const setShare = (member, amount) => row(env, "INSERT OR REPLACE INTO packed_wakes (day, member_id, amount) VALUES (?, ?, ?)", Math.floor(Date.now() / 86_400_000), member, amount);
  setShare(live, 200);
  assert.equal((await save(send, first)).status, 200);
  assert.equal(count(env, "SELECT is_whole AS n FROM packed_awake"), 0, "past the first share only what's needed wakes");
  setShare(live, 500);
  const second = first + FAMILY[0].replies.length + 1;
  assert.equal((await save(send, second)).status, 429);
  const asleep = Number(row(env, "SELECT id FROM (SELECT first_member + 3 AS id FROM packed_forums)").id);
  assert.equal((await send(`/api/users/${asleep}/block`)).status, 429, "members count too");
  const other = await session(env, seedUser(env, { username: "patient" }));
  assert.equal((await save(send, second, other)).status, 200, "somebody else still can");
  assert.equal(count(env, "SELECT amount AS n FROM packed_wakes WHERE member_id <> ?", live), 1, "and the member with the same number sleeps on");
});

test("a body with no length isn't read to the end before the route looks at it", async () => {
  const { env, first } = await topicWorld([{}]);
  let sent = 0;
  const body = new ReadableStream({
    pull(controller) {
      sent += 65_536;
      controller.enqueue(new Uint8Array(65_536).fill(32));
      if (sent > 20_000_000) controller.close();
    },
  });
  const request = new Request(`https://wempos-forum.com/api/posts/${first}/bookmark`, { method: "PUT", headers: { "Content-Type": "application/json" }, body, duplex: "half" });
  await wakeForWrite(request, env, new URL(request.url));
  assert.ok(sent < 1_000_000, String(sent));
});

test("a damaged piece of passwords is refused without saying what's in it", async () => {
  const { env, owner } = await topicWorld([{}]);
  for (const body of ["$H$9abcdefg", "[[1,2,\"$H$9abcdefg\"]]", "{}"]) {
    const res = await sendRaw(env, new Request(ORIGIN + "/api/admin/import/packed/rows?id=1&table=secrets", { method: "PUT", headers: owner, body }));
    assert.equal(res.status, 400);
    assert.ok(!(await res.text()).includes("$H$"));
  }
});

test("nobody new gets the name of an old member", async () => {
  const { env } = await topicWorld([{}]);
  await assert.rejects(assertNewUsernameAllowed(env, new Request("https://wempos-forum.com/"), "Ann"), { status: 409 });
  await assertNewUsernameAllowed(env, new Request("https://wempos-forum.com/"), "somebody_new");
});
