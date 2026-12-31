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

// What is removed from a packed forum, or awake as ordinary posts, has to leave
// the packs: every row is unpacked again here to look for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runScheduledJobs } from "../api/scheduled.js";
import { cleanPacks } from "../api/packed/clean.js";
import { openSecrets } from "../api/packed/secrets.js";
import { bytesFromHex, forgetPackedForums } from "../api/packed/store.js";
import { packedMemberIds, wakePost } from "../api/packed/wake.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { openLines, openPack } from "../public/js/shared/thread-pack.js";
import { readPackedRow } from "../public/js/shared/packed-rows.js";
import { all, call, count, importWorld, row, seedUser, session } from "./helpers/import.js";

const PEOPLE = ["ann", "ben", "cat", "dan"];
const START = 1_200_000_000;
const REQUEST = {
  source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", harmlessAddons: [], sampleMatches: true, fileBytes: 1,
  consent: { ownerOfForum: true, membersTold: true },
};
const CHANGES = "CREATE TABLE page_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, ref INTEGER, root INTEGER, word TEXT, bumps INTEGER DEFAULT 0, at INTEGER)";

/** Topics as { by, pinned, replies: [[author, answers which reply (0 = the topic), text], ...] }. */
async function* batchesOf(topics) {
  yield {
    places: [{ sourceId: "1", name: "Chatter", kind: "forum" }], missing: [], posts: [],
    members: PEOPLE.map((name, index) => ({
      sourceId: String(index), displayName: name, sourceUsername: `${name} login`, joinedAt: START, isBot: false, anonymise: false,
      passwordHash: { scheme: "mybb-md5", hash: String(index).repeat(32), salt: `salt-${name}` },
    })),
  };
  for (const [number, { by = "ann", body = `topic ${number}`, replies = [], pinned = false }] of topics.entries()) {
    const id = (n) => String((number + 1) * 10_000 + n);
    const post = (n, author, more) => ({
      sourceId: id(n), placeId: "1", authorId: String(PEOPLE.indexOf(author)), createdAt: START + number * 10_000 + n, editedAt: null, images: [], reactions: [],
      topicId: id(0), replyToId: null, sourceTopicId: String(number + 1), sourceTopicAliases: [], ...more,
    });
    yield { places: [], members: [], missing: [], posts: [post(0, by, { body, title: null, pinned }), ...replies.map(([author, to, text], n) => post(n + 1, author, { body: text, replyToId: id(to) }))] };
  }
}

async function packedWorld(topics, { withChanges = true } = {}) {
  const made = await importWorld();
  const { env, io } = made;
  if (withChanges) row(env, CHANGES);
  row(env, "INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('bulk-actions', 1, 1)");
  forgetOwnerConfig();
  const as = await session(env, seedUser(env, { username: "newcomer" }));
  await sendForum(await readForum(batchesOf(topics)), REQUEST, io);
  const forum = row(env, "SELECT * FROM packed_forums");
  const wake = async (id) => { const answered = await call(env, `/api/posts/${id}/bookmark`, { method: "PUT", as, body: {} }); assert.ok(answered.ok, await answered.clone().text()); };
  // Reading counts as a view, so that number is left out.
  const get = async (path) => { const answered = await call(env, path); return answered.ok ? JSON.parse(await answered.text(), (key, value) => (key === "viewCount" ? 0 : value)) : answered.status; };
  const remove = (id) => row(env, "DELETE FROM posts WHERE id = ?", id);
  // Their account goes, whether or not it was awake.
  const erase = async (name) => {
    const id = Number(forum.first_member) + PEOPLE.indexOf(name);
    row(env, "INSERT OR IGNORE INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, ?, ?, 's', 'h', 'member', 1)", id, name, name);
    row(env, "DELETE FROM users WHERE id = ?", id);
    return id;
  };
  return { ...made, as, forum, first: Number(forum.first_post), wake, get, remove, erase };
}

const isDirty = (env) => count(env, "SELECT (SELECT COUNT(*) FROM packed_clean_work) + (SELECT COUNT(*) FROM packed_awake WHERE is_clean = 0) + (SELECT COUNT(*) FROM packed_erased WHERE is_clean = 0) AS n") > 0;

/** Runs the job until nothing is left. Answers how many runs it took. */
async function cleanAll(env, most = 200) {
  for (let runs = 0; runs <= most; runs += 1) {
    if (!isDirty(env)) return runs;
    await cleanPacks(env);
  }
  throw new Error("never clean: " + JSON.stringify(all(env, "SELECT * FROM packed_clean_work LIMIT 5")));
}

/** Everything the tables of packed forums hold, unpacked, as one text. Old addresses hold only ids. */
async function everythingPacked(env) {
  const found = [];
  const packs = async (table, open = (box) => box.bytes) => {
    for (const { first_id: first, last_id: last, data } of all(env, `SELECT first_id, last_id, hex(data) AS data FROM ${table}`)) {
      const pack = await openLines(await open({ first: Number(first), last: Number(last), bytes: bytesFromHex(data) }));
      for (const [id] of pack.parts) found.push([table, pack.line(id)]);
    }
  };
  for (const table of ["packed_threads", "packed_cards", "packed_members"]) await packs(table);
  await packs("packed_secrets", (box) => openSecrets(env, box));
  for (const { first_key: key, data } of all(env, "SELECT first_key, hex(data) AS data FROM packed_names")) found.push(["packed_names", decodeURIComponent(key), (await readPackedRow(bytesFromHex(data))).k.map(decodeURIComponent)]);
  for (const table of ["packed_erased", "packed_clean_work", "packed_awake", "packed_gone"]) found.push([table, all(env, `SELECT * FROM ${table}`)]);
  return JSON.stringify(found);
}

async function listed(env) {
  const scopes = {};
  for (const { scope, data } of all(env, "SELECT scope, hex(data) AS data FROM packed_lists")) {
    const { ids, at } = await readPackedRow(bytesFromHex(data));
    assert.equal(ids.length, at.length);
    scopes[scope] = [...(scopes[scope] ?? []), ...ids];
  }
  return scopes;
}

/** What visitors see of these posts and of the list. */
const seen = async (get, first, posts) => {
  const pages = [await get("/api/posts"), await get("/api/posts?board=general&sort=new")];
  for (let id = first; id < first + posts; id += 1) pages.push(await get(`/api/posts/${id}`), await get(`/api/posts/${id}/replies`));
  return pages;
};

const changes = (env, after = 0) => all(env, "SELECT kind, ref, root, word, bumps FROM page_changes WHERE id > ? ORDER BY id", after).map(({ kind, ref, root, word, bumps }) => [kind, ref, root, word, bumps]);
const lastChange = (env) => count(env, "SELECT COALESCE(MAX(id), 0) AS n FROM page_changes");
const generation = (env) => count(env, "SELECT gen AS n FROM guest_cache_gen WHERE id = 1");

/** The same env, but `before(sqls)` runs ahead of every batch. */
const watched = (env, before) => {
  const real = env.FORUM_DB;
  const seenSql = new WeakMap();
  const wrap = (statement, sql) => new Proxy(statement, { get(target, key) {
    if (key === "bind") return (...values) => wrap(target.bind(...values), sql);
    if (key === "real") return target;
    if (["first", "all", "run"].includes(key)) return async (...rest) => { await before([sql]); return target[key](...rest); };
    return Reflect.get(target, key);
  } });
  return { ...env, FORUM_DB: {
    prepare: (sql) => { const statement = wrap(real.prepare(sql), sql); seenSql.set(statement, sql); return statement; },
    batch: async (statements) => { await before(statements.map((statement) => statement.real.sql)); return real.batch(statements.map((statement) => statement.real)); },
    exec: (sql) => real.exec(sql),
  } };
};

const SHORT = [
  { body: "alpha topic", replies: [["ben", 0, "bravo from ben"], ["cat", 1, "charlie under ben"], ["dan", 0, "delta from dan"]] },
  { by: "ben", body: "echo topic", replies: [["ann", 0, "foxtrot from ann"]] },
  { by: "dan", body: "golf topic", replies: [["ben", 0, "hotel from ben"], ["cat", 0, "india from cat"]] },
];
const SHORT_POSTS = 9;
const long = (replies, by = "ann") => ({ by, body: "long topic", replies: Array.from({ length: replies }, (_, n) => (n % 4 === 1 ? ["cat", n, `under-${n}. ${"lorem ".repeat(30)}`] : [n % 3 ? "ben" : "dan", 0, `reply-${n}. ${"ipsum ".repeat(30)}`])) });

test("a thread that woke whole leaves the packs, the cards and the lists", async () => {
  const { env, first, wake, get } = await packedWorld(SHORT);
  await wake(first);
  const before = await seen(get, first, SHORT_POSTS);
  await cleanAll(env);
  const text = await everythingPacked(env);
  for (const word of ["alpha", "bravo", "charlie", "delta"]) assert.ok(!text.includes(word), word);
  for (const word of ["echo", "foxtrot", "golf", "hotel", "india"]) assert.ok(text.includes(word), word);
  const lists = await listed(env);
  assert.ok(Object.keys(lists).length >= 6);
  for (const [scope, ids] of Object.entries(lists)) assert.deepEqual(ids, [first + 6, first + 4], scope);
  assert.deepEqual(await seen(get, first, SHORT_POSTS), before);
  assert.equal(count(env, "SELECT is_clean AS n FROM packed_awake"), 1);
  const old = await call(env, "/showthread.php?tid=1", { headers: { Accept: "text/html", "Sec-Fetch-Dest": "document" } });
  assert.equal(old.headers.get("Location"), `/posts/${first}`);
});

test("a very long thread loses only what is awake, and reads the same as before", async () => {
  const { env, first, wake, get } = await packedWorld([long(700), ...SHORT]);
  assert.ok(count(env, "SELECT COUNT(*) AS n FROM packed_threads") > 1, "more than one pack");
  const { replies } = await get(`/api/posts/${first}`);
  await wake(replies[0].id);
  await wake(first + 2);
  const awake = all(env, "SELECT id, body FROM posts WHERE id > ? AND id <= ?", first, first + 700);
  const look = async () => [await get("/api/posts"), await get(`/api/posts/${first}`), await get(`/api/posts/${first + 2}/replies`), await get(`/api/posts/${first + 3}`), await get(`/api/posts/${replies[1].id}`)];
  const before = await look();
  await cleanAll(env);
  assert.deepEqual(await look(), before);
  const text = await everythingPacked(env);
  assert.ok(awake.length >= 2);
  for (const { body } of awake) assert.ok(!text.includes(body.split(" ")[0] + " "), body.slice(0, 20));
  assert.ok(!text.includes("long topic"));
  // The posts around it can still wake.
  await wake(first + 4);
  await wake(replies[1].id);
  await cleanAll(env);
  const counts = ({ posts }) => posts.map(({ id, replyCount }) => [id, replyCount]);
  assert.deepEqual(counts((await look())[0]), counts(before[0]));
});

test("after the job no table holds the text of a removed post, or what hung under it", async () => {
  const { env, first, wake, get, remove } = await packedWorld([long(700), ...SHORT]);
  const all4 = first + 701; // the first post of "alpha topic"
  await wake(first + 1);
  await cleanAll(env);
  // reply-0 has "under-1" below it, which may still be in the pack.
  remove(first + 1);
  await wake(all4 + 1);
  remove(all4 + 1);
  const before = await seen(get, all4, SHORT_POSTS);
  await cleanAll(env);
  const text = await everythingPacked(env);
  for (const word of ["reply-0.", "under-1.", "bravo", "charlie"]) assert.ok(!text.includes(word), word);
  assert.ok(text.includes("under-5."));
  assert.deepEqual(await seen(get, all4, SHORT_POSTS), before);
  const card = (await get("/api/posts")).posts.find(({ body }) => body === "long topic");
  assert.equal(card.replyCount, 698);
});

test("a removed reply takes everything under it out of every part and pack, and out of the count", async () => {
  const under = Array.from({ length: 1500 }, (_, n) => ["cat", 1, `under-${n}. ${"lorem ".repeat(30)}`]);
  const { env, first, wake, get, remove } = await packedWorld([{ body: "long topic", replies: [["ben", 0, "bravo"], ...under, ["cat", 0, "delta"], ["dan", 0, "hotel"]] }]);
  await wake(first + 1);
  remove(first + 1);
  await cleanAll(env);
  const text = await everythingPacked(env);
  for (const word of ["bravo", "under-"]) assert.ok(!text.includes(word), word);
  assert.ok(text.includes("delta") && text.includes("hotel"));
  assert.deepEqual((await get("/api/posts")).posts.map(({ replyCount }) => replyCount), [2]);
});

test("a thread whose first post is gone goes entirely, from every pack it is in", async () => {
  const { env, first, wake, get, remove } = await packedWorld([long(1200), ...SHORT]);
  await wake(first);
  remove(first);
  await cleanAll(env);
  const text = await everythingPacked(env);
  for (const word of ["reply-", "under-", "long topic"]) assert.ok(!text.includes(word), word);
  for (const word of ["alpha", "india"]) assert.ok(text.includes(word), word);
  for (const [scope, ids] of Object.entries(await listed(env))) assert.ok(!ids.includes(first), scope);
  assert.equal(await get(`/api/posts/${first + 600}`), 404);
  assert.equal((await get(`/api/posts/${first + 1201}`)).body, "alpha topic");
});

test("an erased member is gone from every table: posts, names, logins, password", async () => {
  const { env, first, get, erase, forum } = await packedWorld([...SHORT, long(700, "ben"), { by: "cat", body: "juliett topic" }]);
  const ben = await erase("ben");
  const before = await seen(get, first, SHORT_POSTS);
  const mark = lastChange(env);
  await cleanAll(env);
  const text = await everythingPacked(env);
  for (const word of ["ben", "bravo", "charlie", "echo", "foxtrot", "hotel", "long topic", "reply-", "under-", "1".repeat(32)]) assert.ok(!text.includes(word), word);
  for (const word of ["ann login", "cat login", "dan login", "salt-ann", "salt-cat", "salt-dan", "alpha", "delta", "golf", "india", "juliett"]) assert.ok(text.includes(word), word);
  assert.deepEqual(await seen(get, first, SHORT_POSTS), before);
  assert.deepEqual(await packedMemberIds(env, "ben login"), []);
  for (const [index, name] of PEOPLE.entries()) if (name !== "ben") assert.deepEqual(await packedMemberIds(env, `${name} login`), [Number(forum.first_member) + index]);
  assert.deepEqual(changes(env, mark).filter(([kind]) => kind === "user"), [["user", ben, null, "ben", 0]]);
  assert.deepEqual(changes(env, mark).filter(([, ref]) => ref < first + SHORT_POSTS).slice(-5).map(([, ref, root]) => [ref - first, root - first]), [[1, 0], [2, 0], [4, 4], [5, 4], [7, 6]]);
});

test("whoever is erased while the walk is on the way is not forgotten", async () => {
  const { env, erase } = await packedWorld([...SHORT, long(1500)]);
  await erase("dan");
  for (let run = 0; run < 12 && !count(env, "SELECT MAX(next_post) AS n FROM packed_erased"); run += 1) await cleanPacks(env);
  await erase("ben");
  await cleanAll(env);
  const text = await everythingPacked(env);
  for (const word of ["bravo", "delta", "golf", "echo", "hotel", "reply-", "ben", "dan"]) assert.ok(!text.includes(word), word);
  assert.ok(text.includes("alpha"));
});

test("somebody wakes or removes a post while its pack is rewritten: nothing is lost, nothing comes back", async () => {
  for (const topics of [SHORT, [long(700), ...SHORT]]) {
    const { env, first, wake, get, remove } = await packedWorld(topics);
    const target = first + (topics.length === 4 ? 701 : 0);
    await wake(target + 1);
    if (topics.length === 4) await wake(first + 2);
    // Each time the job is about to write, something else happens first.
    const events = [
      () => wake(target + 4), () => remove(target + 1), () => wake(target + 6), () => remove(target + 7), () => remove(target + 4),
      ...(topics.length === 4 ? [() => wake(first + 9), () => remove(first + 2), () => wake(first + 600)] : []),
    ];
    let expected;
    let lost = 0;
    const racing = watched(env, async ([sql]) => {
      if (!sql.startsWith("UPDATE packed_clean SET version = CASE") || !events.length) return;
      const versionBefore = count(env, "SELECT version AS n FROM packed_clean");
      const packs = JSON.stringify(all(env, "SELECT hex(data) AS d FROM packed_threads"));
      await events.shift()();
      assert.equal(JSON.stringify(all(env, "SELECT hex(data) AS d FROM packed_threads")), packs);
      if (count(env, "SELECT version AS n FROM packed_clean") !== versionBefore) lost += 1;
      expected = await seen(get, target, SHORT_POSTS);
    });
    for (let run = 0; run < 60 && (events.length || isDirty(env)); run += 1) await cleanPacks(racing);
    assert.equal(events.length, 0);
    assert.ok(lost >= 4, `lost ${lost}`);
    assert.ok(!isDirty(env));
    assert.deepEqual(await seen(get, target, SHORT_POSTS), expected);
    const text = await everythingPacked(env);
    for (const word of ["bravo", "charlie", "echo", "golf", "hotel"]) assert.ok(!text.includes(word), word);
    assert.equal(await get(`/api/posts/${target + 1}`), 404);
    assert.equal(await get(`/api/posts/${target + 7}`), 404);
    assert.equal((await get(`/api/posts/${target + 8}`)).body, "india from cat");
  }
});

test("a lost race writes nothing at all", async () => {
  const { env, first, wake, remove } = await packedWorld(SHORT);
  await wake(first);
  const state = () => JSON.stringify(["packed_threads", "packed_cards", "packed_lists"].map((table) => all(env, `SELECT hex(data) AS d FROM ${table}`)));
  const before = state();
  const mark = lastChange(env);
  let writes = 0;
  const racing = watched(env, async ([sql]) => {
    if (!sql.startsWith("UPDATE packed_clean SET version = CASE")) return;
    writes += 1;
    remove(first + 3);
  });
  await cleanPacks(racing);
  assert.equal(writes, 1);
  assert.equal(state(), before);
  assert.deepEqual(changes(env, mark), []);
  assert.ok(isDirty(env));
  await cleanAll(env);
  assert.ok(!(await everythingPacked(env)).includes("delta"));
});

test("waking a long thread goes well while the job takes its card away", async () => {
  const { env, first, get, wake } = await packedWorld([long(300), ...SHORT]);
  const { id: viewer } = row(env, "SELECT id FROM users WHERE username = 'newcomer'");
  let isFirst = true;
  const racing = watched(env, async ([sql]) => {
    if (!isFirst || !sql.includes("FROM packed_cards")) return;
    isFirst = false;
    await wake(first + 5);
    await cleanAll(env);
  });
  assert.equal(await wakePost(racing, first + 1, { id: viewer, role: "member" }), true);
  assert.equal(isFirst, false);
  await cleanAll(env);
  assert.equal((await get("/api/posts")).posts.find(({ body }) => body === "long topic").replyCount, 300);
});

test("opening and waking write down what changed", async () => {
  const { env, first, wake, owner } = await packedWorld([{ ...SHORT[0], pinned: true }, ...SHORT.slice(1)]);
  assert.deepEqual(changes(env).filter(([kind]) => kind === "fresh"), [["fresh", first, first, null, 1]]);
  assert.deepEqual(changes(env).slice(1).map(([kind, ref, root, word, bumps]) => [kind, ref - first, root - first, word, bumps]), [
    ["post", 0, 0, "general", 0], ["post", 1, 0, "general", 0], ["post", 2, 0, "general", 0], ["post", 3, 0, "general", 0],
    ["post", 0, 0, "general", 1], // the pin
  ]);
  const mark = lastChange(env);
  const gen = generation(env);
  await wake(first + 5);
  assert.deepEqual(changes(env, mark), [["post", first + 4, first + 4, "general", 0], ["post", first + 5, first + 4, "general", 0]]);
  assert.equal(generation(env), gen);
  // Taking awake posts out of the pack changes nothing for visitors.
  await cleanAll(env);
  assert.equal(changes(env, mark).length, 2);
  assert.equal(generation(env), gen);
  const again = await call(env, "/api/admin/import/packed/open", { method: "POST", as: owner, body: { id: 1, summary: {}, pinned: [] } });
  assert.equal(again.ok, false);
  assert.equal(changes(env).filter(([kind]) => kind === "fresh").length, 1);
});

test("opening raises the guest copies' number once, together with its row", async () => {
  let gen;
  const made = await importWorld();
  row(made.env, CHANGES);
  const io = { ...made.io, json: async (path, body) => {
    if (!path.endsWith("/open")) return made.io.json(path, body);
    gen = generation(made.env);
    const both = await Promise.allSettled([made.io.json(path, body), made.io.json(path, body)]);
    assert.deepEqual(both.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    return both.find(({ status }) => status === "fulfilled").value;
  } };
  await sendForum(await readForum(batchesOf(SHORT)), REQUEST, io);
  assert.equal(generation(made.env), gen + 1);
  assert.equal(changes(made.env).length, 1);
});

test("everything works without the page_changes table, for one question", async () => {
  const { env, first, wake, remove, erase } = await packedWorld(SHORT, { withChanges: false });
  let asked = 0;
  const counted = watched(env, (sqls) => { asked += sqls.filter((sql) => sql.includes("page_changes")).length; });
  await wake(first + 1);
  remove(first + 1);
  await erase("cat");
  for (let run = 0; run < 50 && isDirty(env); run += 1) await cleanPacks(counted);
  assert.ok(!isDirty(env));
  assert.equal(asked, 1);
  const text = await everythingPacked(env);
  for (const word of ["bravo", "charlie", "india", "cat"]) assert.ok(!text.includes(word), word);
});

test("a run stays small, and with nothing to do it is one question or none", async () => {
  const { env, erase, first, wake } = await packedWorld([long(700), ...SHORT, long(700, "ben")]);
  const costs = [];
  let queries = 0;
  const counted = watched(env, () => { queries += 1; });
  await wake(first + 3);
  await erase("ben");
  forgetPackedForums(env);
  while (isDirty(env)) {
    queries = 0;
    await cleanPacks(counted);
    costs.push(queries);
  }
  assert.ok(Math.max(...costs) <= 20, `queries: ${costs}`);
  queries = 0;
  await cleanPacks(counted);
  assert.equal(queries, 1);

  const { env: empty } = await importWorld();
  await cleanPacks(empty); // finds out that there is no packed forum
  queries = 0;
  await cleanPacks(watched(empty, () => { queries += 1; }));
  assert.ok(queries <= 1);
});

test("the scheduled job does it", async () => {
  const { env, first, wake } = await packedWorld(SHORT);
  await wake(first);
  const answerApi = async () => new Response(null, { status: 200 });
  for (let minute = 0; minute < 10 && isDirty(env); minute += 1) await runScheduledJobs("* * * * *", env, answerApi, new Date(Date.UTC(2026, 11, 26, 12, minute)));
  assert.ok(!isDirty(env));
  assert.ok(!(await everythingPacked(env)).includes("alpha"));
});

test("a damaged row stops nobody else's", async (t) => {
  const { env, first, wake, remove } = await packedWorld([long(700), ...SHORT]);
  const [damaged] = all(env, "SELECT first_id FROM packed_threads ORDER BY first_id");
  await wake(first + 701);
  row(env, "UPDATE packed_threads SET data = unhex('1f8b00') WHERE first_id = ?", damaged.first_id);
  row(env, "INSERT INTO packed_gone (post_id) VALUES (?)", first + 1);
  remove(first + 701);
  const logged = t.mock.method(console, "error", () => {});
  await cleanAll(env);
  assert.ok(logged.mock.callCount() >= 1);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_threads WHERE first_id = ?", damaged.first_id), 1);
  for (const { data } of all(env, "SELECT hex(data) AS data FROM packed_threads WHERE first_id > ?", damaged.first_id)) {
    const pack = await openPack(bytesFromHex(data));
    for (const [id] of pack.parts) assert.ok(!JSON.stringify(pack.part(id)).includes("alpha"));
  }
});
