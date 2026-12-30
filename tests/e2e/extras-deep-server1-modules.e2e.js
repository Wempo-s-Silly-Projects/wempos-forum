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

// Parts that are switched on on the desk: keys for programs and the about
// page's numbers, and moving a reply.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { DAY, asks, newMember, putPosts, saysNo } from "./deep-read-kit.js";
import { look, openAdmin, withPeople } from "./deep-staff-kit.js";
import { freshForVisitors, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("keys for programs: newest first, with a name that fits", async () => {
  const { person: me } = await newMember("skeys");
  await me.run("deep-server1-keys", async () => {
    const make = (name, status = 201) => asks(me, "POST", "/api/api-keys", { name, scopes: ["whoami"] }, status);
    const [first, second] = [await make("the first"), await make("x".repeat(40))];
    const { keys } = await asks(me, "GET", "/api/api-keys");
    assert.deepEqual(keys.map(({ id }) => id), [second.id, first.id]);
    await saysNo(me, "POST", "/api/api-keys", { name: "x".repeat(41), scopes: ["whoami"] }, 400, /up to 40 characters/);
    await me.expectClean("the keys");
  });
});

test("the about page counts this week's posts apart, and the rest of what everybody may read", async () => {
  const { person: me, id: mine } = await newMember("sabout");
  await me.run("deep-server1-about", async () => {
    const word = unique("about");
    await putPosts([{ by: mine, body: `${word} new` }, { by: mine, body: `${word} old`, age: 20 * DAY }]);
    await freshForVisitors(me);
    const { stats, staff } = await asks(me, "GET", "/api/about");
    assert.ok(stats.topicsWeek > 1 && stats.topicsWeek < stats.topics, JSON.stringify(stats));
    assert.ok(stats.replies >= stats.repliesWeek && stats.members >= 4, JSON.stringify(stats));
    assert.deepEqual(staff.filter(({ username }) => ["wempo_owner", "admin_c"].includes(username)).map(({ role }) => role), ["owner", "admin"]);
    await me.expectClean("the about page");
  });
});

test("a moved reply takes its answers along to the other board", async () => {
  const [admin, member] = [await openAdmin(), await newMember("tmovereply")];
  await withPeople("deep-server1-move-reply", [admin, member.person], async () => {
    const [post, target] = await putPosts([{ by: member.id, body: unique("from"), board: "general" }, { by: member.id, body: unique("to"), board: "help" }]);
    const [reply] = await putPosts([{ by: member.id, body: "goes along", under: post, board: "general" }]);
    const [answer] = await putPosts([{ by: member.id, body: "and this", under: reply, board: "general" }]);
    await asks(admin, "POST", "/api/admin/move-reply", { replyId: reply, rootId: target, reason: "tidy" });
    const places = await look("SELECT id, board, parent_id FROM posts WHERE id IN (?, ?) ORDER BY id", reply, answer);
    assert.deepEqual(places, [{ id: reply, board: "help", parent_id: target }, { id: answer, board: "help", parent_id: reply }]);
  });
});

test("reports: three don't hide an admin's post, and who decided about the law is written down", async () => {
  const [admin, ...members] = [await openAdmin(), await newMember("tlaw"), await newMember("tlaw2"), await newMember("tlaw3")];
  await withPeople("deep-server1-reports", [admin, ...members.map(({ person }) => person)], async () => {
    await changeRows(...members.map(({ id }) => ["UPDATE users SET created_at = created_at - 200000 WHERE id = ?", id]));
    const [{ id: adminId }] = await look("SELECT id FROM users WHERE username = 'admin_c'");
    const [byAdmin, byMember] = await putPosts([{ by: Number(adminId), body: unique("admin says") }, { by: members[1].id, body: unique("member says") }]);
    for (const { person } of members) await asks(person, "POST", `/api/posts/${byAdmin}/reports`, { reason: "no good" }, 201);
    const seen = async (id) => (await look("SELECT visibility FROM posts WHERE id = ?", id))[0].visibility;
    assert.equal(await seen(byAdmin), "public");
    const [{ username, person }] = members;
    await asks(person, "POST", `/api/posts/${byMember}/reports`, { reason: "against the law", illegal: { goodFaith: true, law: "somewhere" } }, 201);
    const [{ id: report }] = await look("SELECT id FROM reports WHERE post_id = ?", byMember);
    await asks(admin, "POST", `/api/admin/reports/${report}/resolve`, { action: "dismiss" });
    const row = (await asks(admin, "GET", "/api/admin/dsa-reports")).reports.find(({ reportId }) => reportId === report);
    assert.deepEqual([row.reporter, row.decidedBy, row.decision, row.law], [username, "admin_c", "no_action", "somewhere"]);
    await changeRows(["UPDATE reports SET status = 'dismissed' WHERE post_id = ?", byAdmin]);
  });
});

test("a saved reply's title is tidied up and cut to a hundred characters", async () => {
  const admin = await openAdmin();
  await withPeople("deep-server1-canned", [admin], async () => {
    const make = async (title) => (await asks(admin, "POST", "/api/admin/canned-replies", { title, body: "hello" }, 201)).reply;
    const [spaced, long] = [await make("  a   short\ntitle  "), await make("y".repeat(120))];
    assert.deepEqual([spaced.title, long.title.length], ["a short title", 100]);
    for (const { id } of [spaced, long]) await asks(admin, "DELETE", `/api/admin/canned-replies?id=${id}`);
  });
});
