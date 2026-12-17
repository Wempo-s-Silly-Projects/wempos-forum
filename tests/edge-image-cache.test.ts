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

// CPU profiling (2026-12-17) found image serving was the forum's costliest
// Worker path: D1 returns BLOBs as number arrays, and one attachment took
// 224 ms of CPU. Approved image bytes now come from the Workers Cache API.
// These tests pin the safety side: the metadata check still runs on every
// request, so revocation, a new version or removal is never served stale,
// and pending avatars stay private. Also: the client-error prune runs only
// on the daily cron, not every minute.
import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker.ts";
import { cachedImageResponse } from "../api/core/images.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { setGlobal } from "./helpers/globals.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const PNG_B = new Uint8Array([...PNG.slice(0, 12), 9, 9, 9, 9]);

// A per-test stand-in for caches.default: stores bytes + headers by URL.
function installFakeCache() {
  const store = new Map<string, { bytes: Uint8Array; headers: [string, string][] }>();
  const stats = { hits: 0, puts: 0 };
  setGlobal("caches", {
    default: {
      async match(request: Request) {
        const entry = store.get(request.url);
        if (!entry) return undefined;
        stats.hits += 1;
        return new Response(entry.bytes.slice(), { status: 200, headers: entry.headers });
      },
      async put(request: Request, response: Response) {
        stats.puts += 1;
        store.set(request.url, { bytes: new Uint8Array(await response.arrayBuffer()), headers: [...response.headers] });
      },
    },
  });
  return { store, stats, remove: () => Reflect.deleteProperty(globalThis, "caches") };
}

// Records every SQL text the handlers prepare, to see whether blobs were read.
type Db = TestEnv["__sqlite"];
function spySql(env: TestEnv) {
  const seen: string[] = [];
  const db = env.FORUM_DB;
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    seen.push(sql);
    return prepare(sql);
  };
  return seen;
}

test("cachedImageResponse: miss builds and stores, hit skips the build", async () => {
  const fake = installFakeCache();
  try {
    const request = new Request("https://wempos-forum.com/api/avatars/1");
    let builds = 0;
    const build = async () => {
      builds += 1;
      return new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } });
    };
    const first = await cachedImageResponse(request, "/__edge-cache/x/1", build);
    const second = await cachedImageResponse(request, "/__edge-cache/x/1", build);
    assert.equal(builds, 1);
    assert.ok(first && second);
    assert.deepEqual(new Uint8Array(await first.arrayBuffer()), PNG);
    assert.deepEqual(new Uint8Array(await second.arrayBuffer()), PNG);
    assert.equal(fake.stats.puts, 1);
    assert.equal(fake.stats.hits, 1);
  } finally {
    fake.remove();
  }
});

test("cachedImageResponse: a null build is not stored, and no Cache API is a plain build", async () => {
  const request = new Request("https://wempos-forum.com/api/avatars/1");
  assert.equal(await cachedImageResponse(request, "/__edge-cache/none", async () => null), null);
  const fake = installFakeCache();
  try {
    assert.equal(await cachedImageResponse(request, "/__edge-cache/none", async () => null), null);
    assert.equal(fake.stats.puts, 0);
  } finally {
    fake.remove();
  }
});

test("cachedImageResponse: a broken cache still serves", async () => {
  setGlobal("caches", { default: { match: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); } } });
  try {
    const response = await cachedImageResponse(
      new Request("https://wempos-forum.com/x"), "/__edge-cache/y",
      async () => new Response(PNG, { status: 200 }),
    );
    assert.equal(response?.status, 200);
  } finally {
    Reflect.deleteProperty(globalThis, "caches");
  }
});

function setAvatar(sqlite: Db, userId: number, bytes: Uint8Array, version: string | number) {
  sqlite.prepare(
    "UPDATE users SET avatar_status = 'approved', avatar_mime = 'image/png', avatar_data = ?, avatar_updated_at = ?, avatar_version = ? WHERE id = ?",
  ).run(bytes, now(), version, userId);
}

test("avatars: approved bytes are cached; a new version or removal is never served stale", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const sqlite = env.__sqlite;
    const userId = await seedUser(sqlite, { username: "pic_owner" });
    setAvatar(sqlite, userId, PNG, "v1");
    const sql = spySql(env);
    const blobReads = () => sql.filter((text) => /SELECT avatar_data FROM/.test(text)).length;

    const first = await call(env, `/api/avatars/${userId}`);
    assert.equal(first.status, 200);
    assert.deepEqual(new Uint8Array(await first.arrayBuffer()), PNG);
    const second = await call(env, `/api/avatars/${userId}`);
    assert.equal(second.status, 200);
    assert.deepEqual(new Uint8Array(await second.arrayBuffer()), PNG);
    assert.equal(blobReads(), 1, "second view comes from the edge cache");

    setAvatar(sqlite, userId, PNG_B, "v2");
    const changed = await call(env, `/api/avatars/${userId}`);
    assert.deepEqual(new Uint8Array(await changed.arrayBuffer()), PNG_B, "new version, new bytes");

    sqlite.prepare(
      "UPDATE users SET avatar_status = NULL, avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL, avatar_version = NULL WHERE id = ?",
    ).run(userId);
    const removed = await call(env, `/api/avatars/${userId}`);
    assert.equal(removed.status, 404, "a removed avatar is gone even with bytes in the cache");
  } finally {
    fake.remove();
  }
});

test("avatars: a pending picture still shows only to its owner, never from the cache", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const sqlite = env.__sqlite;
    const userId = await seedUser(sqlite, { username: "pending_pic" });
    setAvatar(sqlite, userId, PNG, "v1");
    sqlite.prepare(
      "UPDATE users SET avatar_status = 'pending', pending_avatar_mime = 'image/png', pending_avatar_data = ?, pending_avatar_updated_at = ?, pending_avatar_version = 'p1' WHERE id = ?",
    ).run(PNG_B, now(), userId);

    const guest = await call(env, `/api/avatars/${userId}`);
    assert.deepEqual(new Uint8Array(await guest.arrayBuffer()), PNG, "guests see the approved picture");
    const owner = await call(env, `/api/avatars/${userId}`, { session: forgeSession(sqlite, userId) });
    assert.equal(owner.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(new Uint8Array(await owner.arrayBuffer()), PNG_B, "the owner sees the pending one");
    const guestAgain = await call(env, `/api/avatars/${userId}`);
    assert.deepEqual(new Uint8Array(await guestAgain.arrayBuffer()), PNG, "pending bytes never reach the cache");
  } finally {
    fake.remove();
  }
});

function seedApprovedAttachment(sqlite: Db, { authorId, id, hash, bytes }: { authorId: number; id: string; hash: string; bytes: Uint8Array }) {
  const postId = seedPost(sqlite, { authorId, body: "pic post" });
  sqlite.prepare(
    "INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved', ?)",
  ).run(id, postId, authorId, now(), hash);
  sqlite.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(id, bytes);
}

test("attachments: approved bytes are cached, but a revoked hash is a 404 at once", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const sqlite = env.__sqlite;
    const authorId = await seedUser(sqlite, { username: "poster" });
    const id = "11111111-2222-3333-4444-555555555555";
    seedApprovedAttachment(sqlite, { authorId, id, hash: "a".repeat(64), bytes: PNG });
    const sql = spySql(env);
    const chunkReads = () => sql.filter((text) => /FROM attachment_chunks/.test(text)).length;

    const first = await call(env, `/api/attachments/${id}?v=v1`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
    assert.deepEqual(new Uint8Array(await first.arrayBuffer()), PNG);
    const second = await call(env, `/api/attachments/${id}?v=v1`);
    assert.deepEqual(new Uint8Array(await second.arrayBuffer()), PNG);
    assert.equal(chunkReads(), 1, "second view comes from the edge cache");

    sqlite.prepare("INSERT INTO revoked_attachment_hashes (hash, revoked_at) VALUES (?, ?)").run("a".repeat(64), now());
    const revoked = await call(env, `/api/attachments/${id}?v=v1`);
    assert.equal(revoked.status, 404, "revocation wins over the cache");
  } finally {
    fake.remove();
  }
});

function seedOldClientError(sqlite: Db) {
  sqlite.prepare(
    "INSERT INTO client_errors_daily (day, route, kind, fingerprint, count) VALUES ('2000-01-01', '/', 'error', 'f', 1)",
  ).run();
}
const oldErrorRows = (sqlite: Db) => sqlite.prepare("SELECT COUNT(*) AS n FROM client_errors_daily WHERE day = '2000-01-01'").get()?.n;

test("cron: the minute tick leaves client-error pruning to the daily run", async () => {
  const env = makeEnv();
  const sqlite = env.__sqlite;
  seedOldClientError(sqlite);
  await worker.scheduled({ cron: "* * * * *" } as unknown as ScheduledController, env);
  assert.equal(oldErrorRows(sqlite), 1, "minute tick does not prune");
  await worker.scheduled({ cron: "17 3 * * *" } as unknown as ScheduledController, env);
  assert.equal(oldErrorRows(sqlite), 0, "daily run prunes");
});

test("avatars: a request naming the current ?v= is kept for a year; no or an old ?v= keeps the 1 h cache", async () => {
  const fake = installFakeCache();
  try {
    const env = makeEnv();
    const userId = await seedUser(env.__sqlite, { username: "pic_keep" });
    setAvatar(env.__sqlite, userId, PNG, "v7");
    const current = await call(env, `/api/avatars/${userId}?v=v7`);
    assert.equal(current.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
    const again = await call(env, `/api/avatars/${userId}?v=v7`);
    assert.equal(again.headers.get("Cache-Control"), "public, max-age=31536000, immutable", "also from the edge cache");
    for (const query of ["", "?v=v6", "?v="]) {
      const other = await call(env, `/api/avatars/${userId}${query}`);
      assert.equal(other.headers.get("Cache-Control"), "public, max-age=3600", `plain cache for "${query}"`);
    }
  } finally {
    fake.remove();
  }
});
