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

// Old posts in extra databases ("shelves", migration 0166). The same forum is
// made twice, once with everything in one database and once with shelves, and
// both have to look the same from outside, whatever happens to them.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { experimental_readRawConfig } from "wrangler";
import { cleanPacks } from "../api/packed/clean.js";
import { SHELF_BYTES } from "../api/packed/shelves.js";
import { bytesFromHex, forgetPackedForums, rowWith, rowsWith } from "../api/packed/store.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { openPack } from "../public/js/shared/thread-pack.js";
import { addShelves, readArgs } from "../scripts/import-shelves.js";
import { TestD1 } from "./helpers/d1.js";
import { all, answer, call, count, importWorld, row, seedUser, session } from "./helpers/import.js";

const SCHEMA = readFileSync(new URL("../migrations-packs/0001_packed_threads.sql", import.meta.url), "utf8");
const PEOPLE = ["ann", "ben", "cat", "dan"];
const START = 1_200_000_000;
const REQUEST = {
  source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", harmlessAddons: [], sampleMatches: true, fileBytes: 1,
  consent: { ownerOfForum: true, membersTold: true },
};

/** Topics as { by, replies: [[author, answers which reply (0 = the topic), text], ...] }. */
async function* batchesOf(topics) {
  yield {
    places: [{ sourceId: "1", name: "Chatter", kind: "forum" }], missing: [], posts: [],
    members: PEOPLE.map((name, index) => ({ sourceId: String(index), displayName: name, sourceUsername: `${name} login`, joinedAt: START, isBot: false, anonymise: false })),
  };
  for (const [number, { by = "ann", body, replies = [] }] of topics.entries()) {
    const id = (n) => String((number + 1) * 10_000 + n);
    const post = (n, author, more) => ({
      sourceId: id(n), placeId: "1", authorId: String(PEOPLE.indexOf(author)), createdAt: START + number * 10_000 + n, editedAt: null, images: [], reactions: [],
      topicId: id(0), replyToId: null, sourceTopicId: String(number + 1), sourceTopicAliases: [], ...more,
    });
    yield { places: [], members: [], missing: [], posts: [post(0, by, { body, title: null }), ...replies.map(([author, to, text], n) => post(n + 1, author, { body: text, replyToId: id(to) }))] };
  }
}

const SHORT = [
  { body: "alpha topic", replies: [["ben", 0, "bravo from ben"], ["cat", 1, "charlie under ben"], ["dan", 0, "delta from dan"]] },
  { by: "ben", body: "echo topic", replies: [["ann", 0, "foxtrot from ann"]] },
  { by: "dan", body: "golf topic", replies: [["ben", 0, "hotel from ben"], ["cat", 0, "india from cat"]] },
];
const LONG = { body: "long topic", replies: Array.from({ length: 1500 }, (_, n) => (n % 4 === 1 ? ["cat", n, `under-${n}. ${"lorem ".repeat(30)}`] : [n % 3 ? "ben" : "dan", 0, `reply-${n}. ${"ipsum ".repeat(30)}`])) };
const TOPICS = [LONG, ...SHORT];
const ALPHA = 1501; // where SHORT starts, counted from the first post
const BEFORE_SHELVES = { upload: 46, read: 17, wake: 12, clean: 28, idle: 1, remove: 7 };

/** A database that says how big it is, like D1 does, and tells `before(sql)` what comes. */
function sized(database, { bytes = 0, before = () => {} } = {}) {
  const shelf = { bytes, before, real: database };
  const withSize = (result) => ({ ...result, meta: { ...result.meta, size_after: shelf.bytes } });
  const wrap = (statement, sql) => ({
    real: statement, sql, bind: (...values) => wrap(statement.bind(...values), sql),
    first: async (...rest) => { await shelf.before([sql]); return statement.first(...rest); },
    all: async () => { await shelf.before([sql]); return withSize(await statement.all()); },
    run: async () => { await shelf.before([sql]); return withSize(await statement.run()); },
    runSync: () => statement.runSync(),
  });
  return Object.assign(shelf, {
    database: database.database,
    prepare: (sql) => wrap(database.prepare(sql), sql),
    batch: async (statements) => { await shelf.before(statements.map(({ sql }) => sql)); return (await database.batch(statements.map(({ real }) => real))).map(withSize); },
    exec: (sql) => database.exec(sql),
  });
}

async function newShelf(options) {
  const database = new TestD1();
  await database.exec(SCHEMA);
  return sized(database, options);
}

/** An empty forum with these shelves. Its upload sends every pack on its own. */
async function shelvedWorld(shelves) {
  const made = await importWorld();
  const { env } = made;
  env.FORUM_DB = sized(env.FORUM_DB);
  Object.assign(env, shelves);
  const io = {
    ...made.io,
    put: async (path, bytes) => {
      if (!path.endsWith("table=threads")) return made.io.put(path, bytes);
      for (const pack of JSON.parse(new TextDecoder().decode(bytes))) await made.io.put(path, new TextEncoder().encode(JSON.stringify([pack])));
      return { ok: true };
    },
  };
  return { ...made, io };
}

const send = async ({ io }, topics = TOPICS, more = {}) => sendForum(await readForum(batchesOf(topics)), { ...REQUEST, ...more }, io);

async function openWorld(shelves, topics = TOPICS) {
  const made = await shelvedWorld(shelves);
  const { env } = made;
  await send(made, topics);
  const as = await session(env, seedUser(env, { username: "newcomer" }));
  const forum = row(env, "SELECT * FROM packed_forums");
  const wake = async (id) => { const answered = await call(env, `/api/posts/${id}/bookmark`, { method: "PUT", as, body: {} }); assert.ok(answered.ok, await answered.clone().text()); };
  const get = async (path) => { const answered = await call(env, path); return answered.ok ? JSON.parse(await answered.text(), (key, value) => (key === "viewCount" ? 0 : value)) : answered.status; };
  const erase = (name) => {
    const id = Number(forum.first_member) + PEOPLE.indexOf(name);
    row(env, "INSERT OR IGNORE INTO users (id, username, username_key, password_salt, password_hash, role, created_at) VALUES (?, ?, ?, 's', 'h', 'member', 1)", id, name, name);
    row(env, "DELETE FROM users WHERE id = ?", id);
  };
  return { ...made, forum, first: Number(forum.first_post), wake, get, erase, remove: (id) => row(env, "DELETE FROM posts WHERE id = ?", id) };
}

const packsOn = (shelf) => shelf.real.prepare("SELECT first_id, last_id, hex(data) AS data FROM packed_threads ORDER BY first_id").runSync().results;

/** The text of every pack on these shelves. */
async function textOn(...shelves) {
  const found = [];
  for (const { data } of shelves.flatMap(packsOn)) {
    const pack = await openPack(bytesFromHex(data));
    for (const [first] of pack.parts) found.push(pack.part(first));
  }
  return JSON.stringify(found);
}

const isDirty = (env) => count(env, "SELECT (SELECT COUNT(*) FROM packed_clean_work) + (SELECT COUNT(*) FROM packed_awake WHERE is_clean = 0) + " +
  "(SELECT COUNT(*) FROM packed_erased WHERE is_clean = 0) + (SELECT COUNT(*) FROM packed_shelf_moves) AS n") > 0;
async function cleanAll(env) {
  for (let runs = 0; isDirty(env); runs += 1) {
    assert.ok(runs < 200, "never clean");
    await cleanPacks(env);
  }
}

const seen = async ({ get, first }) => {
  const pages = [await get("/api/posts"), await get("/api/posts?board=general&sort=new")];
  for (const id of [0, 1, 2, 3, 700, 1499, ...Array.from({ length: 9 }, (_, n) => ALPHA + n)]) pages.push(await get(`/api/posts/${first + id}`), await get(`/api/posts/${first + id}/replies`));
  return pages;
};

/** The same forum without and with shelves, the first of which is full after a pack. */
async function twins() {
  const one = await newShelf({ bytes: 0 });
  one.before = ([sql]) => { if (sql.startsWith("INSERT OR REPLACE")) one.bytes = SHELF_BYTES; };
  const two = await newShelf();
  return { plain: await openWorld({}), shelved: await openWorld({ PACKS_1: one, PACKS_2: two }), one, two };
}

test("the packs are on the shelves, the main database only knows where, and everything reads the same", async () => {
  const { plain, shelved, one, two } = await twins();
  const { env } = shelved;
  assert.equal(packsOn(one).length, 1, "it was full after one");
  assert.ok(packsOn(two).length > 1);
  assert.equal(count(env, "SELECT SUM(length(data)) AS n FROM packed_threads"), packsOn(one).length + packsOn(two).length);
  const map = JSON.parse(shelved.forum.shelves_json);
  assert.deepEqual(map.map(([, , shelf]) => shelf), [1, 2]);
  assert.deepEqual([map[0][0], map[1][0], map[1][1]], [shelved.first, map[0][1] + 1, Number(shelved.forum.last_post)]);
  assert.deepEqual(await seen(shelved), await seen(plain));
});

test("a pack on a shelf is one question, and never one to the main database", async () => {
  const { shelved: { env, first }, two } = await twins();
  await rowWith(env, "packed_threads", first);
  const asked = [];
  env.FORUM_DB.before = (sqls) => { asked.push(["main", ...sqls]); };
  two.before = (sqls) => { asked.push(["shelf", ...sqls]); };
  assert.ok((await openPack(await rowWith(env, "packed_threads", first + ALPHA))).part(first + ALPHA));
  assert.deepEqual(asked.map(([where]) => where), ["shelf"]);
});

test("a Worker that hasn't heard of the shelves yet still finds the pack", async () => {
  const { shelved: { env, first, forum } } = await twins();
  row(env, "UPDATE packed_forums SET shelves_json = '[]'");
  forgetPackedForums(env);
  assert.ok((await openPack(await rowWith(env, "packed_threads", first + ALPHA))).part(first + ALPHA));
  assert.equal((await rowsWith(env, "packed_threads", [first, Number(forum.last_post)])).length, 2);
});

test("waking, removing and erasing work the same, and the text leaves the shelves", async () => {
  const { plain, shelved, one, two } = await twins();
  for (const world of [plain, shelved]) {
    const { env, first, wake, remove, erase } = world;
    await wake(first + 1);
    await wake(first + ALPHA + 1);
    await wake(first + ALPHA + 4);
    remove(first + ALPHA + 1);
    await cleanAll(env);
    erase("dan");
    await cleanAll(env);
  }
  assert.deepEqual(await seen(shelved), await seen(plain));
  const text = await textOn(one, two);
  for (const word of ["bravo", "charlie", "echo", "foxtrot", "delta", "golf", "hotel", "reply-0.", "long topic"]) assert.ok(!text.includes(word), word);
  assert.ok(text.includes("under-5."));
  const work = (world) => ["packed_awake", "packed_gone", "packed_erased", "packed_lists"].map((table) => all(world.env, `SELECT * FROM ${table}`).map((line) => ({ ...line, woken_at: 0 })));
  assert.deepEqual(work(shelved), work(plain));
});

test("a pack with nothing left in it goes from both databases", async () => {
  const two = await newShelf();
  const { env, first, wake } = await openWorld({ PACKS_2: two }, SHORT);
  assert.equal(packsOn(two).length, 1);
  for (const id of [0, 4, 6]) await wake(first + id);
  await cleanAll(env);
  assert.equal(packsOn(two).length, 0);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_threads"), 0);
});

test("it can stop at any point of a rewrite, and the next run finishes it", async () => {
  const { plain, two: healthy, shelved: reference } = await twins();
  await plain.wake(plain.first + ALPHA + 1);
  await reference.wake(reference.first + ALPHA + 1);
  await cleanAll(plain.env);
  await cleanAll(reference.env);
  const done = await seen(plain);
  assert.ok(!(await textOn(healthy)).includes("bravo"));
  const points = {
    "before the batch": ["main", "UPDATE packed_clean SET version = CASE"],
    "before the shelf": ["shelf", "UPDATE packed_threads"],
    "after the shelf": ["main", "DELETE FROM packed_shelf_moves"],
  };
  for (const [name, [where, start]] of Object.entries(points)) {
    const { shelved, two } = await twins();
    const { env, first, wake } = shelved;
    await wake(first + ALPHA + 1);
    let stops = 0;
    const database = where === "main" ? env.FORUM_DB : two;
    database.before = ([sql]) => {
      if (!sql.startsWith(start)) return;
      stops += 1;
      throw new Error("the power went out");
    };
    for (let run = 0; run < 3; run += 1) await assert.rejects(cleanPacks(env), /power/, name);
    assert.equal(stops, 3, name);
    assert.deepEqual(await seen(shelved), done, `${name}: nobody sees a difference`);
    database.before = () => {};
    await cleanAll(env);
    assert.ok(!(await textOn(two)).includes("bravo"), name);
    assert.deepEqual(await seen(shelved), done, name);
    assert.deepEqual(await textOn(two), await textOn(healthy), name);
  }
});

test("a run that reaches the shelf late doesn't bring a removed post back", async () => {
  const { shelved: { env, first, wake }, two } = await twins();
  await wake(first + ALPHA + 4);
  let isFirst = true;
  let lateWrites = 0;
  two.before = async ([sql]) => {
    if (!sql.startsWith("UPDATE packed_threads") || !isFirst) return;
    isFirst = false;
    // Everybody else goes on while this one hangs.
    await wake(first + ALPHA + 1);
    await cleanAll(env);
    assert.ok(!(await textOn(two)).includes("bravo"));
    lateWrites += 1;
  };
  await cleanPacks(env);
  assert.equal(lateWrites, 1);
  await cleanAll(env);
  const text = await textOn(two);
  for (const word of ["bravo", "echo"]) assert.ok(!text.includes(word), word);
  assert.ok(text.includes("golf"));
});

test("taking an import out empties the shelves, and a late upload puts nothing back", async () => {
  const { shelved, one, two } = await twins();
  const { env, post, wake, first, forum } = shelved;
  await wake(first + ALPHA);
  const late = JSON.stringify([[first, first, "00"]]);
  delete env.PACKS_1;
  let refused;
  do refused = await post("packed/remove", { id: forum.id }); while (refused.ok && (await refused.json()).left);
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).code, "import_shelf_missing");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM packed_forums"), 1, "it isn't gone while a shelf still has some");
  env.PACKS_1 = one;
  for (let left = true, calls = 0; left; calls += 1) {
    assert.ok(calls < 10);
    ({ left } = await answer(await post("packed/remove", { id: forum.id })));
  }
  assert.deepEqual([...packsOn(one), ...packsOn(two)], []);
  for (const table of ["packed_forums", "packed_threads", "packed_shelf_moves", "packed_cards"]) assert.equal(count(env, `SELECT COUNT(*) AS n FROM ${table}`), 0, table);
  assert.equal((await call(env, `/api/admin/import/packed/rows?id=${forum.id}&table=threads`, { method: "PUT", as: shelved.owner, body: late })).status, 409);
});

test("an upload that was cancelled halfway through a request leaves nothing on the shelf", async () => {
  const two = await newShelf();
  const made = await shelvedWorld({ PACKS_2: two });
  const { env, post } = made;
  let isFirst = true;
  two.before = async ([sql]) => {
    if (!sql.startsWith("INSERT OR REPLACE") || !isFirst) return;
    isFirst = false;
    const { id } = row(env, "SELECT id FROM packed_forums");
    for (let left = true; left;) ({ left } = await answer(await post("packed/remove", { id })));
  };
  await assert.rejects(send(made, SHORT), { status: 409 });
  assert.equal(isFirst, false);
  assert.deepEqual(packsOn(two), []);
});

test("a full forum says how many databases it needs before anything is sent, and carries on when they're there", async () => {
  const made = await shelvedWorld({});
  const { env, io } = made;
  const paths = [];
  const watched = { ...io, put: (path, bytes) => { paths.push(path); return io.put(path, bytes); } };
  env.FORUM_DB.bytes = 450 * 1024 * 1024 - 1000;
  await assert.rejects(send({ io: watched }), (error) => error.status === 413 && error.code === "import_needs_databases" && /one more free database .*pnpm import:shelves 1/.test(error.message) && !/pay|paid|upgrade/i.test(error.message));
  assert.deepEqual(paths, []);
  // It counts: 1.2 GB on top of a shelf with 100 MB free.
  const { id, first_post: first } = row(env, "SELECT id, first_post FROM packed_forums");
  env.PACKS_1 = await newShelf({ bytes: SHELF_BYTES - 100_000_000 });
  const ask = (bytes) => io.json("/api/admin/import/packed/reserve", { id, posts: count(env, "SELECT last_post - first_post + 1 AS n FROM packed_forums"), members: 4, places: [], bytes });
  await assert.rejects(ask(1_200_000_000), /about 1\.2 GB, so your forum needs 3 more free databases .*pnpm import:shelves 3/);
  await assert.rejects(ask(9_000_000_000), (error) => error.code === "import_too_big");
  assert.equal((await ask(99_000_000)).firstPost, first);
  assert.equal((await send({ io }, TOPICS, { packedId: id })).isOpen, true);
});

test("an owner whose databases hold more says so, and needs no extra ones", async () => {
  for (const [DATABASE_MB, isEnough] of [["lots", false], ["-1", false], ["10000", true]]) {
    const made = await shelvedWorld({});
    made.env.FORUM_DB.bytes = 450 * 1024 * 1024 - 1000;
    made.env.DATABASE_MB = DATABASE_MB;
    if (isEnough) assert.equal((await send(made)).isOpen, true);
    else await assert.rejects(send(made), (error) => error.code === "import_needs_databases", DATABASE_MB);
  }
});

test("a shelf that fills up on the way stops the upload, and the same file goes on with one more", async () => {
  const one = await newShelf();
  one.before = ([sql]) => { if (sql.startsWith("INSERT OR REPLACE")) one.bytes = SHELF_BYTES; };
  const made = await shelvedWorld({ PACKS_1: one });
  const { env } = made;
  await assert.rejects(send(made), (error) => error.status === 413 && error.code === "import_needs_databases");
  assert.equal(packsOn(one).length, 1);
  assert.equal(row(env, "SELECT status FROM packed_forums").status, "filling");
  const two = await newShelf();
  env.PACKS_2 = two;
  assert.equal((await send(made, TOPICS, { packedId: 1 })).isOpen, true);
  const ids = [...packsOn(one), ...packsOn(two)].map(({ first_id: id }) => id);
  assert.equal(new Set(ids).size, ids.length, "no pack is there twice");
  assert.equal(ids.length, count(env, "SELECT COUNT(*) AS n FROM packed_threads"));
  assert.equal(packsOn(one).length, 1);
});

test("packs that came in before there was a shelf move over", async () => {
  const made = await shelvedWorld({});
  const { env } = made;
  assert.equal((await send(made, TOPICS, { approve: async () => false })).isOpen, false);
  assert.ok(count(env, "SELECT SUM(length(data)) AS n FROM packed_threads") > 1000);
  const two = await newShelf();
  env.PACKS_2 = two;
  assert.equal((await send(made, TOPICS, { packedId: 1 })).isOpen, true);
  assert.equal(count(env, "SELECT MAX(length(data)) AS n FROM packed_threads"), 1);
  assert.ok((await textOn(two)).includes("alpha topic"));
});

test("it doesn't open while a shelf lacks a pack", async () => {
  const two = await newShelf();
  const made = await shelvedWorld({ PACKS_2: two });
  const approve = async () => { two.real.prepare("DELETE FROM packed_threads WHERE first_id = (SELECT MAX(first_id) FROM packed_threads)").runSync(); return true; };
  await assert.rejects(send(made, TOPICS, { approve }), (error) => error.code === "import_pieces_missing");
  assert.equal(row(made.env, "SELECT status FROM packed_forums").status, "filling");
  // Nor while one isn't connected.
  delete made.env.PACKS_2;
  await assert.rejects(send(made, TOPICS, { packedId: 1 }), (error) => error.code === "import_shelf_missing");
  made.env.PACKS_2 = two;
  assert.equal((await send(made, TOPICS, { packedId: 1 })).isOpen, true);
});

test("a shelf without its tables is said so, in words", async () => {
  const bare = sized(new TestD1());
  const made = await shelvedWorld({ PACKS_1: bare });
  await assert.rejects(send(made, SHORT), (error) => error.status === 409 && error.code === "import_shelf_empty" && /PACKS_1/.test(error.message));
  assert.equal((await answer(await made.post("packed/remove", { id: 1 }))).left, false);
});

test("a forum without shelves asks no more questions than before there were any", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() }); // a slow run would ask again for what it remembers for 3 seconds
  await openWorld({}, SHORT); // what a Worker remembers from its first forum
  const made = await shelvedWorld({});
  const { env } = made;
  let asked = 0;
  env.FORUM_DB.before = () => { asked += 1; };
  const cost = async (work) => { asked = 0; await work(); return asked; };
  const upload = await cost(() => send(made));
  const as = await session(env, seedUser(env, { username: "newcomer" }));
  const first = Number(row(env, "SELECT first_post FROM packed_forums").first_post);
  const read = await cost(() => call(env, `/api/posts/${first + ALPHA}`));
  const wake = await cost(() => call(env, `/api/posts/${first + ALPHA}/bookmark`, { method: "PUT", as, body: {} }));
  const clean = await cost(async () => { while (isDirty(env)) await cleanPacks(env); });
  const idle = await cost(() => cleanPacks(env));
  const remove = await cost(() => made.post("packed/remove", { id: 1 }));
  // Counted on the commit before the shelves (ac60b7de). Since then a removal asks one more: is anything on legal hold?
  assert.deepEqual({ upload, read, wake, clean, idle, remove }, { ...BEFORE_SHELVES, remove: BEFORE_SHELVES.remove + 1 });
});

// ------------------------------------------------ pnpm import:shelves

/** Stands in for Wrangler: a list of databases, and what it was asked. */
function fakeWrangler() {
  const databases = [{ name: "forum-data", uuid: "id-0" }];
  const asked = [];
  return { databases, asked, run: (args) => {
    asked.push(args.join(" "));
    if (args[1] === "create") databases.push({ name: args[2], uuid: `id-${databases.length}` });
    return args[1] === "list" ? "a banner\n" + JSON.stringify(databases, null, 2) : "";
  } };
}

const CONFIGS = {
  "wrangler.toml": '# mine\nname = "x"\n[[d1_databases]]\nbinding = "FORUM_DB"\ndatabase_name = "forum-data"\ndatabase_id = "id-0"\n\n[env.beta]\nname = "y"\n[[env.beta.d1_databases]]\nbinding = "FORUM_DB"\ndatabase_name = "beta-data"\ndatabase_id = "id-b"\n[env.beta.vars]\nA = "b"\n',
  "wrangler.jsonc": '{\n  // mine\n  "name": "x",\n  "d1_databases": [{ "binding": "FORUM_DB", "database_name": "forum-data", "database_id": "id-0" }],\n  "env": { "beta": { "d1_databases": [{ "binding": "FORUM_DB", "database_name": "beta-data", "database_id": "id-b" }] } }\n}\n',
};

for (const [file, text] of Object.entries(CONFIGS)) {
  test(`the command makes, binds and fills in the shelves in ${file}`, () => {
    const folder = mkdtempSync(join(tmpdir(), "shelves-"));
    try {
      const path = join(folder, file);
      writeFileSync(path, text);
      const wrangler = fakeWrangler();
      const add = (count, env) => addShelves({ path, count, env, wrangler: wrangler.run, say: () => {} });
      assert.equal(add(2), 2);
      const { rawConfig } = experimental_readRawConfig({ config: path });
      assert.deepEqual(rawConfig.d1_databases.map((entry) => ({ ...entry })), [
        { binding: "FORUM_DB", database_name: "forum-data", database_id: "id-0" },
        { binding: "PACKS_1", database_name: "forum-data-posts-1", database_id: "id-1", migrations_dir: "migrations-packs" },
        { binding: "PACKS_2", database_name: "forum-data-posts-2", database_id: "id-2", migrations_dir: "migrations-packs" },
      ]);
      assert.match(readFileSync(path, "utf8"), /mine/);
      assert.deepEqual(wrangler.asked.filter((line) => line.includes("migrations")), ["d1 migrations apply PACKS_1 --remote", "d1 migrations apply PACKS_2 --remote"]);
      // It stopped after making one: that one is used.
      wrangler.databases.push({ name: "beta-data-posts-1", uuid: "id-made" });
      assert.equal(add(1, "beta"), 1);
      const { env: { beta }, d1_databases: top } = experimental_readRawConfig({ config: path }).rawConfig;
      assert.deepEqual([beta.d1_databases.length, beta.d1_databases[1].database_id, top.length], [2, "id-made", 3]);
      assert.equal(wrangler.asked.filter((line) => line.startsWith("d1 create")).length, 2);
      assert.equal(wrangler.asked.at(-1), "d1 migrations apply PACKS_1 --remote --env beta");
      assert.throws(() => add(8), /7 more at most/);
      assert.equal(add(0), 2);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
}

test("the command's arguments", () => {
  assert.deepEqual(readArgs(["3"]), { count: 3, env: undefined });
  assert.deepEqual(readArgs(["1", "--env", "beta"]), { count: 1, env: "beta" });
  for (const wrong of [[], ["x"], ["10"], ["1", "--env"], ["1", "beta"], ["1", "--env", "beta", "x"]]) assert.equal(readArgs(wrong), null, wrong.join(" "));
});
