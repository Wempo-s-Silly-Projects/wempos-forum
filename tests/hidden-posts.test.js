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

// Hidden posts stay hidden: the routes that could show, name or bring back a
// post somebody isn't allowed to read (PR 182).
import assert from "node:assert/strict";
import test from "node:test";
import { canViewPost } from "../api/core/visibility.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const MISSING = 987654;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 7, 7, 7, 7]);
const FOREVER = "public, max-age=31536000, immutable";
const PRIVATE = "private, no-store";

// Every kind of post Ann may not read, and what hangs under each.
const UNREADABLE = Object.freeze({ hidden: 20, byBanned: 21, underBanned: 22, byBlocked: 23, hiddenReply: 24, deepUnderHidden: 25, underHidden: 26 });

async function world() {
  const world = await forum();
  const { post } = world;
  post(10, BOB);
  post(11, ANN, { parent: 10 });
  post(12, BOB, { parent: 11 });
  post(20, BOB, { visibility: "hidden" });
  post(21, BANNED);
  post(22, BOB, { parent: 21 });
  post(23, BLOCKED);
  post(24, BOB, { parent: 10, visibility: "hidden" });
  post(25, BOB, { parent: 24 });
  post(26, BOB, { parent: 20 });
  const hold = (id, kind, holderId) => Number(world.run(
    "INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) " +
      "SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, ?, ?, ? FROM posts WHERE id = ? RETURNING id", kind, holderId, NOW, id)[0].id);
  const one = (column, id) => world.run(`SELECT ${column} AS value FROM posts WHERE id = ?`, id)[0]?.value;
  const liveHolds = (id) => world.run("SELECT id, holder_kind, holder_id FROM mod_holds WHERE target_id = ? AND released_at IS NULL", id);
  return { ...world, hold, one, liveHolds, unhide: (who, body) => who("admin/posts/unhide", "POST", body) };
}

// How many statements each call prepares. The clock stands still, so no short
// cache runs out in the middle.
function countingStatements(t, env) {
  const at = Date.now();
  t.mock.method(Date, "now", () => at);
  const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  let seen = 0;
  env.FORUM_DB.prepare = (sql) => {
    seen += 1;
    return prepare(sql);
  };
  return async (work) => {
    seen = 0;
    await work();
    return seen;
  };
}

// ---- who may read a post ------------------------------------------------------

test("canViewPost asks the database once, whatever the answer", async (t) => {
  const { env, run } = await world();
  const rowOf = (id) => run("SELECT id, author_id, visibility, parent_id FROM posts WHERE id = ?", id)[0] ?? null;
  const counted = countingStatements(t, env);
  const viewers = { guest: null, ann: { id: ANN, role: "member" }, admin: { id: ADMIN, role: "admin" } };
  for (const [name, viewer] of Object.entries(viewers)) {
    for (const id of [MISSING, 10, 11, 12, ...Object.values(UNREADABLE)]) {
      const row = rowOf(id);
      assert.equal(await counted(() => canViewPost(env, row, viewer)), 1, `${name} on ${id}`);
    }
  }
  const sees = (id, viewer) => canViewPost(env, rowOf(id), viewer);
  for (const id of [10, 11, 12]) for (const viewer of Object.values(viewers)) assert.equal(await sees(id, viewer), true);
  for (const id of Object.values(UNREADABLE)) {
    assert.equal(await sees(id, viewers.ann), false, `Ann on ${id}`);
    assert.equal(await sees(id, viewers.guest), id === UNREADABLE.byBlocked, `a guest on ${id}`);
    assert.equal(await sees(id, viewers.admin), true, `staff on ${id}`);
  }
  assert.equal(await sees(MISSING, viewers.admin), false);
  assert.equal(await canViewPost(env, { visibility: "public", author_id: BOB, parent_id: MISSING }, viewers.admin), false, "its parent is gone");
});

const ASKED = Object.freeze({
  "reading it": (id) => [`posts/${id}`],
  "its replies": (id) => [`posts/${id}/replies`],
  "its tags": (id) => [`posts/${id}/tags`],
  "saving it": (id) => [`posts/${id}/bookmark`, "PUT"],
  "reporting it": (id) => [`posts/${id}/reports`, "POST", { reason: "spam" }],
  "answering it": (id) => [`posts/${id}/replies`, "POST", { body: "a reply to nobody" }],
  "editing it": (id) => [`posts/${id}`, "PATCH", { body: "not my words" }],
  "deleting it": (id) => [`posts/${id}`, "DELETE"],
});

for (const [what, request] of Object.entries(ASKED)) {
  test(`${what}: a post you can't read answers like one that isn't there`, async () => {
    const { ann } = await world();
    const missing = await ann(...request(MISSING));
    assert.equal(missing.status, 404);
    for (const [name, id] of Object.entries(UNREADABLE)) {
      const answer = await ann(...request(id));
      assert.deepEqual([answer.status, answer.body], [404, missing.body], name);
    }
  });
}

test("reading or answering a post you can't see costs the same as one that isn't there", async (t) => {
  const { env, ann } = await world();
  const counted = countingStatements(t, env);
  for (const what of ["reading it", "its replies", "its tags", "saving it", "reporting it", "answering it"]) {
    await ann(...ASKED[what](MISSING));
    const costs = {};
    for (const [name, id] of Object.entries({ missing: MISSING, ...UNREADABLE })) costs[name] = await counted(() => ann(...ASKED[what](id)));
    assert.equal(new Set(Object.values(costs)).size, 1, `${what}: ${JSON.stringify(costs)}`);
  }
});

test("a post you can read still says why you can't change it, and staff hear why a hidden one takes no replies", async () => {
  const { ann, admin, one } = await world();
  assert.equal((await ann("posts/10", "PATCH", { body: "not my words" })).status, 403);
  assert.equal((await ann("posts/10", "DELETE")).status, 403);
  assert.equal(one("body", 10), "post 10");
  assert.equal((await admin("posts/20/replies", "POST", { body: "staff try" })).status, 400);
  assert.equal((await ann("posts/10/replies", "POST", { body: "a real reply" })).status, 201);
});

// ---- pictures -----------------------------------------------------------------

async function withPictures() {
  const all = await world();
  const idOf = (postId) => `aaaaaaaa-0000-4000-8000-${String(postId).padStart(12, "0")}`;
  for (const postId of [10, ...Object.values(UNREADABLE)]) {
    all.run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved', ?)",
      idOf(postId), postId, BOB, NOW, String(postId).padStart(64, "0"));
    all.run("INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, 'approved', 0, ?)", idOf(postId), PNG);
  }
  return { ...all, picture: (postId) => `attachments/${idOf(postId)}?v=v1` };
}
const cacheOf = ({ headers }) => headers.get("Cache-Control");

test("a picture on a post guests can't read isn't there for members either, and staff get it without a copy kept", async () => {
  const { guest, ann, bob, admin, owner, picture } = await withPictures();
  const missing = await guest(`attachments/bbbbbbbb-0000-4000-8000-000000000000`);
  assert.equal(missing.status, 404);
  for (const [name, postId] of Object.entries(UNREADABLE).filter(([name]) => name !== "byBlocked")) {
    for (const who of [guest, ann, bob]) {
      const answer = await who(picture(postId));
      assert.deepEqual([answer.status, answer.body, cacheOf(answer)], [404, missing.body, cacheOf(missing)], name);
    }
    for (const who of [admin, owner]) {
      const answer = await who(picture(postId));
      assert.deepEqual([answer.status, cacheOf(answer)], [200, PRIVATE], name);
      assert.deepEqual(answer.body, PNG);
    }
  }
});

test("a picture on a post guests can read is the same public file for everybody", async () => {
  const { guest, ann, admin, picture } = await withPictures();
  for (const who of [guest, ann, admin]) {
    const answer = await who(picture(10));
    assert.deepEqual([answer.status, cacheOf(answer)], [200, FOREVER]);
    assert.deepEqual(answer.body, PNG);
  }
});

test("a picture stops working when its post is hidden, even with its bytes in the edge cache", async (t) => {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async ({ url }) => store.get(url)?.clone(),
      put: async ({ url }, response) => { store.set(url, response); },
    },
  };
  t.after(() => { delete globalThis.caches; });
  const { guest, admin, run, picture } = await withPictures();
  assert.equal((await guest(picture(10))).status, 200);
  assert.ok(store.size > 0, "the bytes are in the cache");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 10");
  assert.equal((await guest(picture(10))).status, 404);
  const forStaff = await admin(picture(10));
  assert.deepEqual([forStaff.status, cacheOf(forStaff)], [200, PRIVATE]);
  run("UPDATE posts SET visibility = 'public' WHERE id = 10");
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", BOB, OWNER, NOW);
  assert.equal((await guest(picture(10))).status, 404, "its author was banned");
});

test("a new profile picture is approved only as the one that was looked at", async () => {
  const { run, admin } = await world();
  const wait = (version) => run("UPDATE users SET pending_avatar_mime = 'image/png', pending_avatar_data = ?, pending_avatar_updated_at = ?, " +
    "pending_avatar_version = ?, avatar_status = 'pending' WHERE id = ?", PNG, NOW, version, ANN);
  const now = () => Object.values(run("SELECT avatar_status, avatar_version FROM users WHERE id = ?", ANN)[0]);
  const approve = async (body) => (await admin(`admin/avatars/${ANN}/approve`, "POST", body)).status;
  wait("v-seen");
  assert.equal(await approve({}), 409);
  wait("v-swapped");
  assert.equal(await approve({ pendingVersion: "v-seen" }), 409);
  assert.deepEqual(now(), ["pending", null]);
  assert.equal(await approve({ pendingVersion: "v-swapped" }), 200);
  assert.deepEqual(now(), ["approved", "v-swapped"]);
  wait("v-next");
  assert.equal((await admin(`admin/avatars/${ANN}/reject`, "POST", {})).status, 200);
  assert.deepEqual(now(), ["approved", "v-swapped"]);
});

// ---- what brings a post back -----------------------------------------------------

test("a waiting post that somebody holds can't be approved, whether it waits or was refused", async () => {
  const { admin, run, hold, one, switchOn } = await world();
  switchOn("approve-post-count");
  const statusOf = () => run("SELECT status FROM post_approvals WHERE post_id = 20")[0].status;
  const approve = async () => {
    const { pending, rejected } = (await admin("admin/post-approvals")).body;
    return admin("admin/post-approvals/20/approve", "POST", { version: [...pending, ...rejected].find(({ id }) => id === 20)?.version });
  };
  for (const status of ["pending", "rejected"]) {
    run("INSERT OR REPLACE INTO post_approvals (post_id, status, created_at) VALUES (20, ?, ?)", status, NOW);
    const holdId = hold(20, "case", 1);
    const refused = await approve();
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body.stillHeld.map(({ postId, holds }) => [postId, holds.map(({ id }) => id)]), [[20, [holdId]]]);
    assert.deepEqual([statusOf(), one("visibility", 20)], [status, "hidden"]);
    run("UPDATE mod_holds SET released_at = ? WHERE id = ?", NOW, holdId);
    assert.equal((await approve()).status, 200);
    assert.equal(one("visibility", 20), "public");
    run("UPDATE posts SET visibility = 'hidden' WHERE id = 20");
  }
});

test("restoring doesn't skip the approval queue", async () => {
  const { admin, run, unhide, one } = await world();
  run("INSERT INTO post_approvals (post_id, status, created_at) VALUES (20, 'pending', ?)", NOW);
  assert.equal((await unhide(admin, { ids: [20] })).status, 409);
  assert.equal(one("visibility", 20), "hidden");
});

test("nobody restores a post removed under a removal request, the owner included", async () => {
  const { guest, admin, owner, unhide, one, liveHolds } = await world();
  const asked = await guest("take-it-down", "POST", { locations: "post 10", actingFor: "self", goodFaith: true, details: "", signature: "Made Up", contact: "made-up" });
  assert.equal(asked.status, 201);
  assert.equal((await owner(`admin/take-it-down/${asked.body.id}/remove`, "POST", { postIds: [10] })).status, 200);
  const [held] = liveHolds(10);
  assert.equal(Number(held.holder_id), -asked.body.id, "its hold names the request");
  for (const who of [admin, owner]) {
    assert.equal((await unhide(who, { ids: [10] })).status, 409);
    assert.equal((await unhide(who, { ids: [10], release: [held.id], reason: "x" })).status, 409);
  }
  assert.equal(one("visibility", 10), "hidden");
  assert.equal(liveHolds(10).length, 1);
});

test("the owner's hold is the owner's to let go; another admin's needs a reason", async () => {
  const { admin, owner, run, hold, unhide, one } = await world();
  const ownerHold = hold(20, "staff", OWNER);
  const refused = await unhide(admin, { ids: [20], release: [ownerHold], reason: "x" });
  assert.equal(refused.status, 409);
  // The desk offers no form for it, and says who can.
  assert.match(refused.body.error, /only the owner can/);
  assert.deepEqual(refused.body.stillHeld[0].holds.map(({ id, mayRelease }) => [id, mayRelease]), [[ownerHold, false]]);
  assert.equal((await unhide(owner, { ids: [20] })).status, 200);
  assert.equal(one("visibility", 20), "public");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 20");
  const adminHold = hold(20, "staff", ADMIN);
  const asked = await unhide(owner, { ids: [20] });
  assert.equal(asked.status, 409);
  assert.match(asked.body.error, /give a reason/);
  assert.deepEqual(asked.body.stillHeld[0].holds.map(({ id, mayRelease }) => [id, mayRelease]), [[adminHold, true]]);
  assert.equal((await unhide(owner, { ids: [20], release: [adminHold], reason: "agreed" })).status, 200);
});

test("a reply is moved only out of and into posts that are open and that nobody holds", async () => {
  const { admin, post, switchOn, hold, one } = await world();
  switchOn("move-posts");
  post(30, BOB);
  post(31, BOB);
  post(32, ANN, { parent: 31 });
  hold(31, "case", 1);
  const move = async (replyId, rootId) => (await admin("admin/move-reply", "POST", { replyId, rootId })).status;
  for (const replyId of [UNREADABLE.underHidden, UNREADABLE.deepUnderHidden, UNREADABLE.underBanned, 32]) {
    const before = one("parent_id", replyId);
    assert.equal(await move(replyId, 30), 404, `reply ${replyId}`);
    assert.equal(one("parent_id", replyId), before);
  }
  for (const rootId of [UNREADABLE.byBanned, 31]) assert.equal(await move(11, rootId), 404, `into ${rootId}`);
  assert.equal(await move(11, 30), 200);
  assert.equal(one("parent_id", 11), 30);
});

test("deleting a hidden or held reply doesn't bring the ones under it into the open", async () => {
  const { bob, guest, admin, post, hold, unhide, one, liveHolds } = await world();
  post(30, BOB, { parent: 10 });
  post(31, ANN, { parent: 30, body: "CANARY" });
  hold(30, "case", 1);
  post(32, BOB, { parent: 10 });
  post(33, ANN, { parent: 32 });
  for (const [reply, under] of [[24, 25], [30, 31]]) {
    assert.equal((await bob(`posts/${reply}`, "DELETE")).status, 200);
    assert.deepEqual([one("parent_id", under), one("visibility", under), liveHolds(under).length], [10, "hidden", 1]);
    assert.equal((await guest(`posts/${under}`)).status, 404);
  }
  assert.doesNotMatch(JSON.stringify((await guest("posts/10")).body), /CANARY/);
  assert.equal((await unhide(admin, { ids: [31] })).status, 409);
  assert.equal((await unhide(admin, { ids: [31], release: [liveHolds(31)[0].id], reason: "fine" })).status, 200);
  assert.equal(one("visibility", 31), "public");
  // From an open one they move up as they are.
  assert.equal((await bob("posts/32", "DELETE")).status, 200);
  assert.deepEqual([one("parent_id", 33), one("visibility", 33), liveHolds(33).length], [10, "public", 0]);
});

// ---- where a post sits in the feed ---------------------------------------------------

const HIDDEN_BY = Object.freeze({
  "an admin hiding several": async ({ admin, switchOn }) => { switchOn("bulk-actions"); return admin("admin/bulk-hide", "POST", { ids: [41] }); },
  "an admin hiding somebody's newest": ({ admin }) => admin(`admin/users/${ANN}/hide-recent`, "POST", { count: 1 }),
  "a report": async ({ admin, run }) => {
    const [{ id }] = run("INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (41, ?, 'spam', 'open', ?) RETURNING id", BOB, NOW);
    return admin(`admin/reports/${id}/resolve`, "POST", { action: "hide_post" });
  },
  "a case": ({ admin }) => admin("admin/cases", "POST", { userId: ANN, outcome: "removal", infractions: [{ reason: "spam", severity: "light", contentKind: "reply", contentId: 41 }] }),
  "a removal request": async ({ guest, owner }) => {
    const { body } = await guest("take-it-down", "POST", { locations: "x", actingFor: "self", goodFaith: true, details: "", signature: "Made Up", contact: "made-up" });
    return owner(`admin/take-it-down/${body.id}/remove`, "POST", { postIds: [41] });
  },
});

for (const [how, hide] of Object.entries(HIDDEN_BY)) {
  test(`when the newest reply is hidden by ${how}, the post goes back to where the one before it left it`, async () => {
    const all = await world();
    all.post(40, BOB, { at: NOW - 500 });
    all.post(42, BOB, { parent: 40, at: NOW - 300 });
    all.post(41, ANN, { parent: 40, at: NOW - 100 });
    all.run("UPDATE posts SET last_activity_at = ? WHERE id = 40", NOW - 100);
    const { status } = await hide(all);
    assert.ok(status === 200 || status === 201, String(status));
    assert.equal(all.one("visibility", 41), "hidden");
    assert.equal(all.one("last_activity_at", 40), NOW - 300);
  });
}
