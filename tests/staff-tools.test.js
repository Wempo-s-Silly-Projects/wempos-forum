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

// The desk's other tools, over HTTP: hidden posts, pins, members, notes, the
// message logs, silences and blocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, OWNER, forum, justBefore } from "./helpers/forum.js";

async function setup() {
  const f = await forum();
  for (const id of [10, 11, 12]) f.post(id, BOB);
  f.post(13, ANN);
  f.post(14, OWNER);
  const one = (sql, ...binds) => Object.values(f.run(sql, ...binds)[0] ?? {})[0];
  return { ...f, one, hidden: () => f.run("SELECT id FROM posts WHERE visibility = 'hidden' ORDER BY id").map(({ id }) => id) };
}

test("hiding a member's newest posts, and restoring your own hides", async () => {
  const { admin, hidden } = await setup();
  const hide = (id, count) => admin(`admin/users/${id}/hide-recent`, "POST", { count });
  assert.equal((await hide(OWNER, 1)).status, 403);
  assert.equal((await hide(BOB, 51)).status, 400);
  assert.deepEqual((await hide(BOB, 2)).body, { ok: true, hidden: 2, postIds: [12, 11] });
  const peek = (await admin(`admin/users/${BOB}/recent-posts`)).body;
  assert.deepEqual([peek.publicCount, peek.activeBan, peek.posts.map((post) => post.hidden)], [1, false, [true, true, false]]);
  assert.deepEqual((await admin("admin/hidden")).body.hidden.map(({ id }) => id), [12, 11]);
  assert.deepEqual((await admin("admin/posts/unhide", "POST", { ids: [11, 12] })).body, { ok: true, restored: 2, stillHeld: [] });
  assert.deepEqual(hidden(), []);
  assert.equal((await admin("admin/posts/unhide", "POST", { ids: [11] })).status, 409);
});

test("hiding several posts skips the owner's and admins', and is logged", async () => {
  const { admin, switchOn, hidden, one } = await setup();
  switchOn("bulk-actions");
  assert.equal((await admin("admin/bulk-hide", "POST", { ids: ["10"] })).status, 400);
  assert.deepEqual((await admin("admin/bulk-hide", "POST", { ids: [10, 13, 14, 99], reason: "raid" })).body, { ok: true, hidden: 2, postIds: [10, 13], skipped: 2 });
  assert.deepEqual(hidden(), [10, 13]);
  assert.equal(one("SELECT reason FROM mod_staff_events WHERE action = 'bulk_hide'"), "raid");
  assert.equal((await admin("admin/bulk-hide", "POST", { ids: [10, 14] })).status, 409);
});

test("a post that someone else just hid is left to them", async () => {
  const { env, admin, owner, ann, run, one, switchOn } = await setup();
  switchOn("bulk-actions");
  run("UPDATE users SET created_at = 1");
  await ann("posts/12/reports", "POST", { reason: "hm" });
  justBefore(env, "INTO mod_holds", async () => {
    run("UPDATE posts SET visibility = 'hidden' WHERE id = 12");
  });
  assert.deepEqual((await admin(`admin/users/${BOB}/hide-recent`, "POST", { count: 2 })).body, { ok: true, hidden: 1, postIds: [11] });
  assert.deepEqual(run("SELECT target_id FROM mod_holds").map((row) => row.target_id), [11]);
  assert.equal(one("SELECT status FROM reports"), "open");
  justBefore(env, "INTO mod_holds", () => owner("admin/bulk-hide", "POST", { ids: [10] }));
  assert.equal((await admin("admin/bulk-hide", "POST", { ids: [10] })).status, 409);
  assert.deepEqual(run("SELECT holder_id FROM mod_holds WHERE target_id = 10").map((row) => row.holder_id), [OWNER]);
  assert.equal(one("SELECT COUNT(*) FROM mod_staff_events WHERE action = 'bulk_hide'"), 1);
});

test("someone else's hold needs a tick and a reason, and the owner's needs the owner", async () => {
  const { admin, owner, run, hidden } = await setup();
  await owner(`admin/users/${BOB}/hide-recent`, "POST", { count: 1 });
  const unhide = (asker, body) => asker("admin/posts/unhide", "POST", { ids: [12], ...body });
  const held = await unhide(admin);
  assert.deepEqual([held.status, held.body.stillHeld[0].holds[0].holderName], [409, "Olu"]);
  assert.equal((await unhide(admin, { release: [1] })).status, 400, "why?");
  assert.equal((await unhide(admin, { release: [1], reason: "ok" })).status, 409);
  // A post that waits for approval stays hidden, held or not.
  run("INSERT INTO post_approvals (post_id, status, created_at) VALUES (12, 'pending', 1)");
  assert.equal((await unhide(owner)).status, 409);
  assert.deepEqual(hidden(), [12]);
  run("UPDATE post_approvals SET status = 'approved'");
  assert.equal((await unhide(owner)).status, 200);
});

test("the hold of a removal request is let go by nobody", async () => {
  const { owner, run, hidden } = await setup();
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 10");
  run("INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', 10, 'staff', -7, 1)");
  assert.equal((await owner("admin/posts/unhide", "POST", { ids: [10], release: [1], reason: "please" })).status, 409);
  assert.deepEqual(hidden(), [10]);
});

test("pinning a post", async () => {
  const { admin, ann, post } = await setup();
  post(20, ANN, { parent: 10 });
  assert.equal((await ann("admin/threads/10/pin", "POST")).status, 403);
  assert.deepEqual((await admin("admin/threads/10/pin", "POST")).body, { ok: true, pinned: true });
  assert.equal((await admin("admin/threads/10/pin", "POST")).status, 409);
  assert.equal((await admin("admin/threads/20/pin", "POST")).status, 400);
  assert.equal((await admin("admin/threads/99/pin", "POST")).status, 404);
  assert.equal((await admin("admin/threads/10/unpin", "POST")).status, 200);
  assert.equal((await admin("admin/threads/10/unpin", "POST")).status, 409);
});

test("finding members, and making them admins", async () => {
  const { admin, owner } = await setup();
  const { members } = (await admin("admin/users/search?q=B")).body;
  assert.deepEqual(members.map(({ username, banned }) => [username, banned]), [["Bob", false], ["Ban", true], ["Blo", false]]);
  assert.deepEqual((await admin("admin/users/search?q=%25")).body, { members: [] });
  assert.equal((await admin(`admin/users/${ANN}/promote`, "POST", {})).status, 403);
  assert.deepEqual((await owner(`admin/users/${ANN}/promote`, "POST", {})).body, { ok: true, role: "admin" });
  assert.equal((await owner(`admin/users/${ANN}/promote`, "POST", {})).status, 409);
  assert.equal((await owner(`admin/users/${OWNER}/demote`, "POST", {})).status, 403);
  assert.deepEqual((await owner(`admin/users/${ANN}/demote`, "POST", {})).body, { ok: true, role: "member" });
});

test("erasing a member takes their posts and the copies of deleted ones", async () => {
  const { admin, owner, one, run } = await setup();
  run("INSERT INTO appeals (user_id, kind, body, created_at) VALUES (?, 'ban', 'please', 1)", BOB);
  const erase = (asker, id, confirm) => asker(`admin/users/${id}/erase`, "POST", { confirm });
  assert.equal((await erase(admin, BOB, "Bob")).status, 403);
  assert.equal((await erase(owner, BOB, "bob")).status, 400);
  assert.equal((await erase(owner, OWNER, "Olu")).status, 403);
  assert.deepEqual((await erase(owner, BOB, "Bob")).body, { erased: true });
  for (const sql of ["users WHERE id = 4", "posts WHERE author_id = 4", "post_archive WHERE author_id = 4", "appeals"]) assert.equal(one(`SELECT COUNT(*) FROM ${sql}`), 0, sql);
  assert.equal((await erase(owner, BOB, "Bob")).status, 404);
});

test("notes about a member, which that member can't read as an admin", async () => {
  const { admin, owner, ann } = await setup();
  assert.equal((await ann(`admin/members/${BOB}/notes`)).status, 403);
  const { note } = (await admin(`admin/members/${BOB}/notes`, "POST", { body: " keep an eye out " })).body;
  assert.deepEqual([note.body, note.author], ["keep an eye out", { id: ADMIN, username: "Mia" }]);
  assert.deepEqual((await owner(`admin/members/${BOB}/notes`)).body.notes, [note]);
  assert.equal((await admin(`admin/members/${ADMIN}/notes`)).status, 403);
  const aboutMia = (await owner(`admin/members/${ADMIN}/notes`, "POST", { body: "hm" })).body.note;
  assert.equal((await admin(`admin/members/${ADMIN}/notes/${aboutMia.id}`, "DELETE")).status, 403);
  assert.equal((await admin("admin/members/99/notes", "POST", { body: "x" })).status, 404);
  assert.equal((await admin(`admin/members/${ANN}/notes/${note.id}`, "DELETE")).status, 404, "it's about Bob");
  assert.equal((await owner(`admin/members/${BOB}/notes/${note.id}`, "DELETE")).status, 200);
});

test("the lobby log goes back a page at a time", async () => {
  const { admin, ann, run, env } = await setup();
  env.LEGACY_FORUM_CHAT = "on";
  for (let id = 1; id <= 101; id++) run("INSERT INTO chat_messages (user_id, created_at, body) VALUES (?, 1, ?)", id === 101 ? BANNED : ANN, `m${id}`);
  const page = (await admin("admin/chat")).body;
  assert.deepEqual([page.messages.length, page.messages[0].authorBanned, page.nextBefore], [100, true, 2]);
  assert.deepEqual((await admin("admin/chat?before=2")).body.messages.map(({ body }) => body), ["m1"]);
  assert.equal((await admin("admin/chat?before=x")).status, 400);
  assert.equal((await ann("chat/1", "DELETE")).status, 403);
  assert.equal((await admin("chat/1", "DELETE")).status, 200);
  assert.equal((await admin("chat/1", "DELETE")).status, 200, "a second press is harmless");
});

test("staff see and delete private messages of reported conversations only", async () => {
  const { admin, ann, bob, run, env } = await setup();
  env.LEGACY_FORUM_CHAT = "on";
  run("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, 1), (?, ?, 1)", ANN, BOB, BOB, BLOCKED);
  run("INSERT INTO dm_messages (thread_id, user_id, created_at, body) VALUES (1, ?, 1, 'one'), (2, ?, 1, 'two'), (2, ?, 1, 'three')", ANN, BOB, BOB);
  run("INSERT INTO dm_reports (thread_id, reporter_id, reason, created_at) VALUES (1, ?, 'r', 1)", BOB);
  const { messages } = (await admin("admin/dms")).body;
  assert.deepEqual(messages.map(({ body, between }) => [body, between]), [["one", ["Ann", "Bob"]]]);
  assert.equal((await admin("dm-messages/2", "DELETE")).status, 404);
  assert.equal((await ann("dm-messages/2", "DELETE")).status, 404);
  assert.equal((await bob("dm-messages/2", "DELETE")).status, 200);
  run("UPDATE users SET totp_enabled = 0 WHERE id = ?", ADMIN);
  assert.equal((await admin("dm-messages/1", "DELETE")).body.code, "staff_2fa_required");
  run("UPDATE users SET totp_enabled = 1 WHERE id = ?", ADMIN);
  assert.equal((await admin("dm-messages/1", "DELETE")).status, 200);
});

test("silencing stops a member from posting until it's lifted", async () => {
  const { admin, bob, switchOn, one } = await setup();
  switchOn("user-silence");
  switchOn("bulk-actions");
  const silence = (username, more = {}) => admin("admin/silence", "POST", { username, hours: 24, reason: "cool down", ...more });
  assert.equal((await silence("olu")).status, 403);
  assert.equal((await silence("nobody")).status, 404);
  assert.equal((await silence("bob", { hours: "24" })).status, 400);
  assert.equal((await silence("bob", { reason: " " })).status, 400);
  assert.equal((await silence("Bob")).status, 201);
  assert.equal((await silence("bob")).status, 409);
  assert.equal((await bob("posts", "POST", { body: "hello?" })).status, 403);
  for (const [path, method] of [["silence", "PUT"], [`silence/${BOB}`, "GET"], ["bulk-hide", "GET"]]) {
    const { status, body } = await admin(`admin/${path}`, method);
    assert.deepEqual([status, body.error], [405, "that doesn't work here."], path);
  }
  const [row] = (await admin("admin/silence")).body.silences;
  assert.deepEqual([row.username, row.by, row.reason], ["Bob", "Mia", "cool down"]);
  assert.equal((await admin(`admin/silence/${BOB}`, "DELETE")).status, 200);
  assert.equal((await admin(`admin/silence/${BOB}`, "DELETE")).status, 404);
  assert.equal(one("SELECT COUNT(*) FROM mod_staff_events"), 2);
});

test("a block ends following both ways, and only its maker can undo it", async () => {
  const { ann, bob, blocked, run, one } = await setup();
  run("INSERT INTO user_follows (follower_id, followee_id, created_at) VALUES (?, ?, 1), (?, ?, 1)", ANN, BOB, BOB, ANN);
  assert.equal((await ann(`users/${ANN}/block`, "POST")).body.code, "block_self");
  assert.equal((await ann("users/99/block", "POST")).status, 404);
  assert.deepEqual((await ann(`users/${BOB}/block`, "POST")).body, { blocked: true });
  assert.equal(one("SELECT COUNT(*) FROM user_follows"), 0);
  assert.deepEqual((await bob(`users/${ANN}/block`, "DELETE")).body, { blocked: true }, "it's Ann's block");
  assert.deepEqual((await blocked("me/blocks")).body.blocks.map(({ username, ownDirection }) => [username, ownDirection]), [["Ann", false]]);
  assert.equal((await ann("me/blocks")).body.blocks.length, 2);
  assert.deepEqual((await ann(`users/${BOB}/block`, "DELETE")).body, { blocked: false });
});

// ---- the quick check and age locks -----------------------------------------------------

const AGE = (birthYear) => ({ birthYear, birthMonth: 1 });
const THIS_YEAR = new Date().getUTCFullYear();

test("the quick check fills blanks only, and a missing answer keeps you from posting", async () => {
  const { ann, guest, run } = await setup();
  run("DELETE FROM member_facts WHERE user_id = ?", ANN);
  assert.equal((await guest("me/facts")).status, 401);
  const { body, headers } = await ann("me/facts");
  assert.deepEqual([body.missing, body.held, body.usStates.length], [["country", "age"], false, 51]);
  assert.match(headers["cache-control"] ?? headers.get?.("cache-control"), /no-store/);
  assert.equal((await ann("posts", "POST", { body: "hi" })).body.code, "facts_required");
  const answer = (more) => ann("me/facts", "POST", { country: "US", region: "CA", age: AGE(1990), ...more });
  const refused = async (body) => {
    const { status, body: said } = await ann("me/facts", "POST", body);
    return [status, said.code, said.fields];
  };
  assert.deepEqual(await refused({}), [400, "country_required", ["country"]]);
  assert.deepEqual(await refused({ country: "US" }), [400, "state_required", ["region"]]);
  assert.deepEqual(await refused({ country: "CA", age: 30 }), [400, "age_required", ["age.birthYear", "age.birthMonth"]]);
  assert.equal((await answer({ country: "" })).status, 400);
  assert.equal((await answer({ region: "XX" })).status, 400);
  assert.deepEqual((await answer()).body, { missing: [], held: false });
  assert.equal((await answer({ country: "CA", age: AGE(THIS_YEAR - 5) })).status, 200);
  assert.deepEqual({ ...run("SELECT country, region, age_bracket FROM member_facts WHERE user_id = ?", ANN)[0] }, { country: "US", region: "CA", age_bracket: "18+" });
});

test("an answer below the minimum age locks posting until the owner has checked", async () => {
  const { ann, admin, owner, run, one } = await setup();
  run("DELETE FROM member_facts WHERE user_id = ?", ANN);
  const answer = (year) => ann("me/facts", "POST", { country: "CA", age: AGE(year) });
  assert.deepEqual((await answer(THIS_YEAR - 5)).body, { missing: [], held: true });
  assert.equal((await answer(1990)).status, 403, "answering again doesn't open it");
  assert.equal((await ann("posts", "POST", { body: "hi" })).status, 403);
  assert.equal(one("SELECT COUNT(*) FROM profile_reports WHERE status = 'open'"), 1);

  const check = (asker, ageGroup, id = ANN) => asker(`admin/users/${id}/age-hold`, "POST", { ageGroup });
  assert.equal((await check(admin, "18+")).status, 403);
  assert.equal((await check(owner, "under")).status, 400);
  assert.equal((await check(owner, "18+", BOB)).status, 404);
  assert.deepEqual((await check(owner, "13-15")).body, { cleared: true });
  assert.equal((await check(owner, "13-15")).status, 404);
  assert.equal(one("SELECT COUNT(*) FROM profile_reports WHERE status = 'open'"), 0);
  assert.equal((await ann("posts", "POST", { body: "hi" })).status, 201);
});

test("of two answers at once, the first one counts", async () => {
  const { env, ann, run, one } = await setup();
  run("DELETE FROM member_facts WHERE user_id = ?", ANN);
  const answer = (year) => ann("me/facts", "POST", { country: "CA", age: AGE(year) });
  justBefore(env, "INTO member_facts", () => answer(THIS_YEAR - 5));
  assert.deepEqual((await answer(1990)).body, { missing: [], held: true });
  assert.equal(one("SELECT COUNT(*) FROM profile_reports"), 1);
});
