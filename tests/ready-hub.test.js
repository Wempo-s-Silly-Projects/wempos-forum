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

// The Durable Object around the publisher, and the check that everything goes
// when it can't do its job.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { objectStore, readyPublisher } from "../api/ready/hub.js";
import { TOO_LATE_SECONDS, checkReady } from "../api/ready/ready.js";
import { openSearch } from "../public/js/read/static-search.js";
import { ANN } from "./helpers/forum.js";
import { madeUpPlace, readyForum } from "./helpers/ready.js";

// Cloudflare gives and takes a blob as an ArrayBuffer, Node as a Uint8Array.
const toNode = (value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value);
const fromNode = (row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, value instanceof Uint8Array ? value.slice().buffer : value]));

function objectStorage() {
  const database = new DatabaseSync(":memory:");
  const kept = new Map();
  const storage = {
    alarmAt: null, written: 0,
    sql: {
      exec(text, ...values) {
        const statement = database.prepare(text);
        if (/^SELECT/.test(text)) return statement.all(...values.map(toNode)).map(fromNode);
        storage.written += Number(statement.run(...values.map(toNode)).changes);
        return [];
      },
    },
    transactionSync(work) {
      database.exec("BEGIN");
      try {
        work();
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    get: async (key) => structuredClone(kept.get(key)),
    put: async (key, value) => { kept.set(key, structuredClone(value)); },
    getAlarm: async () => storage.alarmAt,
    setAlarm: async (at) => { storage.alarmAt = at; },
  };
  return storage;
}

/** A forum whose READY binding is a made-up runtime around the real class. */
async function hubForum() {
  const f = await readyForum();
  const place = madeUpPlace();
  const Hub = readyPublisher((request) => f.answer(request), () => place);
  const objects = new Map();
  const net = { isDown: false };
  const env = Object.assign(f.env, { FILES_ACCOUNT_ID: "a", FILES_SCRIPT: "x-files", FILES_TOKEN: "t" });
  const open = (name) => {
    if (!objects.has(name)) {
      const storage = objectStorage();
      objects.set(name, { storage, hub: new Hub({ storage, waitUntil() {} }, env) });
    }
    return objects.get(name);
  };
  env.READY = { getByName: (name) => ({ fetch: async (address, init) => {
    if (net.isDown) throw new Error("over the daily allowance");
    return open(name).hub.fetch(new Request(address, init));
  } }) };
  const { hub, storage } = open("publisher");
  const ring = async () => { storage.alarmAt = null; await hub.alarm(); };
  return { ...f, env, place, net, objects, storage, ring, check: () => checkReady(env, { target: () => place }) };
}

const NO_SEARCH = { clear: false, changes: new Map() };

test("the store keeps search files, big ones too, and forgets them", async () => {
  const storage = objectStorage();
  const save = (changes, clear = false) => objectStore(storage).save({}, new Map(), new Set(), { clear, changes: new Map(changes) });
  const big = Uint8Array.from({ length: 2_500_000 }, (_, at) => at % 251);
  const many = Array.from({ length: 2_000 }, (_, at) => [`ready/search/${at}.bin`, new Uint8Array([at % 256, 7])]);
  storage.written = 0;
  await save([["ready/search/big.bin", big], ...many]);
  assert.ok(storage.written < 300, `${storage.written} rows`);
  const read = (key) => objectStore(storage).readSearch(key);
  assert.deepEqual(await read("ready/search/big.bin"), big);
  for (const [key, bytes] of many) assert.deepEqual(await read(key), bytes);
  await save([["ready/search/big.bin", null], ["ready/search/5.bin", new Uint8Array([9])]]);
  assert.equal(await read("ready/search/big.bin"), null);
  assert.deepEqual(await read("ready/search/5.bin"), new Uint8Array([9]));
  assert.deepEqual(await read("ready/search/6.bin"), new Uint8Array([6, 7]));
  await save([["search-state/new.json", new Uint8Array([1])]], true);
  assert.equal(await read("ready/search/6.bin"), null);
  assert.deepEqual(await read("search-state/new.json"), new Uint8Array([1]));
});

test("the store keeps files in parts and writes only what changed", async () => {
  const storage = objectStorage();
  const store = objectStore(storage);
  assert.equal(await store.load(), null);
  const files = new Map(Array.from({ length: 2000 }, (_, id) => [`/posts/${id}.html`, { hash: String(id), mentions: [id, id + 1] }]));
  await store.save({ seen: 3 }, files, new Set(files.keys()), NO_SEARCH);
  assert.deepEqual(new Map([...(await store.load()).files].sort()), new Map([...files].sort()));
  storage.written = 0;
  files.delete("/posts/7.html");
  await store.save({ seen: 4 }, files, new Set(["/posts/7.html"]), NO_SEARCH);
  assert.ok(storage.written <= 4, `${storage.written} rows`);
  const again = await store.load();
  assert.equal(again.files.has("/posts/7.html"), false);
  assert.equal(again.files.size, 1999);
  assert.equal(again.state.seen, 4);
});

test("a very long list of files still fits in rows", async () => {
  const storage = objectStorage();
  const files = new Map([["/a.html", { mentions: Array.from({ length: 400_000 }, (_, id) => id) }]]);
  await objectStore(storage).save({}, files, new Set(["/a.html"]), NO_SEARCH);
  assert.equal((await objectStore(storage).load()).files.get("/a.html").mentions.length, 400_000);
});

test("a write makes the publisher look, and its makers make the pages", async () => {
  const f = await hubForum();
  await f.check();
  assert.ok(f.storage.alarmAt <= Date.now());
  await f.ring();
  assert.ok(f.place.up.has("/index.html"));
  assert.ok(f.objects.has("maker-1") && f.objects.has("maker-2"));
  assert.deepEqual(f.problems, []);
});

test("the search files a reader gets are the store's own, and go with what's hidden", async () => {
  const f = await hubForum();
  f.post(10, ANN, { body: "the purple flamingo lamp" });
  const fetch = async (address) => new Response(f.place.up.get(address)?.body ?? null, { status: f.place.up.has(address) ? 200 : 404 });
  const find = () => openSearch({ fetch, base: "/" })("flamingo");
  await f.ring();
  assert.deepEqual((await find()).map(({ thread }) => thread), [10]);
  f.post(20, ANN, { body: "another flamingo" });
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 10");
  await f.ring();
  assert.ok(!f.place.everything().includes("purple"));
  assert.deepEqual((await find()).map(({ thread }) => thread), [20]);
  assert.deepEqual(f.problems, []);
});

test("when the place is down the look comes back soon, and nothing is forgotten", async () => {
  const f = await hubForum();
  f.place.isDown = true;
  await f.ring();
  assert.ok(f.storage.alarmAt - Date.now() <= 3_000);
  f.place.isDown = false;
  await f.ring();
  assert.ok(f.place.up.size > 0);
});

test("no publisher after a change: every file goes, once", async () => {
  const f = await hubForum();
  await f.ring();
  await f.run("INSERT INTO page_changes (kind, ref, bumps, at) VALUES ('post', 1, 0, ?)", Math.floor(Date.now() / 1000));
  f.net.isDown = true;
  await f.check();
  assert.equal(f.place.up.size, 0);
  const { publishes } = f.place;
  await f.check();
  assert.equal(f.place.publishes, publishes);
  // It comes back: it must not think its files are still up.
  f.net.isDown = false;
  await f.ring();
  assert.equal(f.place.up.size, 0);
});

test("a change that waited too long takes everything away; a new post doesn't", async () => {
  const f = await hubForum();
  await f.ring();
  const long = Math.floor(Date.now() / 1000) - TOO_LATE_SECONDS - 5;
  await f.run("INSERT INTO page_changes (kind, ref, bumps, at) VALUES ('fresh', 1, 0, ?)", long);
  await f.check();
  assert.ok(f.place.up.size > 0);
  await f.run("INSERT INTO page_changes (kind, ref, bumps, at) VALUES ('post', 1, 0, ?)", long);
  await f.check();
  assert.equal(f.place.up.size, 0);
});

test("a slow upload can't put files back after everything was taken away", async () => {
  const f = await hubForum();
  f.post(50, 3);
  await f.ring();
  f.place.beforeLive = async (files) => {
    if (!files.size) return;
    f.place.beforeLive = null;
    await f.run("INSERT INTO page_changes (kind, ref, bumps, at) VALUES ('post', 1, 0, ?)", Math.floor(Date.now() / 1000));
    f.net.isDown = true;
    f.place.sizes = [];
    await f.check();
    f.net.isDown = false;
  };
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 50");
  await f.ring();
  assert.equal(f.place.beforeLive, null, "the look was uploading");
  assert.ok(f.place.sizes.length > 0 && f.place.sizes.every((size) => size === 0), "nothing went live in between");
  assert.equal(f.place.up.size, 0);
  await f.ring();
  assert.equal(f.place.up.size, 0);
});

test("when taking everything away fails, the next minute tries again", async () => {
  const f = await hubForum();
  await f.ring();
  f.run("INSERT INTO page_changes (kind, ref, bumps, at) VALUES ('post', 1, 0, ?)", Math.floor(Date.now() / 1000));
  Object.assign(f.net, { isDown: true });
  f.place.isDown = true;
  await assert.rejects(f.check());
  f.place.isDown = false;
  await f.check();
  assert.equal(f.place.up.size, 0);
});

test("READY_PAGES off takes every file away", async () => {
  const f = await hubForum();
  await f.ring();
  f.env.READY_PAGES = "off";
  await f.ring();
  assert.equal(f.place.up.size, 0);
});
