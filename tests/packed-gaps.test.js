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

// The corners of a forum kept in packs: saved copies, the bot's tools, the
// filter page, a profile's threads, pictures that didn't make it, the staff
// log of an import, sending too fast, and what the search index and the saved
// pages read.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sha256Hex } from "../api/core/crypto.js";
import { onPaper } from "../api/core/paper.js";
import { hiddenAuthors } from "../api/core/post-cards.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { cleanPacks } from "../api/packed/clean.js";
import { newestPackedRoots, packedPostsAfter } from "../api/packed/feed.js";
import { packedPost } from "../api/packed/read.js";
import { el } from "../public/js/core/dom.js";
import { createTranslator } from "../public/js/core/i18n.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { withRetry } from "../public/js/import-readers/retry.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { missingPictures } from "../public/js/read/post-card.js";
import { all, answer, call, count, importWorld, pageChanges, row, seedPost, seedUser, session } from "./helpers/import.js";

const PEOPLE = ["ann", "ben", "cat", "dan"];
const START = 1_200_000_000;
const REQUEST = { source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", fileBytes: 1, consent: { ownerOfForum: true, membersTold: true } };
const MANY = JSON.stringify(Array.from({ length: 450 }, (_, n) => n + 1));
const TOKEN = "agent-token-for-tests-1234";

/** Topics as { by, replies: [[author, answers which reply (0 = the topic), text], ...] }. */
async function* batchesOf(topics) {
  const batch = { places: [], members: [], missing: [], posts: [] };
  yield {
    ...batch, places: [{ sourceId: "1", name: "Chatter", kind: "forum" }],
    members: PEOPLE.map((name, index) => ({ sourceId: String(index), displayName: name, sourceUsername: name, joinedAt: START, isBot: false, anonymise: false })),
  };
  for (const [number, { by = "ann", body = `topic ${number}`, replies = [] }] of topics.entries()) {
    const id = (n) => String((number + 1) * 1000 + n);
    const post = (n, author, to, text) => ({
      sourceId: id(n), placeId: "1", authorId: String(PEOPLE.indexOf(author)), createdAt: START + number * 1000 + n, editedAt: null, images: [], reactions: [],
      topicId: id(0), replyToId: to === null ? null : id(to), sourceTopicId: String(number + 1), sourceTopicAliases: [], body: text, title: null,
    });
    yield { ...batch, posts: [post(0, by, null, body), ...replies.map(([author, to, text], index) => post(index + 1, author, to, text))] };
  }
}

async function world(topics, { before = () => {} } = {}) {
  const made = await importWorld();
  const { env, io } = made;
  row(env, "UPDATE sqlite_sequence SET seq = 5000 WHERE name = 'users'");
  before(env);
  await sendForum(await readForum(batchesOf(topics)), REQUEST, io);
  const newcomer = seedUser(env, { username: "newcomer" });
  const as = await session(env, newcomer);
  const { first_post: first, first_member: firstMember } = row(env, "SELECT first_post, first_member FROM packed_forums");
  const send = (path, body = {}, who = as, method = "POST") => call(env, path, { method, as: who, body });
  return {
    ...made, first, newcomer, as, send,
    memberId: (name) => firstMember + PEOPLE.indexOf(name),
    get: async (path, who = {}) => answer(await call(env, path, { as: who })),
    wake: async (id) => assert.ok((await send(`/api/posts/${id}/bookmark`, {}, as, "PUT")).ok),
    ban: async (id) => assert.equal((await send(`/api/admin/users/${id}/bans`, { reason: "spam from 2009" }, made.owner)).status, 201),
  };
}
const switchOn = (env, id) => {
  row(env, "INSERT INTO instance_modules (id, enabled, updated_at) VALUES (?, 1, 1)", id);
  forgetOwnerConfig();
};
/** Counts what a database is asked: a batch is one. */
function counted(env) {
  const asked = { queries: 0, packs: 0 };
  const database = env.FORUM_DB;
  const { prepare, batch } = database;
  database.prepare = function (sql) {
    const statement = prepare.call(this, sql);
    asked.queries += 1;
    if (sql.includes("FROM packed_threads")) asked.packs += 1;
    return statement;
  };
  database.batch = function (statements) {
    asked.queries -= statements.length - 1;
    return batch.call(this, statements);
  };
  return asked;
}

// ann opens topic 0; ben answers it, cat answers ben, dan answers the topic.
const FAMILY = [{ replies: [["ben", 0, "from ben"], ["cat", 1, "cat to ben"], ["dan", 0, "from dan"]] }, { by: "ben" }, { by: "dan" }];
const LONG = { replies: Array.from({ length: 200 }, (_, n) => (n % 4 === 1 ? ["cat", n, `under ${n}`] : ["ben", 0, `reply ${n + 1}`])) };

// ---- saved copies ---------------------------------------------------------------------

const STILL = "/api/posts/still-visible";
/** Asks like the browser does (public/js/offline/sync.js). */
async function stillThere({ send, as }, threads, who = as) {
  const found = new Map();
  for (let left = threads; left.length;) {
    const { threads: answered, later = [] } = await answer(await send(STILL, { threads: left }, who));
    assert.ok(later.length < left.length, "it always gets further");
    for (const { id, visible, replies } of answered) found.set(id, [id, visible, replies]);
    left = left.filter(({ id }) => later.includes(id));
  }
  return threads.map(({ id }) => found.get(id));
}

test("a saved copy of a packed thread stays, and what can't be read any more goes", async () => {
  const w = await world(FAMILY);
  const { env, first, memberId, ban, owner } = w;
  const saved = [{ id: first, replies: [first + 1, first + 3] }, { id: first + 1, replies: [first + 2] }, { id: first + 4, replies: [] }, { id: first + 5, replies: [] }, { id: 999_999, replies: [] }];
  assert.deepEqual(await stillThere(w, saved), [[first, true, [first + 1, first + 3]], [first + 1, true, [first + 2]], [first + 4, true, []], [first + 5, true, []], [999_999, false, []]]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts"), 0, "asking wakes nothing");
  await ban(memberId("ben"));
  const after = [[first, true, [first + 3]], [first + 1, false, []], [first + 4, false, []], [first + 5, true, []], [999_999, false, []]];
  assert.deepEqual(await stillThere(w, saved), after);
  assert.deepEqual(await stillThere(w, saved, owner), after, "staff are asked as members");
});

test("the same for a thread that is awake, partly awake, erased, hidden or blocked", async () => {
  const w = await world([FAMILY[0], LONG, { by: "dan" }]);
  const { env, first, wake, get, send, memberId, owner } = w;
  const long = first + 4;
  const { replies } = await get(`/api/posts/${long}`);
  const ids = replies.map(({ id }) => id);
  await wake(ids[0]);
  await wake(first);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_awake WHERE is_whole = 0"), 1);
  assert.deepEqual(await stillThere(w, [{ id: first, replies: [first + 1, first + 3] }, { id: long, replies: ids }]), [[first, true, [first + 1, first + 3]], [long, true, ids]]);
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", memberId("dan"));
  assert.deepEqual(await stillThere(w, [{ id: first + 205, replies: [] }]), [[first + 205, false, []]]);
  assert.ok((await send(`/api/admin/users/${memberId("cat")}/bans`, { reason: "spam" }, owner)).ok);
  assert.deepEqual(await stillThere(w, [{ id: long, replies: ids }]), [[long, true, ids]]);
  assert.ok((await send(`/api/users/${memberId("ben")}/block`)).ok);
  assert.deepEqual(await stillThere(w, [{ id: long, replies: ids }]), [[long, true, []]]);
});

test("fifty saved threads stay within the free plan's queries", async () => {
  const w = await world(Array.from({ length: 50 }, () => ({ replies: [["ben", 0, "hi"]] })));
  const threads = Array.from({ length: 50 }, (_, n) => ({ id: w.first + n * 2, replies: [w.first + n * 2 + 1] }));
  const asked = counted(w.env);
  assert.ok((await stillThere(w, threads)).every(([, visible, replies]) => visible && replies.length === 1));
  assert.ok(asked.queries < 20 && asked.packs === 0, JSON.stringify(asked));
  // One more old member who is banned means looking closer, a few at a time.
  await w.ban(w.memberId("dan"));
  const most = { queries: 0 };
  const send = async (...request) => {
    const before = asked.queries;
    const answered = await w.send(...request);
    most.queries = Math.max(most.queries, asked.queries - before);
    return answered;
  };
  assert.ok((await stillThere({ ...w, send }, threads)).every(([, visible, replies]) => visible && replies.length === 1));
  assert.equal(asked.packs, 0);
  await w.ban(w.memberId("ben"));
  assert.ok((await stillThere({ ...w, send }, threads)).every(([, visible, replies]) => visible && replies.length === 0));
  assert.ok(most.queries < 40, JSON.stringify(most));
});

// ---- the bot's tools -------------------------------------------------------------------

test("the bot's reply wakes a packed thread, under the same rules", async () => {
  const w = await world([...FAMILY, LONG]);
  const { env, first, ban, memberId } = w;
  const bot = seedUser(env, { username: "robot" });
  env.AGENT_TOKENS = JSON.stringify({ [await sha256Hex(TOKEN)]: bot });
  const tool = async (name, args, headers = { Authorization: `Bearer ${TOKEN}` }) => {
    const { result, error } = await answer(await call(env, "/mcp", {
      method: "POST", body: { jsonrpc: "2.0", id: first + 5, method: "tools/call", params: { name, arguments: args } }, headers: { Accept: "application/json, text/event-stream", ...headers },
    }));
    return error ? { refused: error.message } : { isError: result.isError, data: result.isError ? result.content[0].text : JSON.parse(result.content[0].text) };
  };
  assert.equal((await tool("reply", { post_id: first, body: "hi" }, {})).refused, "Unauthorized");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts"), 0);
  const sent = await tool("reply", { post_id: first, body: "still here in 2026?" });
  assert.equal(sent.isError, false, JSON.stringify(sent));
  assert.equal(sent.data.parent_id, first);
  assert.deepEqual((await tool("get_post", { id: first })).data.replies.map(({ body }) => body), ["from ben", "cat to ben", "from dan", "still here in 2026?"]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_awake"), 1, "the message's own number wakes nothing");
  assert.equal((await tool("reply", { post_id: first + 7, body: "to a reply" })).isError, false);
  await ban(memberId("ben"));
  assert.deepEqual(await tool("reply", { post_id: first + 4, body: "hi" }), await tool("reply", { post_id: 999_999, body: "hi" }));
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts WHERE id = ?", first + 4), 0);
});

// ---- lists ---------------------------------------------------------------------------------

test("a profile lists the member's packed threads, asleep or awake", async () => {
  const w = await world(Array.from({ length: 24 }, (_, n) => ({ by: n % 2 ? "ann" : "ben", replies: [["cat", 0, "hi"]] })));
  const { env, first, get, memberId, wake, ban, as, send } = w;
  const threads = async (name, who) => (await get(`/api/users/${memberId(name)}/threads`, who)).threads;
  const newest = [23, 21, 19, 17, 15];
  assert.deepEqual((await threads("ann")).map(({ id }) => id), newest.map((n) => first + n * 2));
  const [one] = await threads("ann");
  assert.deepEqual(one, { id: first + 46, body: "topic 23", board: "general", createdAt: new Date((START + 23_000) * 1000).toISOString() });
  assert.deepEqual(await threads("cat"), []);
  await wake(first + 46);
  assert.deepEqual((await threads("ann")).map(({ body }) => body), newest.map((n) => `topic ${n}`));
  row(env, "DELETE FROM posts WHERE id = ?", first + 46);
  assert.deepEqual((await threads("ann")).map(({ body }) => body), [21, 19, 17, 15, 13].map((n) => `topic ${n}`));
  const asked = counted(env);
  await threads("ben");
  assert.ok(asked.packs === 0 && asked.queries < 20, JSON.stringify(asked));
  assert.ok((await send(`/api/users/${memberId("ben")}/block`)).ok);
  await assert.rejects(threads("ben", as), { status: 403 });
  await ban(memberId("ann"));
  assert.deepEqual([await threads("ann"), await threads("ann", w.owner)], [[], []]);
});

test("the filter page has packed threads in with the new ones", async () => {
  const w = await world(Array.from({ length: 70 }, (_, n) => ({ by: n === 60 ? "dan" : "ann", replies: n % 2 ? [["ben", 0, "hi"]] : [] })));
  const { env, get, ban, memberId, wake, first, newcomer } = w;
  switchOn(env, "list-filter");
  seedPost(env, { authorId: newcomer, body: "brand new" });
  const filter = async (q, page = 0) => {
    const { rows, hasMore } = await get(`/api/list-filter?q=${encodeURIComponent(q)}&page=${page}`, w.as);
    return { texts: rows.map(({ excerpt }) => excerpt), rows, hasMore };
  };
  const everything = ["brand new", ...Array.from({ length: 70 }, (_, n) => `topic ${69 - n}`)];
  for (const query of ["", "order:active", "board:general", "solved:no"]) {
    const pages = [await filter(query), await filter(query, 1), await filter(query, 2), await filter(query, 3)];
    assert.deepEqual(pages.flatMap(({ texts }) => texts), everything, query);
    assert.deepEqual(pages.map(({ hasMore }) => hasMore), [true, true, false, false], query);
  }
  assert.deepEqual((({ id, board, author, createdAt, replies }) => [id, board, author, createdAt, replies])((await filter("")).rows[1]),
    [first + 103, "general", "ann", new Date((START + 69_000) * 1000).toISOString(), 1]);
  assert.deepEqual((await filter("board:help")).texts, []);
  assert.deepEqual((await filter("replies:none")).texts.slice(0, 3), ["brand new", "topic 68", "topic 66"]);
  assert.ok((await filter("replies:some")).texts.every((text) => Number(text.slice(6)) % 2 === 1));
  assert.deepEqual((await filter("by:dan")).texts, ["topic 60"]);
  assert.equal((await filter("by:ann")).texts.length, 10, "only the newest ten are known");
  assert.deepEqual((await filter("by:ann replies:none")).texts.slice(0, 2), ["topic 68", "topic 66"]);
  await wake(first + 103);
  assert.deepEqual((await filter("")).texts.slice(0, 3), everything.slice(0, 3), "awake it is there once");
  await ban(memberId("dan"));
  assert.ok(!(await filter("")).texts.includes("topic 60"));
  assert.deepEqual((await filter("by:dan")).texts, []);
  const asked = counted(env);
  await filter("", 2);
  assert.ok(asked.packs === 0 && asked.queries < 25, JSON.stringify(asked));
});

// ---- pictures that didn't make it -----------------------------------------------------------

test("a post says which of its pictures didn't come and why", () => {
  const english = JSON.parse(readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8"));
  const drawn = (reasons) => onPaper({ metas: {}, translator: createTranslator("en", english, english, "forum") }, () =>
    String(el("div", {}, missingPictures({ missingPictures: reasons?.map((reason) => ({ reason })) }))));
  const lines = [...drawn(["image_too_big", "waiting", "image_fetch_failed", "image_too_big", "unsupported", "opted_out"])
    .matchAll(/<p class="muted missing-picture">([^<]*)<\/p>/g)].map(([, line]) => line.replaceAll("&#39;", "'"));
  assert.deepEqual(lines, [
    "a picture that was here didn't make it over: it's too big (\u00d72)", "a picture from the old forum is still on its way",
    "a picture that was here didn't make it over: the old forum didn't hand it over", "a picture that was here didn't make it over: it couldn't come along (\u00d72)",
  ]);
  assert.equal(drawn(undefined), "<div></div>");
});

// ---- an import's own requests ------------------------------------------------------------

test("an import leaves a line for its start, its opening and its removal, not one for each piece", async () => {
  const w = await world(FAMILY);
  const { env, owner } = w;
  const log = () => all(env, "SELECT path FROM staff_actions ORDER BY id").map(({ path }) => path.replace("/api/admin/import/packed/", ""));
  assert.deepEqual(log(), ["start", "open"]);
  row(env, "INSERT INTO packed_pictures (post_id, n, member_id, created_at, reason) SELECT ?, value, 1, 1, 'image_too_big' FROM json_each(?)", w.first, MANY);
  for (let left = true; left;) ({ left } = await answer(await w.send("/api/admin/import/packed/remove", { id: 1 }, owner)));
  assert.deepEqual(log(), ["start", "open", "remove"]);
});

test("what's on legal hold can be held asleep, and its old forum stays until the hold is lifted", async () => {
  const w = await world([{ by: "ann", replies: [["ben", 0, "yes"]] }]);
  const { env, first, owner, memberId, send } = w;
  const hold = async (kind, target) => answer(await send("/api/admin/legal-holds", { kind, target }, owner));
  const remove = () => send("/api/admin/import/packed/remove", { id: 1 }, owner);
  const lift = () => row(env, "DELETE FROM legal_holds");
  assert.equal((await hold("post", first + 1)).targetId, first + 1);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts WHERE id = ?", first + 1), 1, "a held post is an ordinary one, so the database guards it");
  const packs = () => count(env, "SELECT COUNT(*) AS n FROM packed_threads") + count(env, "SELECT COUNT(*) AS n FROM packed_members");
  const before = packs();
  const refused = async () => {
    const response = await remove();
    assert.deepEqual([response.status, (await response.json()).code], [409, "legal_hold"]);
    assert.equal(packs(), before);
    assert.equal(row(env, "SELECT status FROM packed_forums").status, "open", "and visitors still see it");
  };
  await refused();
  lift();
  for (const name of ["ben", "@ann"]) {
    assert.equal((await hold("user", name)).targetId, memberId(name.replace("@", "")));
    await refused();
    lift();
  }
  await hold("user", "newcomer");
  for (let left = true; left;) ({ left } = await answer(await remove()));
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_forums"), 0, "somebody else's hold is no reason to keep it");
});

test("a forum that opens or goes makes every saved page old, once", async () => {
  const w = await world(FAMILY, { before: (env) => pageChanges(env, { isThere: true }) });
  const { env, owner, send } = w;
  const changes = () => all(env, "SELECT kind, ref, root, word, bumps FROM page_changes ORDER BY id").map((change) => Object.values(change));
  const generation = () => count(env, "SELECT gen AS n FROM guest_cache_gen");
  assert.deepEqual(changes(), [["all", null, null, null, 1]]);
  const before = generation();
  row(env, "INSERT INTO packed_pictures (post_id, n, member_id, created_at, reason) SELECT ?, value, 1, 1, 'image_too_big' FROM json_each(?)", w.first, MANY);
  for (let left = true; left;) ({ left } = await answer(await send("/api/admin/import/packed/remove", { id: 1 }, owner)));
  assert.deepEqual(changes(), [["all", null, null, null, 1], ["all", null, null, null, 1]]);
  assert.equal(generation(), before + 1);
  const { id } = await answer(await send("/api/admin/import/packed/start", { ...REQUEST }, owner));
  await answer(await send("/api/admin/import/packed/remove", { id }, owner));
  assert.equal(changes().length, 2, "nobody ever saw that one");
});

test("sending too fast waits as long as it is told, and goes on", async () => {
  const waits = [];
  const tooFast = (more) => Object.assign(new Error("slow down"), { status: 429, ...more });
  const io = { sleep: async (ms) => { waits.push(ms); } };
  let left = 12;
  assert.equal(await withRetry(io, async () => { if (left--) throw tooFast({ retryAfter: 60 }); return "sent"; }), "sent");
  assert.deepEqual(waits, Array(12).fill(60_000));
  await assert.rejects(withRetry(io, async () => { throw tooFast(); }), { status: 429 }, "a whole day of no is a no");
  await assert.rejects(withRetry(io, async () => { throw Object.assign(new Error("no"), { status: 403 }); }), { status: 403 });
});

// ---- what the search index and the saved pages read ----------------------------------------

async function walk(env, limit) {
  const seen = [];
  let steps = 0;
  for (let cursor = null; ;) {
    const { posts, next } = await packedPostsAfter(env, cursor, limit);
    assert.ok(posts.length <= limit);
    seen.push(...posts);
    steps += 1;
    if (next === null) return { seen, steps };
    assert.ok(cursor === null || next > cursor, "it always gets further");
    cursor = next;
  }
}

test("the walk gives every packed post once, whatever the step", async () => {
  const w = await world([...FAMILY, LONG]);
  const { seen } = await walk(w.env, 7);
  assert.deepEqual(seen.map(({ id }) => id), Array.from({ length: 207 }, (_, n) => w.first + n));
  assert.deepEqual(seen[2], { id: w.first + 2, root: w.first, board: "general", authorName: "cat", at: START + 2, text: "cat to ben" });
  assert.deepEqual((await walk(w.env, 1000)).seen, seen);
});

test("the walk and the newest threads show exactly what a guest may open", async () => {
  const w = await world([...FAMILY, LONG, { by: "cat" }]);
  const { env, first, wake, ban, memberId } = w;
  const all = Array.from({ length: 208 }, (_, n) => first + n);
  const agree = async (what) => {
    const open = [];
    for (const id of all) if (await packedPost(env, id, null)) open.push(id);
    assert.deepEqual((await walk(env, 50)).seen.map(({ id }) => id), open, what);
    const roots = [first, first + 4, first + 5, first + 6, first + 207].filter((id) => open.includes(id));
    assert.deepEqual((await newestPackedRoots(env, 20)).sort((a, b) => a - b), roots, what);
    return open.length;
  };
  assert.equal(await agree("untouched"), 208);
  assert.deepEqual(await newestPackedRoots(env, 2), [first + 207, first + 6]);
  await wake(first + 4);
  assert.equal(await agree("one awake"), 207);
  row(env, "DELETE FROM posts WHERE id = ?", first + 4);
  row(env, "INSERT INTO packed_gone (post_id) VALUES (?)", first + 5);
  assert.equal(await agree("two gone"), 206);
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", memberId("cat"));
  await agree("one erased");
  await ban(memberId("ben"));
  assert.deepEqual((await hiddenAuthors(env, null)).all, [memberId("ben")]);
  assert.equal(await agree("one banned"), 3);
});

test("a partly awake thread still gives what is only in its pack", async () => {
  const { env, first, wake } = await world([LONG]);
  await wake(first + 1);
  const { seen } = await walk(env, 500);
  const awake = all(env, "SELECT id FROM posts").map(({ id }) => id);
  assert.ok(awake.length > 0 && seen.length === 201 - awake.length && seen.every(({ id }) => !awake.includes(id)));
});

test("a long thread across packs keeps its first post's rule, within the free plan's queries", async () => {
  const w = await world([{ replies: Array.from({ length: 900 }, (_, n) => ["ben", 0, `${n} ${"long words ".repeat(60)}`]) }]);
  assert.ok(count(w.env, "SELECT COUNT(*) AS n FROM packed_threads") > 3);
  const asked = counted(w.env);
  const { posts } = await packedPostsAfter(w.env, null, 100_000);
  assert.ok(posts.length > 0 && asked.queries < 25, JSON.stringify(asked));
  assert.equal((await walk(w.env, 100_000)).seen.length, 901);
  await w.ban(w.memberId("ann"));
  assert.deepEqual((await walk(w.env, 100_000)).seen, []);
});

test("without an old forum both answer nothing", async () => {
  const { env } = await importWorld();
  assert.deepEqual([await newestPackedRoots(env, 5), await packedPostsAfter(env, null, 5)], [[], { posts: [], next: null }]);
});

test("the walk goes on after packs that were cleaned away", async () => {
  // ann's long topic fills packs of its own, then come ben's and dan's.
  const w = await world([{ replies: Array.from({ length: 900 }, (_, n) => ["ben", 0, `${n} ${"long words ".repeat(60)}`]) }, { by: "ben" }, { by: "dan" }]);
  const { env, first, memberId } = w;
  row(env, "INSERT INTO packed_erased (member_id) VALUES (?)", memberId("ann"));
  for (let run = 0; run < 60; run += 1) await cleanPacks(env);
  assert.deepEqual((await walk(env, 5)).seen.map(({ id }) => id), [first + 901, first + 902]);
  row(env, "INSERT INTO packed_gone (post_id) VALUES (?)", first + 902);
  row(env, "INSERT INTO packed_clean_work (kind, id) VALUES (4, ?)", first + 902);
  for (let run = 0; run < 5; run += 1) await cleanPacks(env);
  assert.deepEqual((await walk(env, 1)).seen.map(({ id }) => id), [first + 901]);
});

test("a list where hardly anything shows stays within a request's 50 questions", async () => {
  const { env, get, ban, memberId, first } = await world([{ by: "dan" }, ...Array.from({ length: 1000 }, () => ({ by: "ann" }))]);
  await ban(memberId("ann"));
  const asked = counted(env);
  assert.deepEqual((await get("/api/posts")).posts.map(({ id }) => id), [first]);
  assert.ok(asked.queries <= 45, JSON.stringify(asked));
});

test("an import can't touch another forum's rows, not even with its own key", async () => {
  const { env, first, io } = await world(FAMILY);
  const before = all(env, "SELECT scope, low_at, low_id, forum_id FROM packed_lists ORDER BY 1, 2, 3");
  const { id } = await io.json("/api/admin/import/packed/start", REQUEST);
  await io.json("/api/admin/import/packed/reserve", { id, posts: 5, members: 1, places: [] });
  const put = (table, value) => io.put(`/api/admin/import/packed/rows?id=${id}&table=${table}`, new TextEncoder().encode(JSON.stringify([value]))).catch((error) => error);
  const [{ scope, low_at: at, low_id: low }] = before;
  await put("lists", [scope, at, low, "00"]);
  assert.deepEqual(all(env, "SELECT scope, low_at, low_id, forum_id FROM packed_lists ORDER BY 1, 2, 3"), before);
  await put("threads", [first + 5000, 0, "0000"]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_threads WHERE last_id < first_id"), 0);
});
