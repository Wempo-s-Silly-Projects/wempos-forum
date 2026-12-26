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

// Offline threads (perf wave 2026-12): POST /api/posts/still-visible tells a
// member which saved threads and replies they may still read. Every way a
// post can disappear for a viewer (hidden, deleted, banned author, block
// either way, hidden root) must come back invisible, and staff get no bypass
// here: a saved copy never holds a hidden post, not even an admin's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";

type Verdict = { id: number; visible: boolean; replies: number[] };
const PATH = "/api/posts/still-visible";

async function world() {
  const env = makeEnv();
  const db = env.__sqlite;
  const viewer = await seedUser(db, { username: "viewer" });
  const alice = await seedUser(db, { username: "alice" });
  const blocked = await seedUser(db, { username: "blocked" });
  const blocker = await seedUser(db, { username: "blocker" });
  const banned = await seedUser(db, { username: "banned" });
  const expired = await seedUser(db, { username: "expired" });
  const admin = await seedUser(db, { username: "admin", role: "admin" });
  const root = seedPost(db, { authorId: alice, body: "root" });
  const ok = seedPost(db, { authorId: alice, body: "fine", parentId: root });
  const hidden = seedPost(db, { authorId: alice, body: "hidden", parentId: root, visibility: "hidden" });
  const byBlocked = seedPost(db, { authorId: blocked, body: "i was blocked", parentId: root });
  const byBlocker = seedPost(db, { authorId: blocker, body: "i blocked you", parentId: root });
  const byBanned = seedPost(db, { authorId: banned, body: "banned", parentId: root });
  const byExpired = seedPost(db, { authorId: expired, body: "ban over", parentId: root });
  const deleted = seedPost(db, { authorId: alice, body: "gone", parentId: root });
  const otherRoot = seedPost(db, { authorId: alice, body: "another thread" });
  const elsewhere = seedPost(db, { authorId: alice, body: "reply in another thread", parentId: otherRoot });
  const hiddenRoot = seedPost(db, { authorId: alice, body: "hidden root", visibility: "hidden" });
  const underHidden = seedPost(db, { authorId: alice, body: "public reply under hidden root", parentId: hiddenRoot });
  const bannedRoot = seedPost(db, { authorId: banned, body: "banned root" });
  db.prepare("DELETE FROM posts WHERE id = ?").run(deleted);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(viewer, blocked, now());
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(blocker, viewer, now());
  seedBan(db, banned);
  seedBan(db, expired, -60);
  return {
    env, db, viewer, alice, admin, blocked, root, ok, hidden, byBlocked, byBlocker, byBanned, byExpired, deleted,
    otherRoot, elsewhere, hiddenRoot, underHidden, bannedRoot,
  };
}

async function ask(env: ReturnType<typeof makeEnv>, session: ReturnType<typeof forgeSession> | null, threads: unknown) {
  return call(env, PATH, { method: "POST", body: { threads }, session });
}

test("still-visible: a member keeps only what they may read, per thread", async () => {
  const w = await world();
  const res = await ask(w.env, forgeSession(w.db, w.viewer), [
    { id: w.root, replies: [w.ok, w.hidden, w.byBlocked, w.byBlocker, w.byBanned, w.byExpired, w.deleted, w.elsewhere] },
    { id: w.hiddenRoot, replies: [w.underHidden] },
    { id: w.bannedRoot, replies: [] },
    { id: w.deleted, replies: [] },
  ]);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const { threads } = await res.json<{ threads: Verdict[] }>();
  assert.deepEqual(threads, [
    // expired ban restores; a reply from another thread never counts here
    { id: w.root, visible: true, replies: [w.ok, w.byExpired] },
    { id: w.hiddenRoot, visible: false, replies: [] },
    { id: w.bannedRoot, visible: false, replies: [] },
    { id: w.deleted, visible: false, replies: [] },
  ]);
});

test("still-visible: the blocked member must NOT see the blocker's thread either", async () => {
  const w = await world();
  const viewersThread = seedPost(w.db, { authorId: w.viewer, body: "viewer's own thread" });
  const res = await ask(w.env, forgeSession(w.db, w.blocked), [{ id: viewersThread, replies: [] }, { id: w.root, replies: [w.ok] }]);
  const { threads } = await res.json<{ threads: Verdict[] }>();
  assert.deepEqual(threads.map((thread) => thread.visible), [false, true]);
});

test("still-visible: staff are checked like members (no hidden post in a saved copy)", async () => {
  const w = await world();
  const res = await ask(w.env, forgeSession(w.db, w.admin), [
    { id: w.root, replies: [w.ok, w.hidden, w.byBanned] },
    { id: w.hiddenRoot, replies: [w.underHidden] },
  ]);
  const { threads } = await res.json<{ threads: Verdict[] }>();
  assert.deepEqual(threads, [
    { id: w.root, visible: true, replies: [w.ok] },
    { id: w.hiddenRoot, visible: false, replies: [] },
  ]);
});

test("still-visible: guests, missing CSRF and bad bodies are refused", async () => {
  const w = await world();
  assert.ok([401, 403].includes((await ask(w.env, null, [])).status));
  const guest = forgeSession(w.db, null);
  assert.equal((await ask(w.env, guest, [{ id: w.root, replies: [] }])).status, 401);
  const session = forgeSession(w.db, w.viewer);
  const noCsrf = await call(w.env, PATH, { method: "POST", body: { threads: [] }, session: { cookie: session.cookie, csrf: "" } });
  assert.equal(noCsrf.status, 403);
  for (const threads of ["x", [{ id: "nope", replies: [] }], [{ id: 1 }], [{ id: 1, replies: [0] }],
    Array.from({ length: 51 }, (_, index) => ({ id: index + 1, replies: [] })),
    [{ id: 1, replies: Array.from({ length: 201 }, (_, index) => index + 1) }]]) {
    assert.equal((await ask(w.env, session, threads)).status, 400, JSON.stringify(threads).slice(0, 60));
  }
  const empty = await ask(w.env, session, []);
  assert.deepEqual(await empty.json(), { threads: [] });
});

test("still-visible: a full request stays one bind per query (json_each)", async () => {
  const w = await world();
  const replies = Array.from({ length: 200 }, (_, index) => index + 1000);
  const threads = Array.from({ length: 50 }, (_, index) => ({ id: index === 0 ? w.root : index + 5000, replies: index === 0 ? [w.ok] : replies }));
  const res = await ask(w.env, forgeSession(w.db, w.viewer), threads);
  assert.equal(res.status, 200);
  const body = await res.json<{ threads: Verdict[] }>();
  assert.equal(body.threads.length, 50);
  assert.deepEqual(body.threads[0], { id: w.root, visible: true, replies: [w.ok] });
  assert.ok(body.threads.slice(1).every((thread) => !thread.visible));
});
