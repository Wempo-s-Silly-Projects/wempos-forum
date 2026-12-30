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

// Staff at work: a case about somebody's post takes that post down and puts it
// back only if nobody touched it, and the desk's tools say no where they should.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { DAY, asks, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { postAs, replyAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const CASES = "/api/admin/cases";
const light = { reason: "spam", severity: "light" };

test("a case about a post: only the member's own, its reports are done, and it comes back unless it changed", async () => {
  const [member, other, admin, owner] = [await newMember("caseabout"), await newMember("casereporter"), await openAdmin(), await openOwner()];
  await withPeople("case-about", [member.person, other.person, admin, owner], async () => {
    const [kept, changed, foreign] = [await postAs(member.person, unique("kept")), await postAs(member.person, unique("changed")), await postAs(other.person, unique("foreign"))];
    const about = (contentId, contentKind = "post") => ({
      username: member.username, outcome: "removal", removeContent: true, infractions: [{ ...light, contentKind, contentId }],
    });
    await isTold(admin, 404, "isn't this member's", "POST", CASES, about(foreign));
    await isTold(admin, 404, "isn't this member's", "POST", CASES, about(other.id, "profile"));
    await asks(other.person, "GET", `/api/posts/${foreign}`);

    const reason = unique("look at this");
    await asks(other.person, "POST", `/api/posts/${kept}/reports`, { reason }, 201);
    const waiting = async () => (await asks(admin, "GET", "/api/admin/reports")).reports.some((report) => report.reason === reason);
    assert.equal(await waiting(), true);
    const { case: first } = await asks(admin, "POST", CASES, about(kept), 201);
    assert.equal(await waiting(), false, "a report about a post that is down already is still in the queue");
    await asks(other.person, "GET", `/api/posts/${kept}`, undefined, 404);
    const { case: second } = await asks(admin, "POST", CASES, about(changed), 201);
    await changeRows(["UPDATE posts SET body = body || ' and more', edited_at = ? WHERE id = ?", now() + 5, changed]);

    const undo = async (id) => (await asks(owner, "POST", `${CASES}/${id}/overturn`, { reason: "our mistake" })).skipped;
    assert.deepEqual(await undo(first.id), []);
    await asks(other.person, "GET", `/api/posts/${kept}`);
    assert.match(JSON.stringify(await undo(second.id)), /changed_since/);
    await asks(other.person, "GET", `/api/posts/${changed}`, undefined, 404);

    // Five points: three days. And the newest case is on top.
    const { suggestion } = await asks(admin, "POST", CASES, { username: member.username, outcome: "warning", staffNote: "only a warning", infractions: Array(5).fill(light) }, 201);
    assert.deepEqual(suggestion, { outcome: "ban", hours: 72 });
    await changeRows(["UPDATE mod_cases SET created_at = ? WHERE public_id = ?", now() - DAY, second.id], ["UPDATE mod_cases SET created_at = ? WHERE public_id = ?", now() - 2 * DAY, first.id]);
    const { cases } = await asks(admin, "GET", `/api/admin/moderation/member?username=${member.username}`);
    assert.deepEqual(cases.slice(1).map(({ id }) => id), [second.id, first.id], "newest first");
  });
});

test("hiding somebody's newest posts: the newest first, the feed forgets the reply, and admins are the owner's", async () => {
  const [member, other, admin, owner] = [await newMember("newest"), await newMember("topic"), await openAdmin(), await openOwner()];
  await withPeople("hide-newest", [member.person, other.person, admin, owner], async () => {
    const root = await postAs(other.person, unique("topic"));
    const old = await postAs(member.person, unique("older"));
    const reply = await replyAs(member.person, root, unique("newer"));
    await changeRows(["UPDATE posts SET created_at = ? WHERE id IN (?, ?)", now() - DAY, old, root]);
    const hide = (who) => asks(who, "POST", `/api/admin/users/${member.id}/hide-recent`, { count: 1 });
    assert.deepEqual((await hide(admin)).postIds, [reply]);
    await asks(other.person, "GET", `/api/posts/${old}`);
    const [{ quiet }] = await look("SELECT last_activity_at < ? AS quiet FROM posts WHERE id = ?", now() - DAY / 2, root);
    assert.equal(Number(quiet), 1, "the post still sits where the hidden reply put it");

    await changeRows(["UPDATE users SET role = 'moderator' WHERE id = ?", member.id]);
    try {
      await isTold(admin, 403, "only the owner can hide an admin's posts", "POST", `/api/admin/users/${member.id}/hide-recent`, { count: 1 });
      assert.deepEqual((await hide(owner)).postIds, [old]);
    } finally {
      await changeRows(["UPDATE users SET role = 'member' WHERE id = ?", member.id]);
    }
  });
});

test("a banned member can't write with a session that was open, and a switch takes only yes or no", async () => {
  const [member, other, owner] = [await newMember("stillin"), await newMember("neighbour"), await openOwner()];
  await withPeople("banned-writer", [member.person, other.person, owner], async () => {
    const post = await postAs(other.person, unique("report me"));
    await changeRows(["INSERT INTO bans (user_id, reason, created_at, created_by, expires_at) VALUES (?, 'for a test', ?, ?, ?)", member.id, now(), other.id, now() + DAY]);
    for (const [method, path, body] of [["POST", `/api/posts/${post}/reports`, { reason: "nope" }], ["PUT", `/api/posts/${post}/bookmark`, {}]]) {
      const { code } = await asks(member.person, method, path, body, 403);
      assert.equal(code, "account_banned", path);
    }
    assert.deepEqual(await look("SELECT id FROM reports WHERE post_id = ?", post), []);
    for (const value of ["yes", 1, null]) {
      await isTold(owner, 400, "true or false", "PUT", "/api/admin/settings", { key: "user-card", value });
    }
  });
});

test("a module that is off isn't there at all", async () => {
  const member = await newMember("switchedoff");
  await withPeople("modules-off", [member.person], async () => {
    const { modules } = await look("SELECT COUNT(*) AS modules FROM instance_modules WHERE id = 'user-card' AND enabled = 1").then(([row]) => row);
    const doors = [`/api/user-card/${member.username}`, "/api/solved?post=1", "/api/policy?post=1", "/api/board-watch", "/api/post-reactions?posts=1"];
    // The extras run has them on; there each of them answers instead.
    for (const path of doors) {
      if (Number(modules) === 0) await asks(member.person, "GET", path, undefined, 404);
    }
    assert.equal((await asks(member.person, "GET", "/api/session")).user.username, member.username);
  });
});
