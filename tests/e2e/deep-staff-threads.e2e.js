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

// What staff do to posts, up close: locks and slow mode, moving a post to
// another board, whose hold keeps a post hidden, and the hidden page. The
// buttons are in admin-thread-tools.e2e.js and admin-desk.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { memberId } from "./admin-kit.js";
import { asks, bells, inOrder, isTold, look, newMember, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { closeBrowser } from "./browser.js";
import { postAs, replyAs } from "./kit.js";
import { OWNER } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const threadOf = (id, what) => `/api/admin/threads/${id}/${what}`;

test("locks and slow mode: posts only, a short reason, four lengths, and off means off", async () => {
  const [author, member, admin] = [await newMember("gateauthor"), await newMember("gatemember"), await openAdmin()];
  await withPeople("gates", [admin, author.person, member.person], async () => {
    const post = await postAs(author.person, unique("gated"));
    const reply = await replyAs(author.person, post, unique("in it"));
    const [lock, slow] = [threadOf(post, "lock"), threadOf(post, "slowmode")];
    const answer = (person, target) => ["POST", `/api/posts/${target}/replies`, { body: unique(person.name) }];
    const reason = "r".repeat(200);
    await isTold(admin, 400, "up to 200", "PUT", lock, { reason: `${reason}r` });
    await isTold(admin, 400, "one line", "PUT", lock, { reason: "two\nlines" });
    await isTold(admin, 400, "not a reply", "PUT", threadOf(reply, "lock"), {});
    await isTold(admin, 409, "isn't locked", "DELETE", lock);
    assert.deepEqual(await asks(admin, "PUT", lock, { reason }), { ok: true, locked: true });
    const locked = await asks(admin, "GET", lock);
    assert.deepEqual([locked.locked, locked.reason, locked.lockedBy.username], [true, reason, "admin_c"]);
    await asks(member.person, "GET", lock, {}, 403);
    for (const target of [post, reply]) await asks(member.person, ...answer(member.person, target), 423);
    await asks(admin, ...answer(admin, post), 201);
    assert.deepEqual(await asks(admin, "DELETE", lock), { ok: true, locked: false });
    assert.equal((await asks(admin, "GET", lock)).locked, false);

    for (const seconds of [45, 0, 600, "60", 901]) await isTold(admin, 400, "15 minutes", "PUT", slow, { seconds });
    await isTold(admin, 400, "not a reply", "PUT", threadOf(reply, "slowmode"), { seconds: 60 });
    assert.deepEqual(await asks(admin, "PUT", slow, { seconds: 900 }), { ok: true, slowModeSeconds: 900 });
    // An answer to a reply counts for the post it's under.
    const { id: mine } = await asks(member.person, ...answer(member.person, reply), 201);
    for (const target of [post, reply]) await asks(member.person, ...answer(member.person, target), 429);
    await changeRows(["UPDATE posts SET created_at = created_at - 850 WHERE id = ?", mine]);
    await asks(member.person, ...answer(member.person, post), 429);
    await changeRows(["UPDATE posts SET created_at = created_at - 60 WHERE id = ?", mine]);
    await asks(member.person, ...answer(member.person, post), 201);
    assert.deepEqual(await asks(admin, "DELETE", slow), { ok: true, slowModeSeconds: null });
    await isTold(admin, 409, "slow mode isn't on", "DELETE", slow);
    await asks(member.person, ...answer(member.person, post), 201);
  });
});

test("a moved post takes every reply along, tells its author, and is in the list of moves", async () => {
  const [author, admin] = [await newMember("moveauthor"), await openAdmin()];
  await withPeople("moves", [admin, author.person], async () => {
    const MOVE = "/api/admin/move-board";
    const post = await postAs(author.person, unique("wrong board"));
    const reply = await replyAs(author.person, post, unique("a reply"));
    const nested = await replyAs(author.person, reply, unique("under the reply"));
    await isTold(admin, 409, "already on that board", "POST", MOVE, { postId: post, board: "general" });
    await isTold(admin, 400, "isn't available", "POST", MOVE, { postId: post, board: "nowhere" });
    await isTold(admin, 404, "couldn't find that post", "POST", MOVE, { postId: reply, board: "help" });
    const moved = await asks(admin, "POST", MOVE, { postId: post, board: "help" });
    assert.deepEqual([moved.from, moved.to], ["general", "help"]);
    const boards = await look("SELECT board FROM posts WHERE id IN (?, ?, ?)", post, reply, nested);
    assert.deepEqual(boards.map(({ board }) => board), ["help", "help", "help"], "the post, its reply and the one under that");
    assert.equal(await bells(author.id, "move:board:help"), 1);
    const own = await postAs(admin, unique("the admin's own"));
    await asks(admin, "POST", MOVE, { postId: own, board: "suggestions" });
    const [{ told }] = await look("SELECT COUNT(*) AS told FROM notifications WHERE target_post_id = ? AND label LIKE 'move:%'", own);
    assert.equal(Number(told), 0, "told about their own move");
    const { moves } = await asks(admin, "GET", MOVE);
    inOrder(moves.map(({ postId }) => postId), [own, post], "moves, newest first");
    const { from, to, actor } = moves.find(({ postId }) => postId === post);
    assert.deepEqual([from, to, actor], ["general", "help", "admin_c"]);
    await asks(author.person, "GET", MOVE, {}, 403);
  });
});

test("whoever hid a post decides: the owner's hold is the owner's, and another's needs a reason", async () => {
  const [author, admin, owner] = [await newMember("holdauthor"), await openAdmin(), await openOwner()];
  await withPeople("holds", [admin, owner, author.person], async () => {
    const RESTORE = "/api/admin/posts/unhide";
    const hide = (staff, count) => asks(staff, "POST", `/api/admin/users/${author.id}/hide-recent`, { count });
    const post = await postAs(author.person, unique("held"));
    for (const count of [0, 51, 1.5]) await isTold(admin, 400, "between 1 and 50", "POST", `/api/admin/users/${author.id}/hide-recent`, { count });
    assert.deepEqual((await hide(admin, 50)).postIds, [post]);
    await isTold(admin, 409, "no public posts left", "POST", `/api/admin/users/${author.id}/hide-recent`, { count: 1 });
    // The admin's hold: the owner has to tick it and say why.
    const { stillHeld: [{ holds: [held] }] } = await asks(owner, "POST", RESTORE, { ids: [post] }, 409);
    assert.deepEqual([held.holderName, held.mayRelease], ["admin_c", true]);
    await isTold(owner, 400, "give a reason", "POST", RESTORE, { ids: [post], release: [held.id] });
    await asks(author.person, "GET", `/api/posts/${post}/replies`, {}, 404);
    assert.equal((await asks(owner, "POST", RESTORE, { ids: [post], release: [held.id], reason: "fine by me" })).restored, 1);
    await isTold(owner, 409, "nothing there", "POST", RESTORE, { ids: [post] });
    // The owner's: no admin gets past it.
    await hide(owner, 1);
    const { stillHeld: [{ holds: [owners] }] } = await isTold(admin, 409, "only the owner can bring it back", "POST", RESTORE, { ids: [post] });
    assert.deepEqual([owners.holderName, owners.mayRelease], [OWNER, false]);
    await asks(admin, "POST", RESTORE, { ids: [post], release: [owners.id], reason: "please" }, 409);
    assert.equal((await asks(owner, "POST", RESTORE, { ids: [post] })).restored, 1, "the owner's own hold needs no reason");
  });
});

test("the hidden page has banned members' posts too, and a look at a member shows their last ten", async () => {
  const [author, admin] = [await newMember("lookauthor"), await openAdmin()];
  await withPeople("hidden-page", [admin, author.person], async () => {
    const ids = [];
    for (let count = 0; count < 11; count += 1) ids.push(await postAs(author.person, unique(`post ${count}`)));
    await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", ids[10]]);
    const recent = async () => asks(admin, "GET", `/api/admin/users/${author.id}/recent-posts`);
    const seen = await recent();
    assert.deepEqual(seen.posts.map(({ id }) => id), ids.slice(1).reverse(), "the last ten, newest first");
    assert.deepEqual([seen.posts[0].hidden, seen.posts[1].hidden, seen.publicCount, seen.activeBan], [true, false, 10, false]);
    const onPage = async () => (await asks(admin, "GET", "/api/admin/hidden")).hidden.filter(({ author: by }) => by.id === author.id);
    assert.deepEqual((await onPage()).map(({ id }) => id), [ids[10]]);
    const reason = unique("all of it");
    await asks(admin, "POST", `/api/admin/users/${author.id}/bans`, { reason }, 201);
    const all = await onPage();
    assert.equal(all.length, 11, "a banned member's posts are gone for everybody, so they're all listed");
    assert.deepEqual([...new Set(all.map(({ banReason }) => banReason))], [reason]);
    assert.equal((await recent()).activeBan, true);
    await asks(admin, "DELETE", `/api/admin/users/${author.id}/bans`, { reason: "back" });
    assert.equal((await onPage()).length, 1);
    const admins = await memberId(admin, "admin_c");
    await isTold(admin, 403, "can't be hidden here", "POST", `/api/admin/users/${admins}/hide-recent`, { count: 1 });
  });
});
