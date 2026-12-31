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

// The owner's safety desk past its buttons: the 48 hours of a removal request,
// what comes first, a removal nobody can undo, and what holds take and refuse.
// The page itself is in owner-safety.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { HOUR, asks, inOrder, isTold, newMember, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { postAs } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const REQUESTS = "/api/admin/take-it-down";
const HOLDS = "/api/admin/legal-holds";

test("removal requests: 48 hours each, the most urgent first, decided once, and a removal stays", async () => {
  const [member, admin, owner] = [await newMember("removed"), await openAdmin(), await openOwner()];
  const visitor = await Person.open("visitor");
  await withPeople("removal-requests", [owner, admin, visitor, member.person], async () => {
    const [bad, fine] = [await postAs(member.person, unique("take this away")), await postAs(member.person, unique("this can stay"))];
    const complete = { locations: `/posts/${bad}`, actingFor: "self", goodFaith: true, signature: "Sam Signer", contact: "someone@example.com" };
    for (const [change, code] of [
      [{ locations: " " }, "tid_locations"], [{ actingFor: "nobody" }, "tid_acting_for"], [{ goodFaith: "yes" }, "tid_good_faith"],
      [{ signature: "" }, "tid_signature"], [{ contact: " " }, "tid_contact"], [{ signature: "s".repeat(201) }, "tid_too_long"],
    ]) assert.equal((await asks(visitor, "POST", "/api/take-it-down", { ...complete, ...change }, 400)).code, code);

    const ask = async (more = {}) => (await asks(visitor, "POST", "/api/take-it-down", { ...complete, ...more }, 201)).id;
    const [first, second, third] = [await ask({ signature: "s".repeat(200) }), await ask(), await ask()];
    const list = async () => (await asks(owner, "GET", REQUESTS)).requests;
    const read = async (id) => (await list()).find((request) => request.id === id);
    const asked = await read(first);
    assert.equal(Date.parse(asked.dueAt) - Date.parse(asked.submittedAt), 48 * HOUR * 1000, "how long the owner has");
    assert.deepEqual([asked.status, asked.overdue], ["open", false]);
    await changeRows(["UPDATE ncii_requests SET due_at = due_at - ? WHERE id = ?", 49 * HOUR, third]);
    assert.equal((await read(third)).overdue, true, "an hour too late");
    await asks(owner, "POST", `${REQUESTS}/${second}/decline`);
    inOrder((await list()).map(({ id }) => id), [third, first, second], "what's due first, then what's decided");
    await isTold(owner, 404, "open request", "POST", `${REQUESTS}/${second}/decline`);
    await isTold(owner, 404, "open request", "POST", `${REQUESTS}/${second}/remove`, { postIds: [fine] });

    const remove = `${REQUESTS}/${first}/remove`;
    await isTold(owner, 400, "up to 20", "POST", remove, { postIds: Array.from({ length: 21 }, (_, index) => index + 1) });
    await isTold(owner, 400, "whole numbers", "POST", remove, { postIds: [bad, 1.5] });
    assert.equal((await asks(owner, "POST", remove, { postIds: [bad, bad] })).posts, 1);
    const { status, removedPosts, overdue } = await read(first);
    assert.deepEqual([status, removedPosts, overdue], ["removed", 1, false]);
    await asks(member.person, "GET", `/api/posts/${fine}`);
    await asks(member.person, "GET", `/api/posts/${bad}`, undefined, 404);

    // Not even the owner brings it back, with or without a reason.
    const bringBack = async (person, more = {}) => (await asks(person, "POST", "/api/admin/posts/unhide", { ids: [bad], ...more }, 409)).stillHeld;
    const [{ holds: [hold] }] = await bringBack(admin);
    for (const person of [admin, owner]) assert.equal((await bringBack(person, { release: [hold.id], reason: "please" })).length, 1);
    await asks(member.person, "GET", `/api/posts/${bad}`, undefined, 404);
    await asks(owner, "POST", `${REQUESTS}/${third}/decline`);
  });
});

test("legal holds: found by @name in any case, one each, newest first, and let go once", async () => {
  const [member, owner] = [await newMember("onhold"), await openOwner()];
  await withPeople("holds", [owner, member.person], async () => {
    const post = await postAs(member.person, unique("kept for now"));
    await isTold(owner, 400, "a post or an account", "POST", HOLDS, { kind: "board", target: "general" });
    for (const target of [0, "x", 999_999_999]) await asks(owner, "POST", HOLDS, { kind: "post", target }, 404);
    await asks(owner, "POST", HOLDS, { kind: "post", target: post }, 201);
    await changeRows(["UPDATE legal_holds SET created_at = created_at - 60 WHERE target_kind = 'post' AND target_id = ?", post]);
    for (let time = 0; time < 2; time += 1) {
      assert.equal((await asks(owner, "POST", HOLDS, { kind: "user", target: ` @${member.username.toUpperCase()} ` }, 201)).targetId, member.id);
    }
    const mine = async () => (await asks(owner, "GET", HOLDS)).holds.filter(({ username }) => username === member.username);
    const held = await mine();
    assert.deepEqual(held.map(({ kind, targetId }) => [kind, targetId]), [["user", member.id], ["post", post]], "one of each, newest first");
    await asks(owner, "DELETE", `${HOLDS}/${held[1].id}`);
    await isTold(owner, 404, "couldn't find that hold", "DELETE", `${HOLDS}/${held[1].id}`);
    assert.deepEqual((await mine()).map(({ id }) => id), [held[0].id], "letting go of one keeps the other");
    await asks(owner, "DELETE", `${HOLDS}/${held[0].id}`);
  });
});
