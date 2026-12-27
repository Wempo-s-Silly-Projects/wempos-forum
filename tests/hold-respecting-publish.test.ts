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

// One publish gate for moderation restores: approve, Restore (unhide),
// flag-hold release, case overturn and move-reply never put a post where a
// guest can read it while a live mod hold remains that the actor may not
// release. Owner holds are the owner's to lift; Take It Down holds are never
// lifted by Restore at all.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";

interface World {
  env: TestEnv;
  owner: ForgedSession;
  admin: ForgedSession;
  member: ForgedSession;
  ownerId: number;
  adminId: number;
  admin2Id: number;
  memberId: number;
}

let counter = 0;
async function world(modules: string[] = []): Promise<World> {
  counter += 1;
  const env = makeEnv({ CAPTCHA: "off" });
  const db = env.__sqlite;
  const ownerId = await seedUser(db, { username: "hpowner" + counter, role: "admin" });
  const adminId = await seedUser(db, { username: "hpadmin" + counter, role: "moderator" });
  const admin2Id = await seedUser(db, { username: "hpadmintwo" + counter, role: "moderator" });
  const memberId = await seedUser(db, { username: "hpmember" + counter });
  const owner = forgeSession(db, ownerId);
  for (const key of modules) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key, value: true } });
    assert.equal(res.status, 200, key);
  }
  return { env, owner, admin: forgeSession(db, adminId), member: forgeSession(db, memberId), ownerId, adminId, admin2Id, memberId };
}

const visibilityOf = (w: World, id: number): string =>
  String((w.env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(id) as { visibility: string }).visibility);
const parentOf = (w: World, id: number): number | null => {
  const row = w.env.__sqlite.prepare("SELECT parent_id FROM posts WHERE id = ?").get(id) as { parent_id: number | null };
  return row.parent_id === null ? null : Number(row.parent_id);
};
const approvalOf = (w: World, id: number): string | undefined =>
  (w.env.__sqlite.prepare("SELECT status FROM post_approvals WHERE post_id = ?").get(id) as { status: string } | undefined)?.status;
const hide = (w: World, id: number): void => {
  w.env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(id);
};
const hold = (w: World, id: number, kind: string, holderId: number | null): number => {
  const db = w.env.__sqlite;
  db.prepare("INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) " +
    "SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, ?, ?, ? FROM posts WHERE id = ?").run(kind, holderId, now(), id);
  return Number((db.prepare("SELECT last_insert_rowid() AS id").get() as { id: number }).id);
};
const guestSees = async (w: World, id: number): Promise<boolean> =>
  (await call(w.env, `/api/posts/${id}`, { session: forgeSession(w.env.__sqlite, null) })).status === 200;
const post = (w: World, session: ForgedSession, path: string, body: unknown = {}) =>
  call(w.env, path, { method: "POST", session, body });
const unhide = (w: World, session: ForgedSession, body: unknown) => post(w, session, "/api/admin/posts/unhide", body);

async function heldPost(w: World): Promise<number> {
  const put = (key: string, value: unknown) => call(w.env, "/api/admin/settings", { method: "PUT", session: w.owner, body: { key, value } });
  assert.equal((await put("approve-post-count", true)).status, 200);
  assert.equal((await put("approve_post_count", 5)).status, 200);
  const res = await post(w, w.member, "/api/posts", { body: "CANARYHELDZQ held post" });
  assert.equal(res.status, 202);
  return (await res.json<{ id: number }>()).id;
}

// ---- C2-01: approve ---------------------------------------------------------

test("approve refuses a pending post that carries a live case hold", async () => {
  const w = await world();
  const id = await heldPost(w);
  hold(w, id, "case", 1);
  const res = await post(w, w.admin, `/api/admin/post-approvals/${id}/approve`);
  assert.equal(res.status, 409);
  assert.equal(visibilityOf(w, id), "hidden");
  assert.equal(approvalOf(w, id), "pending", "the queue row is left as it was");
  assert.equal(await guestSees(w, id), false);
});

test("approve from rejected refuses while a live hold remains, publishes once it is gone", async () => {
  const w = await world();
  const id = await heldPost(w);
  assert.equal((await post(w, w.admin, `/api/admin/post-approvals/${id}/reject`)).status, 200);
  const caseHold = hold(w, id, "case", 1);
  assert.equal((await post(w, w.admin, `/api/admin/post-approvals/${id}/approve`)).status, 409);
  assert.equal(visibilityOf(w, id), "hidden");
  assert.equal(approvalOf(w, id), "rejected");
  w.env.__sqlite.prepare("UPDATE mod_holds SET released_at = ? WHERE id = ?").run(now(), caseHold);
  assert.equal((await post(w, w.admin, `/api/admin/post-approvals/${id}/approve`)).status, 200);
  assert.equal(visibilityOf(w, id), "public");
});

test("Restore refuses a post still waiting for approval", async () => {
  const w = await world();
  const id = await heldPost(w);
  assert.equal((await unhide(w, w.admin, { ids: [id] })).status, 409);
  assert.equal(visibilityOf(w, id), "hidden");
  assert.equal(approvalOf(w, id), "pending");
});

// ---- C2-02: Take It Down and owner holds -------------------------------------

async function takenDown(w: World): Promise<number> {
  const created = await post(w, w.member, "/api/posts", { body: "CANARYNCIIZQ removed under take it down" });
  assert.equal(created.status, 201);
  const id = (await created.json<{ id: number }>()).id;
  const filed = await post(w, w.member, "/api/take-it-down", {
    locations: "post " + id, actingFor: "self", goodFaith: true, details: "", signature: "Made Up", contact: "made-up",
  });
  assert.equal(filed.status, 201);
  const requestId = (await filed.json<{ id: number }>()).id;
  assert.equal((await post(w, w.owner, `/api/admin/take-it-down/${requestId}/remove`, { postIds: [id] })).status, 200);
  assert.equal(await guestSees(w, id), false);
  return id;
}
const liveHoldIds = (w: World, id: number): number[] =>
  (w.env.__sqlite.prepare("SELECT id FROM mod_holds WHERE target_id = ? AND released_at IS NULL").all(id) as { id: number }[]).map((r) => Number(r.id));

test("an admin can't release the owner's Take It Down hold through Restore", async () => {
  const w = await world();
  const id = await takenDown(w);
  const [holdId] = liveHoldIds(w, id);
  assert.ok(holdId);
  const res = await unhide(w, w.admin, { ids: [id], release: [holdId], reason: "x" });
  assert.equal(res.status, 409);
  assert.equal(visibilityOf(w, id), "hidden");
  assert.deepEqual(liveHoldIds(w, id), [holdId]);
  assert.equal(await guestSees(w, id), false);
});

test("not even the owner lifts a Take It Down hold through Restore", async () => {
  const w = await world();
  const id = await takenDown(w);
  const [holdId] = liveHoldIds(w, id);
  assert.equal((await unhide(w, w.owner, { ids: [id] })).status, 409);
  assert.equal((await unhide(w, w.owner, { ids: [id], release: [holdId], reason: "x" })).status, 409);
  assert.equal(visibilityOf(w, id), "hidden");
  assert.deepEqual(liveHoldIds(w, id), [holdId]);
});

test("an owner's hold is the owner's to release; another admin's still needs only a tick and a reason", async () => {
  const w = await world();
  const p = seedPost(w.env.__sqlite, { authorId: w.memberId, body: "owner hid this" });
  hide(w, p);
  const ownerHold = hold(w, p, "staff", w.ownerId);
  assert.equal((await unhide(w, w.admin, { ids: [p], release: [ownerHold], reason: "x" })).status, 409);
  assert.equal(visibilityOf(w, p), "hidden");
  assert.equal((await unhide(w, w.owner, { ids: [p] })).status, 200, "the owner's own hold, default release");
  assert.equal(visibilityOf(w, p), "public");
  const q = seedPost(w.env.__sqlite, { authorId: w.memberId, body: "admin two hid this" });
  hide(w, q);
  const otherHold = hold(w, q, "staff", w.admin2Id);
  assert.equal((await unhide(w, w.admin, { ids: [q], release: [otherHold], reason: "agreed" })).status, 200);
  assert.equal(visibilityOf(w, q), "public");
});

// ---- C2-03: move-reply ------------------------------------------------------

test("move-reply refuses replies that a guest can't see where they are now", async () => {
  const w = await world(["move-posts"]);
  const db = w.env.__sqlite;
  const target = seedPost(db, { authorId: w.memberId, body: "public target" });
  const hiddenRoot = seedPost(db, { authorId: w.memberId, body: "hidden root" });
  hide(w, hiddenRoot);
  const underHidden = seedPost(db, { authorId: w.memberId, body: "CANARYUNDERHIDDENZQ", parentId: hiddenRoot });
  const openRoot = seedPost(db, { authorId: w.memberId, body: "open root" });
  const hiddenReply = seedPost(db, { authorId: w.memberId, body: "hidden reply", parentId: openRoot });
  hide(w, hiddenReply);
  const deep = seedPost(db, { authorId: w.memberId, body: "CANARYDEEPHIDDENZQ", parentId: hiddenReply });
  const bannedId = await seedUser(db, { username: "hpbanned" + counter });
  const bannedRoot = seedPost(db, { authorId: bannedId, body: "banned root" });
  seedBan(db, bannedId);
  const underBanned = seedPost(db, { authorId: w.memberId, body: "CANARYUNDERBANNEDZQ", parentId: bannedRoot });
  const heldRoot = seedPost(db, { authorId: w.memberId, body: "held but public root" });
  hold(w, heldRoot, "case", 1);
  const underHeld = seedPost(db, { authorId: w.memberId, body: "under a held root", parentId: heldRoot });
  for (const [replyId, from] of [[underHidden, hiddenRoot], [deep, hiddenReply], [underBanned, bannedRoot], [underHeld, heldRoot]] as const) {
    const res = await post(w, w.admin, "/api/admin/move-reply", { replyId, rootId: target });
    assert.equal(res.status, 404, "reply " + replyId);
    assert.equal(parentOf(w, replyId), from);
  }
  const body = await (await call(w.env, `/api/posts/${target}`, { session: forgeSession(db, null) })).text();
  assert.doesNotMatch(body, /CANARY(UNDERHIDDEN|DEEPHIDDEN|UNDERBANNED)ZQ/);
});

test("move-reply refuses a target root that a guest can't see; a clean move still works", async () => {
  const w = await world(["move-posts"]);
  const db = w.env.__sqlite;
  const from = seedPost(db, { authorId: w.memberId, body: "from" });
  const reply = seedPost(db, { authorId: w.memberId, body: "reply", parentId: from });
  const bannedId = await seedUser(db, { username: "hpbannedtarget" + counter });
  const bannedTarget = seedPost(db, { authorId: bannedId, body: "banned target" });
  seedBan(db, bannedId);
  const heldTarget = seedPost(db, { authorId: w.memberId, body: "held target" });
  hold(w, heldTarget, "staff", w.admin2Id);
  for (const target of [bannedTarget, heldTarget]) {
    assert.equal((await post(w, w.admin, "/api/admin/move-reply", { replyId: reply, rootId: target })).status, 404);
    assert.equal(parentOf(w, reply), from);
  }
  const clean = seedPost(db, { authorId: w.memberId, body: "clean target" });
  assert.equal((await post(w, w.admin, "/api/admin/move-reply", { replyId: reply, rootId: clean })).status, 200);
  assert.equal(parentOf(w, reply), clean);
});

// ---- F3-NEW-01: deleting a reply re-parents its children ------------------------

const del = (w: World, session: ForgedSession, id: number) => call(w.env, `/api/posts/${id}`, { method: "DELETE", session });
const holdsOn = (w: World, id: number) =>
  w.env.__sqlite.prepare("SELECT id, holder_kind, holder_id FROM mod_holds WHERE target_id = ? AND released_at IS NULL").all(id) as
    { id: number; holder_kind: string; holder_id: number | null }[];

test("deleting your own hidden or held reply never lifts its sub-replies into view", async () => {
  const w = await world();
  const db = w.env.__sqlite;
  const root = seedPost(db, { authorId: w.memberId, body: "public root" });
  const hiddenReply = seedPost(db, { authorId: w.memberId, body: "hidden reply", parentId: root });
  hide(w, hiddenReply);
  hold(w, hiddenReply, "staff", w.adminId);
  const child = seedPost(db, { authorId: w.admin2Id, body: "CANARYDEEPHIDDENZQ", parentId: hiddenReply });
  const heldReply = seedPost(db, { authorId: w.memberId, body: "public but held", parentId: root });
  hold(w, heldReply, "case", 1);
  const child2 = seedPost(db, { authorId: w.admin2Id, body: "CANARYHELDCHILDZQ", parentId: heldReply });
  for (const [parent, kid] of [[hiddenReply, child], [heldReply, child2]] as const) {
    assert.equal((await del(w, w.member, parent)).status, 200);
    assert.equal(parentOf(w, kid), root);
    assert.equal(visibilityOf(w, kid), "hidden");
    assert.equal(holdsOn(w, kid).length, 1, "the moved child carries a hold saying why");
    assert.equal(await guestSees(w, kid), false);
  }
  const page = await (await call(w.env, `/api/posts/${root}`, { session: forgeSession(db, null) })).text();
  assert.doesNotMatch(page, /CANARY(DEEPHIDDEN|HELDCHILD)ZQ/);
  const [inherited] = holdsOn(w, child);
  assert.equal((await unhide(w, w.admin, { ids: [child] })).status, 409, "staff release it with the normal rules");
  assert.equal((await unhide(w, w.admin, { ids: [child], release: [inherited?.id], reason: "fine" })).status, 200);
  assert.equal(visibilityOf(w, child), "public");
});

test("deleting a public reply moves its sub-replies up unchanged", async () => {
  const w = await world();
  const db = w.env.__sqlite;
  const root = seedPost(db, { authorId: w.memberId, body: "root" });
  const reply = seedPost(db, { authorId: w.memberId, body: "reply", parentId: root });
  const child = seedPost(db, { authorId: w.admin2Id, body: "child", parentId: reply });
  assert.equal((await del(w, w.member, reply)).status, 200);
  assert.equal(parentOf(w, child), root);
  assert.equal(visibilityOf(w, child), "public");
  assert.equal(holdsOn(w, child).length, 0);
});
