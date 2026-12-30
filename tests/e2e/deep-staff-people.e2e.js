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

// What staff keep about people: notes, roles, erasing an account, and the log
// of everything staff changed. Handing out roles is in owner-roles.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { memberId, openDesk, say } from "./admin-kit.js";
import { asks, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { postAs, saves } from "./kit.js";
import { OWNER } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("notes about a member: newest first, up to 500 letters, and never one's own", async () => {
  const [member, other, admin, owner] = [await newMember("noted"), await newMember("notedtoo"), await openAdmin(), await openOwner()];
  await withPeople("notes", [admin, owner, member.person, other.person], async () => {
    const notes = `/api/admin/members/${member.id}/notes`;
    const add = async (staff, body) => (await asks(staff, "POST", notes, { body }, 201)).note;
    await asks(admin, "POST", notes, { body: "x".repeat(501) }, 400);
    await asks(admin, "POST", notes, { body: "   " }, 400);
    const long = await add(admin, "x".repeat(500));
    const short = await add(owner, unique("a word"));
    assert.equal(short.author.username, OWNER);
    const read = async () => (await asks(admin, "GET", notes)).notes.map(({ id }) => id);
    assert.deepEqual(await read(), [short.id, long.id], "notes, newest first");
    await isTold(admin, 404, "couldn't find that note", "DELETE", `/api/admin/members/${other.id}/notes/${long.id}`);
    assert.deepEqual(await read(), [short.id, long.id], "a note went through somebody else's page");
    await asks(admin, "DELETE", `${notes}/${long.id}`);
    assert.deepEqual(await read(), [short.id]);
    for (const [method, path] of [["GET", notes], ["POST", notes], ["DELETE", `${notes}/${short.id}`]]) await asks(member.person, method, path, { body: "hm" }, 403);
    // Notes about an admin are not for that admin.
    const about = `/api/admin/members/${await memberId(admin, "admin_c")}/notes`;
    const { note } = await asks(owner, "POST", about, { body: unique("about the admin") }, 201);
    await asks(admin, "GET", about, {}, 403);
    await asks(admin, "DELETE", `${about}/${note.id}`, {}, 403);
    await asks(owner, "DELETE", `${about}/${note.id}`);
  });
});

test("a role is given once, and an account is erased only by its exact name", async () => {
  const [member, admin, owner] = [await newMember("Erased"), await openAdmin(), await openOwner()];
  await withPeople("roles-erase", [admin, owner, member.person], async () => {
    const { id, username } = member;
    const role = (change) => `/api/admin/users/${id}/${change}`;
    await isTold(owner, 409, "already has this role", "POST", role("demote"));
    assert.equal((await asks(owner, "POST", role("promote"))).role, "admin");
    await isTold(owner, 409, "already has this role", "POST", role("promote"));
    // Admin tools stay shut until they have two-step sign-in, and role changes are the owner's.
    await asks(admin, "POST", role("demote"), {}, 403);
    assert.equal((await asks(owner, "POST", role("demote"))).role, "member");

    await isTold(owner, 400, "exactly", "POST", role("erase"), { confirm: username.toLowerCase() });
    await isTold(owner, 400, "exactly", "POST", role("erase"), {});
    await asks(admin, "POST", role("erase"), { confirm: username }, 403);
    await asks(owner, "POST", role("erase"), { confirm: ` ${username} ` });
    await asks(owner, "GET", `/api/users/${username}`, {}, 404);
    assert.equal((await asks(member.person, "GET", "/api/session")).user ?? null, null, "an erased member is still signed in");
  });
});

test("the staff log: what worked, newest first, page by page, for the owner only", async () => {
  const [member, admin, owner] = [await newMember("logged"), await openAdmin(), await openOwner()];
  const visitor = await Person.open("visitor");
  await withPeople("staff-log", [admin, owner, member.person, visitor], async () => {
    const LOG = "/api/admin/actions";
    const notes = `/api/admin/members/${member.id}/notes`;
    await asks(admin, "POST", notes, { body: "" }, 400);
    await asks(admin, "POST", notes, { body: "one" }, 201);
    await asks(owner, "DELETE", `${notes}/1`, {}, 404);
    await asks(owner, "POST", notes, { body: "two" }, 201);
    const { actions } = await asks(owner, "GET", LOG);
    assert.deepEqual(actions.filter(({ path }) => path.startsWith(notes)).map(({ method, path, actor }) => [method, path, actor.username, actor.role]),
      [["POST", notes, OWNER, "owner"], ["POST", notes, "admin_c", "admin"]], "what worked, newest first");
    // A no isn't a change: a post that a case holds can't be brought back.
    const post = await postAs(member.person, unique("held"));
    await asks(admin, "POST", `/api/admin/cases?post=${post}`, {
      username: member.username, outcome: "removal", infractions: [{ reason: "spam", severity: "light", contentKind: "post", contentId: post }],
    }, 201);
    await asks(admin, "POST", `/api/admin/posts/unhide?post=${post}`, { ids: [post] }, 409);
    const touched = (await asks(owner, "GET", LOG)).actions.map(({ path }) => path).filter((path) => path.endsWith(`?post=${post}`));
    assert.deepEqual(touched, [`/api/admin/cases?post=${post}`], "what the log says about that post");
    for (const [person, status] of [[admin, 403], [member.person, 403], [visitor, 401]]) await asks(person, "GET", LOG, {}, status);
    await asks(owner, "GET", `${LOG}?before=0`, {}, 400);

    // Older rows, more than two pages of them.
    const tag = unique("/api/e2e/page");
    const ownerId = await memberId(owner, OWNER);
    await changeRows(["WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250) " +
      "INSERT INTO staff_actions (actor_id, method, path, created_at) SELECT ?, 'PUT', ? || '-' || i || '.', ? FROM n", ownerId, tag, now()]);
    const [{ id: lastOfTwo }] = await look("SELECT id FROM staff_actions ORDER BY id LIMIT 1 OFFSET 101");
    const [{ id: lastOfOne }] = await look("SELECT id FROM staff_actions ORDER BY id LIMIT 1 OFFSET 100");
    const page = await asks(owner, "GET", `${LOG}?before=${lastOfTwo}`);
    assert.equal(page.actions.length, 100);
    assert.ok(page.actions[0].id < lastOfTwo, "a page starts with the last row of the one before it");
    assert.equal(page.nextBefore, page.actions.at(-1).id, "one row is left for the next page");
    assert.equal((await asks(owner, "GET", `${LOG}?before=${page.nextBefore}`)).actions.length, 1);
    assert.equal((await asks(owner, "GET", `${LOG}?before=${lastOfOne}`)).nextBefore, null, "a next page with nothing on it");

    await openDesk(owner, OWNER, "/admin/staff-log");
    const rows = owner.page.locator(".desk-cases-events > li");
    for (const shown of [200, 300]) {
      await saves(owner, "older rows", "GET", /^\/api\/admin\/actions$/, () => owner.page.getByRole("button", { name: say("chat.loadOlder") }).click());
      await rows.nth(shown - 101).waitFor();
    }
    const mine = (await rows.allInnerTexts()).flatMap((text) => (text.includes(tag) ? [Number(/-(\d+)\.$/.exec(text.trim())?.[1])] : []));
    assert.equal(new Set(mine).size, mine.length, "a page came twice");
    assert.ok(mine.length > 200, `three pages hold ${mine.length} of the 250`);
    assert.deepEqual(mine, [...mine].sort((a, b) => b - a), "newest first over all pages");
  });
});
