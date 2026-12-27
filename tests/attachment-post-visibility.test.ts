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

// GET /api/attachments/:id follows the owning post's visibility. A post a
// guest can read keeps the year-long public cache; a post a guest can't read
// (hidden, author banned, hidden or banned ancestor) answers the same 404 as
// an unknown id to everyone but staff, and staff get it uncacheable. A URL
// fetched while its post was public stops working at the Worker once the
// post goes hidden, even when the edge cache still holds the bytes.
import assert from "node:assert/strict";
import test from "node:test";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { setGlobal } from "./helpers/globals.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";

type Db = TestEnv["__sqlite"];
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 7, 7, 7, 7]);
const PUBLIC_CACHE = "public, max-age=31536000, immutable";
const PRIVATE_CACHE = "private, no-store";
let next = 0;

function attach(db: Db, postId: number, authorId: number): string {
  next += 1;
  const id = `aaaaaaaa-0000-4000-8000-${String(next).padStart(12, "0")}`;
  db.prepare(
    "INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved', ?)",
  ).run(id, postId, authorId, now(), String(next).padStart(64, "0"));
  db.prepare("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)").run(id, PNG);
  return id;
}

async function world() {
  const env = makeEnv();
  const db = env.__sqlite;
  const alice = await seedUser(db, { username: "alice" });
  const bob = await seedUser(db, { username: "bob" });
  const banned = await seedUser(db, { username: "banned" });
  const admin = await seedUser(db, { username: "admin", role: "moderator" });
  const owner = await seedUser(db, { username: "owner", role: "admin" });
  seedBan(db, banned);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(bob, alice, now());
  const root = seedPost(db, { authorId: alice, body: "public root" });
  const hiddenRoot = seedPost(db, { authorId: alice, body: "hidden root", visibility: "hidden" });
  const bannedRoot = seedPost(db, { authorId: banned, body: "banned root" });
  const hiddenReply = seedPost(db, { authorId: alice, body: "hidden reply", parentId: root, visibility: "hidden" });
  const underHidden = seedPost(db, { authorId: alice, body: "reply under hidden", parentId: hiddenRoot });
  const underBanned = seedPost(db, { authorId: alice, body: "reply under banned", parentId: bannedRoot });
  const deep = seedPost(db, { authorId: alice, body: "level 2 under hidden reply", parentId: hiddenReply });
  const att = {
    public: attach(db, root, alice),
    hiddenRoot: attach(db, hiddenRoot, alice),
    bannedRoot: attach(db, bannedRoot, banned),
    hiddenReply: attach(db, hiddenReply, alice),
    underHidden: attach(db, underHidden, alice),
    underBanned: attach(db, underBanned, alice),
    deep: attach(db, deep, alice),
  };
  const sessions = {
    alice: forgeSession(db, alice),
    bob: forgeSession(db, bob),
    banned: forgeSession(db, banned),
    admin: forgeSession(db, admin),
    owner: forgeSession(db, owner),
  };
  return { env, db, root, att, sessions };
}

const unknownId = "bbbbbbbb-0000-4000-8000-000000000000";

test("attachments on posts a guest can't read answer the unknown-id 404 to guests and members", async () => {
  const { env, att, sessions } = await world();
  const unknown = await call(env, `/api/attachments/${unknownId}`);
  assert.equal(unknown.status, 404);
  const notFound = await unknown.text();
  for (const [name, id] of Object.entries(att)) {
    if (name === "public") continue;
    for (const session of [null, sessions.alice, sessions.bob, sessions.banned]) {
      const response = await call(env, `/api/attachments/${id}?v=v1`, { session });
      assert.equal(response.status, 404, `${name} must not serve`);
      assert.equal(await response.text(), notFound, `${name} answers like an unknown id`);
      assert.equal(response.headers.get("Cache-Control"), unknown.headers.get("Cache-Control"));
    }
  }
});

test("staff still get those bytes, uncacheable", async () => {
  const { env, att, sessions } = await world();
  for (const session of [sessions.admin, sessions.owner]) {
    for (const [name, id] of Object.entries(att)) {
      if (name === "public") continue;
      const response = await call(env, `/api/attachments/${id}?v=v1`, { session });
      assert.equal(response.status, 200, `staff see ${name}`);
      assert.equal(response.headers.get("Cache-Control"), PRIVATE_CACHE);
      assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PNG);
    }
  }
});

test("a guest-visible post keeps the public year-long cache for everyone, blocks included", async () => {
  const { env, att, sessions } = await world();
  for (const session of [null, sessions.bob, sessions.admin]) {
    const response = await call(env, `/api/attachments/${att.public}?v=v1`, { session });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), PUBLIC_CACHE);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PNG);
  }
});

test("a URL fetched while public stops serving once the post is hidden, even with the bytes edge-cached", async () => {
  const store = new Map<string, { bytes: Uint8Array; headers: [string, string][] }>();
  setGlobal("caches", {
    default: {
      async match(request: Request) {
        const entry = store.get(request.url);
        return entry ? new Response(entry.bytes.slice(), { status: 200, headers: entry.headers }) : undefined;
      },
      async put(request: Request, response: Response) {
        store.set(request.url, { bytes: new Uint8Array(await response.arrayBuffer()), headers: [...response.headers] });
      },
    },
  });
  try {
    const { env, db, root, att, sessions } = await world();
    const first = await call(env, `/api/attachments/${att.public}?v=v1`);
    assert.equal(first.status, 200);
    assert.ok(store.size > 0, "the bytes went into the edge cache");
    db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(root);
    const after = await call(env, `/api/attachments/${att.public}?v=v1`);
    assert.equal(after.status, 404, "hidden post: the cached bytes are not served");
    const staff = await call(env, `/api/attachments/${att.public}?v=v1`, { session: sessions.admin });
    assert.equal(staff.status, 200);
    assert.equal(staff.headers.get("Cache-Control"), PRIVATE_CACHE, "a cache hit never carries the public header to a hidden post");
    db.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(root);
    seedBan(db, Number(db.prepare("SELECT author_id FROM posts WHERE id = ?").get(root)?.author_id));
    assert.equal((await call(env, `/api/attachments/${att.public}?v=v1`)).status, 404, "author banned later: gone too");
  } finally {
    Reflect.deleteProperty(globalThis, "caches");
  }
});
