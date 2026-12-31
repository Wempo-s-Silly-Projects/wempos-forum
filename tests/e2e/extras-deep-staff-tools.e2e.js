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

// The optional staff tools up close: handing posts over, silencing, several
// posts at once, moving a reply, unlisting, pins that end, and notices. How
// their panels look and work is in extras-admin-*.e2e.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openDesk, say } from "./admin-kit.js";
import { DAY, HOUR, asks, bells, inOrder, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { Person, closeBrowser } from "./browser.js";
import { postAs, replyAs } from "./kit.js";
import { OWNER, callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const threadOf = (id, what) => `/api/admin/threads/${id}/${what}`;

test("handing a post over: to staff only, up to ten each, and 'yours' is only yours", async () => {
  const [author, helper, admin, owner] = [await newMember("handauthor"), await newMember("handhelper"), await openAdmin(), await openOwner()];
  const LIST = "/api/admin/assignments";
  const on = (id) => `${LIST}/post/${id}`;
  await withPeople("assign", [admin, owner, author.person, helper.person], async () => {
    const ids = [];
    for (let count = 0; count < 11; count += 1) ids.push(await postAs(author.person, unique(`hand ${count}`)));
    const [first, second] = ids;
    await isTold(admin, 400, "only hand a post to an admin", "PUT", on(first), { username: author.username });
    await asks(author.person, "PUT", on(first), { username: "admin_c" }, 403);
    await asks(admin, "PUT", on(first), { username: "admin_c" });
    await asks(admin, "PUT", on(second), { username: OWNER.toUpperCase() });
    await changeRows(["UPDATE post_assignments SET assigned_at = assigned_at - 50 WHERE post_id = ?", first]);
    const told = async (id) => Number((await look("SELECT COUNT(*) AS times FROM notifications WHERE target_post_id = ? AND label = 'assign:post'", id))[0].times);
    assert.deepEqual([await told(first), await told(second)], [0, 1], "told about it, but not when it's their own doing");
    const mine = async (staff) => (await asks(staff, "GET", LIST)).mine.map(({ id }) => id);
    const [admins, owners] = [await mine(admin), await mine(owner)];
    assert.deepEqual([admins.includes(first), admins.includes(second)], [true, false], "the admin's own list");
    assert.deepEqual([owners.includes(first), owners.includes(second)], [false, true], "the owner's own list");
    inOrder((await asks(admin, "GET", LIST)).all.map(({ id }) => id), [second, first], "everybody's, newest first");
    await openDesk(admin, "admin_c", "/admin/assigned");
    const part = (title) => admin.page.locator(".assignment-list", { has: admin.page.getByRole("heading", { name: say(title), exact: true }) });
    const rowIn = (title, id) => part(title).locator(`.assignment-row:has(a[href="/posts/${id}"])`);
    await rowIn("assign.all", second).getByText(say("assign.with", { assignee: OWNER })).waitFor();
    assert.deepEqual([await rowIn("assign.mine", first).count(), await rowIn("assign.mine", second).count()], [1, 0], "yours on the page");

    // Ten at once is the most, and handing over one they have is no eleventh.
    await asks(owner, "POST", `/api/admin/users/${helper.id}/promote`);
    try {
      for (const id of ids.slice(0, 10)) await asks(owner, "PUT", on(id), { username: helper.username });
      await isTold(owner, 409, "already has 10 posts", "PUT", on(ids[10]), { username: helper.username });
      await asks(owner, "PUT", on(ids[9]), { username: helper.username });
      await asks(owner, "DELETE", on(ids[9]));
      await asks(owner, "DELETE", on(ids[9]), {}, 404);
      await asks(owner, "PUT", on(ids[10]), { username: helper.username });
      // The about page names the owner first, then the admins.
      const { staff } = await asks(author.person, "GET", "/api/about");
      inOrder(staff.map(({ username }) => username), [OWNER, helper.username], "who runs the place");
      assert.equal(staff[0].role, "owner");
    } finally {
      await callAs(owner, "POST", `/api/admin/users/${helper.id}/demote`);
    }
    assert.equal((await asks(admin, "GET", on(first))).assignee, null, "somebody who isn't staff any more still has it");
  });
});

test("silences: a length and a reason, longest first, and one that ran out is over", async () => {
  const [short, long, admin] = [await newMember("hushshort"), await newMember("hushlong"), await openAdmin()];
  await withPeople("silences", [admin, short.person, long.person], async () => {
    const SILENCE = "/api/admin/silence";
    const quiet = ({ username }, hours) => ({ username, hours, reason: "calm down" });
    for (const hours of [0, 8785, 1.5, "2"]) await isTold(admin, 400, "between 1 and 8784", "POST", SILENCE, quiet(short, hours));
    await isTold(admin, 400, "give a reason", "POST", SILENCE, { ...quiet(short, 1), reason: " " });
    await asks(admin, "POST", SILENCE, quiet(short, 1), 201);
    await isTold(admin, 409, "already silenced", "POST", SILENCE, quiet(short, 5));
    await asks(admin, "POST", SILENCE, quiet(long, 8784), 201);
    const listed = async () => (await asks(admin, "GET", SILENCE)).silences.map(({ username }) => username);
    inOrder(await listed(), [long.username, short.username], "silences, the longest first");
    await asks(short.person, "POST", "/api/posts", { body: "hello?", board: "general" }, 403);
    await changeRows(["UPDATE user_silences SET expires_at = ? WHERE user_id = ?", now() - 5, short.id]);
    assert.ok(!(await listed()).includes(short.username), "a silence that ran out is still listed");
    await postAs(short.person, unique("back to talking"));
    await isTold(admin, 404, "isn't silenced", "DELETE", `${SILENCE}/${short.id}`);
    await asks(admin, "POST", SILENCE, quiet(short, 2), 201);
    for (const { id } of [short, long]) await asks(admin, "DELETE", `${SILENCE}/${id}`);
  });
});

test("several posts at once leaves staff's alone, and a reply moves only where people can read it", async () => {
  const [author, admin] = [await newMember("bulkauthor"), await openAdmin()];
  await withPeople("bulk-move", [admin, author.person], async () => {
    const BULK = "/api/admin/bulk-hide";
    const [away, to] = [await postAs(author.person, unique("goes away")), await postAs(author.person, unique("stays"))];
    const reply = await replyAs(author.person, to, unique("a reply"));
    const staffs = await postAs(admin, unique("by an admin"));
    await asks(admin, "POST", BULK, { ids: [] }, 400);
    const done = await asks(admin, "POST", BULK, { ids: [away, staffs, away] });
    assert.deepEqual([done.postIds, done.hidden, done.skipped], [[away], 1, 1], "an admin's post is left alone");
    await isTold(admin, 409, "none of those", "POST", BULK, { ids: [staffs, away] });
    await asks(author.person, "GET", `/api/posts/${staffs}`);

    const MOVE = "/api/admin/move-reply";
    await isTold(admin, 409, "already in that post", "POST", MOVE, { replyId: reply, rootId: to });
    await isTold(admin, 404, "couldn't find a public post", "POST", MOVE, { replyId: reply, rootId: away });
    await isTold(admin, 404, "couldn't find that reply", "POST", MOVE, { replyId: staffs, rootId: to });
    await asks(admin, "POST", MOVE, { replyId: reply, rootId: staffs });
    const [{ parent_id: under }] = await look("SELECT parent_id FROM posts WHERE id = ?", reply);
    assert.equal(Number(under), staffs);
    await isTold(admin, 400, "not a reply", "PUT", threadOf(reply, "unlist"));
    await asks(author.person, "PUT", threadOf(to, "unlist"), {}, 403);
  });
});

test("a pin ends on its day, and a plain pin after that starts from nothing", async () => {
  const [author, admin] = [await newMember("pinauthor"), await openAdmin()];
  await withPeople("pin-ends", [admin, author.person], async () => {
    const post = await postAs(author.person, unique("pinned for a while"), "help");
    const reply = await replyAs(author.person, post, unique("not a post"));
    const options = threadOf(post, "pin-options");
    // Not opened, because opening a pinned post can put its pin away.
    const pinned = async (where = "?board=help") => {
      const { posts } = await asks(author.person, "GET", `/api/posts${where}`);
      return Boolean(posts.find(({ id }) => id === post)?.pinnedAt);
    };
    for (const until of [now() - 5, now() + 6 * 365 * DAY, "soon"]) await isTold(admin, 400, "pick a day in the future", "PUT", options, { until });
    await isTold(admin, 400, "not a reply", "PUT", threadOf(reply, "pin-options"), {});
    await asks(author.person, "PUT", options, {}, 403);
    try {
      await asks(admin, "PUT", options, { until: now() + 2 * HOUR, global: false });
      assert.deepEqual([await pinned(), await pinned("")], [true, false], "on its board, not at home");
      await isTold(admin, 409, "already pinned", "POST", threadOf(post, "pin"));
      await changeRows(["UPDATE site_settings SET value = ? WHERE key = ?", String(now() - 5), `pin_until.${post}`]);
      assert.equal(await pinned(), false, "pinned past its last day");
      await asks(admin, "POST", threadOf(post, "unpin"));
      await isTold(admin, 409, "isn't pinned", "POST", threadOf(post, "unpin"));
      await asks(admin, "POST", threadOf(post, "pin"));
      assert.deepEqual([await pinned(), await pinned("")], [true, true], "the old pin's end and board stick to the new one");
    } finally {
      await callAs(admin, "POST", threadOf(post, "unpin"));
    }
  });
});

test("notices: a first post says so to others for two weeks, and staff's own is up to 400 letters", async () => {
  const [author, reader, admin] = [await newMember("noteauthor"), await newMember("notereader"), await openAdmin()];
  const visitor = await Person.open("visitor");
  await withPeople("notices", [admin, visitor, author.person, reader.person], async () => {
    const first = await postAs(author.person, unique("my first"));
    const next = await postAs(author.person, unique("my second"));
    const seen = async (person, id = first) => (await asks(person, "GET", `/api/posts/${id}`)).notice?.type ?? null;
    assert.deepEqual([await seen(reader.person), await seen(author.person), await seen(reader.person, next)], ["new_user", null, null]);
    assert.equal(await seen(visitor), null, "a visitor is told whose first post it is");
    await changeRows(["UPDATE posts SET created_at = created_at - ? WHERE id = ?", 13 * DAY, first]);
    assert.equal(await seen(reader.person), "new_user");
    await changeRows(["UPDATE posts SET created_at = created_at - ? WHERE id = ?", 2 * DAY, first]);
    assert.equal(await seen(reader.person), null, "a notice on a post from fifteen days ago");
    const notice = `/api/admin/post-notices/${first}`;
    await isTold(admin, 400, "under 400", "PUT", notice, { text: "n".repeat(401) });
    await isTold(admin, 400, "write something", "PUT", notice, { text: " \n " });
    await asks(author.person, "PUT", notice, { text: "mine" }, 403);
    await asks(admin, "PUT", notice, { text: "n".repeat(400) });
    assert.equal((await asks(admin, "PUT", notice, { text: "read\n\nthis   first" })).notice.text, "read this first");
    assert.deepEqual([await seen(reader.person), await seen(author.person)], ["custom", "custom"], "everybody sees what staff wrote, for good");
    await asks(admin, "DELETE", notice);
    assert.equal(await seen(reader.person), null);
    assert.equal(await bells(author.id, "%notice%"), 0);
  });
});
