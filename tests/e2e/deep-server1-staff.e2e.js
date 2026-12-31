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

// What the staff's own pages are told, in detail: who decided, until when, how
// often, what a no says, and what goes along when something is moved.
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { PASSWORD, closeBrowser } from "./browser.js";
import { DAY, asks, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { memberId } from "./admin-kit.js";
import { putPosts } from "./deep-read-kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";
import { kidAccount } from "./visitor-kit.js";

after(closeBrowser);

test("an appeal says when the ban ends, is decided once, and a yes opens the network again too", async () => {
  const [owner, admin, member] = [await openOwner(), await openAdmin(), await newMember("tappeal")];
  await withPeople("deep-server1-appeals", [owner, admin, member.person], async () => {
    const until = now() + 5 * DAY;
    await isTold(owner, 403, "demote them first", "POST", `/api/admin/users/${await memberId(admin, "admin_c")}/bans`, { reason: "no" });
    await asks(owner, "POST", `/api/admin/users/${member.id}/bans`, { reason: "spam", expiresAt: until }, 201);
    const [{ id: banId }] = await look("SELECT id FROM bans WHERE user_id = ? AND revoked_at IS NULL", member.id);
    // A network nobody here is on.
    await changeRows(["INSERT INTO banned_ips (ip_hash, ban_id, created_at) VALUES (?, ?, ?)", unique("nobodys_network"), banId, now()]);
    await isTold(admin, 400, "unban reason", "DELETE", `/api/admin/users/${member.id}/bans`, {});
    await member.person.goto("/about");
    const { appeal } = await asks(member.person, "POST", "/api/appeals", { username: member.username, password: PASSWORD, body: "sorry about that" }, 201);
    const row = (await asks(admin, "GET", "/api/admin/appeals")).appeals.find(({ id }) => id === appeal.id);
    assert.deepEqual([row.username, row.banReason, row.banExpiresAt], [member.username, "spam", until]);
    await asks(admin, "POST", `/api/admin/appeals/${appeal.id}/approve`, {});
    assert.deepEqual(await look("SELECT ip_hash FROM banned_ips WHERE ban_id = ?", banId), [], "the network is let in again");
    await isTold(admin, 409, "already decided", "POST", `/api/admin/appeals/${appeal.id}/deny`, {});
  });
});

test("AutoMod's list: the newest first, what is still hidden, and which ban still counts", async () => {
  const [admin, member] = [await openAdmin(), await newMember("tauto")];
  await withPeople("deep-server1-automod-log", [admin, member.person], async () => {
    const [hidden, shown] = await putPosts([{ by: member.id, body: unique("hid") }, { by: member.id, body: unique("shown") }]);
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden]);
    for (const post of [hidden, shown]) await changeRows(["INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) VALUES ('AutoMod', 'hide', 'post', ?, ?, 'spam', ?)", post, member.id, now()]);
    const mine = (await asks(admin, "GET", "/api/admin/automod")).actions.filter(({ target }) => target?.id === member.id);
    assert.deepEqual(mine.map(({ targetId, stillHidden, banActive }) => [targetId, stillHidden, banActive]), [[shown, false, false], [hidden, true, false]]);
  });
});

test("browser errors: how often, and how many different ones", async () => {
  const [admin, member] = [await openAdmin(), await newMember("tbroken")];
  await withPeople("deep-server1-client-errors", [admin, member.person], async () => {
    await member.person.goto("/about");
    const rowOf = async () => (await asks(admin, "GET", "/api/admin/client-errors")).rows.find(({ route, kind }) => route === "tags" && kind === "unhandled-rejection") ?? { count: 0, fingerprints: 0 };
    const before = await rowOf();
    const [often, once] = [unique("often"), unique("once")];
    for (const message of [often, often, often, once]) {
      assert.ok((await callAs(member.person, "POST", "/api/client-errors", { build: "", kind: "unhandled-rejection", message, route: "tags", stack: "" })).status < 300);
    }
    const counted = await rowOf();
    assert.deepEqual([counted.count - before.count, counted.fingerprints - before.fingerprints], [4, 2]);
  });
});

test("facts about yourself: too young is on hold until the owner checked, and a forgotten state is named", async () => {
  const [owner, member] = [await openOwner(), await newMember("tyoung")];
  const { person, id } = member;
  await withPeople("deep-server1-facts", [owner, person], async () => {
    await changeRows(["UPDATE member_facts SET country = '', region = '', age_bracket = '' WHERE user_id = ?", id], ["UPDATE signup_consents SET country = '' WHERE user_id = ?", id]);
    const state = await asks(person, "POST", "/api/me/facts", { country: "US", age: { birthYear: 1990, birthMonth: 5 } }, 400);
    assert.deepEqual([state.code, state.fields], ["state_required", ["region"]]);
    const young = new Date().getFullYear() - 9;
    assert.equal((await asks(person, "POST", "/api/me/facts", { country: "CA", age: { birthYear: young, birthMonth: 1 } })).held, true);
    await asks(person, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 1 } }, 403);
    const report = () => look("SELECT status, resolved_at IS NOT NULL AS ended FROM profile_reports WHERE profile_user_id = ?", id);
    assert.deepEqual(await report(), [{ status: "open", ended: 0 }]);
    await isTold(owner, 400, "pick the age group", "POST", `/api/admin/users/${id}/age-hold`, { ageGroup: "40+" });
    await asks(owner, "POST", `/api/admin/users/${id}/age-hold`, { ageGroup: "18+" });
    assert.deepEqual(await report(), [{ status: "resolved", ended: 1 }], "the note for staff is done");
    assert.equal((await asks(person, "GET", "/api/me/facts")).held, false);
  });
});

test("moving a post: never to the staff's own board, and the numbers per board are told apart", async () => {
  const [admin, member] = [await openAdmin(), await newMember("tmove")];
  await withPeople("deep-server1-moving", [admin, member.person], async () => {
    const [post, target] = await putPosts([{ by: member.id, body: unique("from"), board: "general" }, { by: member.id, body: unique("to"), board: "help" }]);
    await isTold(admin, 400, "admin-only boards", "POST", "/api/admin/move-board", { postId: post, board: "updates", reason: "tidy" });
    const counted = async () => (await asks(admin, "GET", "/api/admin/move-board")).boards.find(({ board }) => board === "help");
    await putPosts(Array.from({ length: 200 }, () => ({ by: member.id, body: "one of many", under: target, board: "help" })));
    const { newPosts, replies } = await counted();
    assert.ok(replies >= 200 && newPosts > 0 && replies !== newPosts, `${newPosts} posts, ${replies} replies`);
    // Gone, not hidden: the desk lists the newest 100 hidden posts, and the ones other tests look for would fall off.
    await changeRows(["DELETE FROM posts WHERE author_id = ? AND parent_id IS NOT NULL", member.id], ["DELETE FROM posts WHERE author_id = ?", member.id]);
  });
});

test("the member search holds twenty, a kid never becomes an admin, and an invite code says when it ends", async () => {
  const [owner, admin, member] = [await openOwner(), await openAdmin(), await newMember("tmany")];
  await withPeople("deep-server1-members", [owner, admin, member.person], async () => {
    const name = unique("tm").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16);
    await changeRows(...Array.from({ length: 21 }, (_, index) => ["INSERT INTO users (username, username_key, password_salt, password_hash, role, bio, created_at) VALUES (?, ?, '!', '!', 'member', '', ?)", `${name}_${index}`, `${name}_${index}`, now()]));
    const { members } = await asks(admin, "GET", `/api/admin/users/search?q=${name}`);
    assert.equal(members.length, 20);
    const kid = await kidAccount("tkid");
    await isTold(owner, 403, "a kid account can't be an admin", "POST", `/api/admin/users/${kid.id}/promote`, {});
    const made = await asks(admin, "POST", "/api/admin/invite-codes", { uses: 2, days: 3 }, 201);
    const mine = (await asks(admin, "GET", "/api/admin/invite-codes")).codes.find(({ expiresAt }) => Math.abs(new Date(expiresAt) - new Date(made.expiresAt)) < 1000);
    assert.equal(mine?.left, 2, "the list knows the same end");
    await asks(admin, "DELETE", `/api/admin/invite-codes/${mine.id}`);
  });
});
