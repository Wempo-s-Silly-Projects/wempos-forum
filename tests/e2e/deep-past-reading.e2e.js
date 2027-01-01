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

// Bugs reading once had, so they can't come back: a reply under something
// that's hidden, by somebody banned or across a block still turned up in some
// list, old versions nobody was meant to read, and who counts in a poll.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { BASE_URL, closeBrowser } from "./browser.js";
import { putPosts } from "./deep-read-kit.js";
import { firstAnswer, sendsFile } from "./deep-server1-kit.js";
import { DAY, HOUR, asks, isTold, newMember, now, openAdmin, unique, withPeople } from "./deep-staff-kit.js";
import { takesDown } from "./deep-past-kit.js";
import { postAs, replyAs, uniquePicture } from "./kit.js";
import { callAs, turnOnTwoSteps } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const ban = (id) => changeRows(["INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, 'for a test', ?, ?)", id, now(), now() + DAY]);
const unban = (id) => changeRows(["UPDATE bans SET revoked_at = ? WHERE user_id = ?", now(), id]);
const setHidden = (id, hidden) => changeRows(["UPDATE posts SET visibility = ? WHERE id = ?", hidden ? "hidden" : "public", id]);

test("a reply is gone everywhere when it, or anything above it, is hidden, banned or across a block", async () => {
  const [top, middle, last, reader, admin] = [await newMember("pasttop"), await newMember("pastmiddle"), await newMember("pastlast"), await newMember("pastread"), await openAdmin()];
  await withPeople("past-chain", [top.person, middle.person, last.person, reader.person, admin], async () => {
    const word = unique("chain").replace("_", "");
    const [root] = await putPosts([{ by: top.id, body: unique("the top") }]);
    const [under] = await putPosts([{ by: middle.id, body: unique("the middle"), under: root }]);
    const [deep] = await putPosts([{ by: last.id, body: `${word} at the end`, under }]);
    await changeRows(["INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)", reader.id, root, deep, now()]);
    const seenBy = async (person) => {
      person.allow({ method: "GET", path: new RegExp(`^/api/posts/${deep}$`), status: 404, maybe: true });
      const page = await callAs(person, "GET", `/api/posts/${deep}`);
      const { replies } = await asks(person, "GET", `/api/search?q=${word}&in=replies`);
      return [page.status, replies.some(({ id }) => id === deep)];
    };
    const bell = async () => {
      const { notifications } = await asks(reader.person, "GET", "/api/me/notifications");
      return [notifications.some(({ replyId }) => replyId === deep), (await asks(reader.person, "GET", "/api/session")).unreadNotifications];
    };
    const isThere = async (what) => {
      assert.deepEqual(await seenBy(reader.person), [200, true], what);
      assert.deepEqual(await bell(), [true, 1], what);
    };
    await isThere("before anything happened");
    const block = (one, other) => [
      () => changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", one.id, other.id, now()]),
      () => asks(one.person, "DELETE", `/api/users/${other.id}/block`),
    ];
    for (const [what, gone, back] of [
      ["the post is hidden", () => setHidden(root, true), () => setHidden(root, false)],
      ["the reply above it is hidden", () => setHidden(under, true), () => setHidden(under, false)],
      ["it is hidden itself", () => setHidden(deep, true), () => setHidden(deep, false)],
      ["the post's writer is banned", () => ban(top.id), () => unban(top.id)],
      ["the writer above it is banned", () => ban(middle.id), () => unban(middle.id)],
      ["its writer is banned", () => ban(last.id), () => unban(last.id)],
      ["you blocked the post's writer", ...block(reader, top)],
      ["the writer above it blocked you", ...block(middle, reader)],
      ["you blocked its writer", ...block(reader, last)],
    ]) {
      await gone();
      assert.deepEqual(await seenBy(reader.person), [404, false], what);
      assert.deepEqual(await bell(), [false, 0], `${what}: the bell`);
      await isTold(reader.person, 404, "", "POST", `/api/posts/${deep}/replies`, { body: "hello?" });
      assert.deepEqual(await seenBy(admin), [200, !["it is hidden itself", "its writer is banned"].includes(what)], `${what}: staff still read it, and only find what's up`);
      await back();
    }
    await isThere("and it's back afterwards");
  });
});

test("old versions from before staff said yes, or from while a post was held, are for staff only", async () => {
  const [author, reader, admin] = [await newMember("pastwriter"), await newMember("pastversions"), await openAdmin()];
  await withPeople("past-versions", [author.person, reader.person, admin], async () => {
    const start = now() - DAY;
    const [approved, held] = await putPosts([{ by: author.id, body: "approved four", age: DAY }, { by: author.id, body: "held four", age: DAY }]);
    const version = (id, body, hours) => ["INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (?, ?, ?, ?)", id, author.id, body, start + hours * HOUR];
    await changeRows(
      version(approved, "approved one", 0), version(approved, "approved two", 1), version(approved, "approved three", 5),
      version(held, "held one", 0), version(held, "held two", 3), version(held, "held three", 4),
      ["UPDATE posts SET edited_at = ? WHERE id IN (?, ?)", start + 9 * HOUR, approved, held],
      ["INSERT INTO post_approvals (post_id, status, created_at, decided_at) VALUES (?, 'approved', ?, ?)", approved, start, start + 4 * HOUR],
      ["INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at, released_at) VALUES ('post', ?, 'automod', 1, ?, ?)", held, start + 2 * HOUR, start + 6 * HOUR],
    );
    const read = async (person, id) => (await asks(person, "GET", `/api/posts/${id}/edits`)).edits.map(({ body }) => body.split(" ")[1]);
    assert.deepEqual([await read(admin, approved), await read(admin, held)], [["three", "two", "one"], ["three", "two", "one"]]);
    // "approved one" was replaced before staff said yes; "held two" came and went while it was held.
    assert.deepEqual(await read(reader.person, approved), ["three", "two"]);
    assert.deepEqual(await read(reader.person, held), ["three", "one"]);
  });
});

test("deleting your own hidden reply doesn't bring what was under it back", async () => {
  const [author, other, admin] = [await newMember("pastgone"), await newMember("pastunder"), await openAdmin()];
  await withPeople("past-reparent", [author.person, other.person, admin], async () => {
    const root = await postAs(author.person, unique("stays"));
    const middle = await replyAs(author.person, root, unique("gets hidden"));
    const below = await replyAs(other.person, middle, unique("was under it"));
    await takesDown(admin, other.person, middle);
    await asks(other.person, "GET", `/api/posts/${below}`, undefined, 404);
    await asks(author.person, "DELETE", `/api/posts/${middle}`);
    await asks(other.person, "GET", `/api/posts/${below}`, undefined, 404);
    assert.deepEqual((await asks(other.person, "GET", `/api/posts/${root}`)).replies, []);
    // Any admin may let it back up.
    const [{ holds: [hold] }] = (await asks(admin, "POST", "/api/admin/posts/unhide", { ids: [below] }, 409)).stillHeld;
    assert.equal(hold.mayRelease, true);
    await asks(admin, "POST", "/api/admin/posts/unhide", { ids: [below], release: [hold.id], reason: "it's fine" });
    assert.equal((await asks(other.person, "GET", `/api/posts/${below}`)).parent.id, root);
  });
});

test("a banned member's vote stops counting, and staff without two-step sign-in change nothing that isn't theirs", async () => {
  const [author, one, two] = [await newMember("pastpoll"), await newMember("pastvoter"), await newMember("pastbanned")];
  await withPeople("past-poll", [author.person, one.person, two.person], async () => {
    const post = await postAs(author.person, unique("which one?"));
    const path = `/api/posts/${post}/poll`;
    await asks(author.person, "POST", path, { question: "which?", options: ["tea", "cake"] }, 201);
    const counts = async (person) => {
      const { poll } = await asks(person, "GET", `/api/posts/${post}`);
      return [...poll.options.map(({ count }) => count), poll.totalVotes];
    };
    const [tea, cake] = (await asks(one.person, "GET", `/api/posts/${post}`)).poll.options;
    await asks(one.person, "PUT", path, { optionId: tea.id });
    await asks(two.person, "PUT", path, { optionId: cake.id });
    assert.deepEqual(await counts(one.person), [1, 1, 2]);
    await ban(two.id);
    assert.deepEqual(await counts(one.person), [1, 0, 1], "a banned member still decides");

    // A new admin first sets up two-step sign-in, everywhere.
    await changeRows(["UPDATE users SET role = 'moderator' WHERE id = ?", one.id]);
    try {
      const close = ["PATCH", path, { closed: true }];
      const news = ["POST", "/api/posts", { body: unique("news from a new admin"), board: "updates" }];
      for (const call of [close, news]) assert.equal((await asks(one.person, ...call, 403)).code, "staff_2fa_required", call[1]);
      assert.equal((await asks(author.person, "GET", `/api/posts/${post}`)).poll.closed, false);
      await turnOnTwoSteps(one.person);
      await asks(one.person, ...close);
      assert.equal((await asks(author.person, "GET", `/api/posts/${post}`)).poll.closed, true);
      await asks(one.person, ...news, 201);
    } finally {
      await changeRows(["UPDATE users SET role = 'member' WHERE id = ?", one.id]);
    }
  });
});

test("locks and slow mode: nothing to undo is a no, and a reply too soon says how long to wait", async () => {
  const [member, admin] = [await newMember("pastslow"), await openAdmin()];
  await withPeople("past-gates", [member.person, admin], async () => {
    const post = await postAs(member.person, unique("slowly"));
    const gate = (name) => `/api/admin/threads/${post}/${name}`;
    await isTold(admin, 409, "this post isn't locked.", "DELETE", gate("lock"));
    await isTold(admin, 409, "slow mode isn't on for this post.", "DELETE", gate("slowmode"));
    await asks(admin, "PUT", gate("slowmode"), { seconds: 300 });
    await replyAs(member.person, post, unique("the first"));
    member.person.allow({ method: "POST", path: new RegExp(`^/api/posts/${post}/replies$`), status: 429 });
    const wait = await member.person.page.evaluate(async (address) => {
      const { csrfToken } = await (await fetch("/api/session")).json();
      const answer = await fetch(address, { method: "POST", headers: { "content-type": "application/json", "x-csrf-token": csrfToken }, body: '{"body":"too soon"}' });
      return [answer.status, answer.headers.get("retry-after")];
    }, `/api/posts/${post}/replies`);
    assert.deepEqual(wait, [429, "300"]);
    await asks(admin, "DELETE", gate("slowmode"));
    await replyAs(member.person, post, unique("right away"));
  });
});

test("the bell keeps covers on, and forgets a friend you no longer have", async () => {
  const [me, other, friend] = [await newMember("pastbell"), await newMember("pastringer"), await newMember("pastfriend")];
  await withPeople("past-bell", [me.person, other.person, friend.person], async () => {
    const post = await postAs(me.person, unique("tell me"));
    await replyAs(other.person, post, "it was ||the gardener|| all along");
    const label = `Your friend ${friend.username} joined using your invite link`;
    await changeRows(["INSERT INTO notifications (user_id, created_at, label) VALUES (?, ?, ?)", me.id, now(), label]);
    const heard = async () => (await asks(me.person, "GET", "/api/me/notifications")).notifications;
    const [invited, answered] = await heard();
    assert.equal(invited.label, label);
    assert.match(answered.postPreview, /^it was .+ all along$/);
    assert.ok(!answered.postPreview.includes("gardener"), answered.postPreview);
    await asks(me.person, "POST", `/api/users/${friend.id}/block`);
    assert.deepEqual((await heard()).map(({ label: said }) => said), [null], "somebody you blocked");
    assert.equal((await asks(me.person, "GET", "/api/session")).unreadNotifications, 1);
    await asks(me.person, "DELETE", `/api/users/${friend.id}/block`);
    await ban(friend.id);
    assert.deepEqual((await heard()).map(({ label: said }) => said), [null], "somebody banned");
  });
});

test("a picture on either list of removed ones isn't handed out any more, and a library copy is only read", async () => {
  const [me, admin] = [await newMember("pastpicture"), await openAdmin()];
  await withPeople("past-pictures", [me.person, admin], async () => {
    const pictures = [];
    for (const list of ["ncii_hashes", "revoked_attachment_hashes"]) {
      const { status, data } = await sendsFile(me.person, "/api/posts", "images", uniquePicture(), "POST", { body: unique("a picture"), board: "general" });
      assert.equal(status, 201, JSON.stringify(data));
      const [{ id }] = (await asks(me.person, "GET", `/api/posts/${data.id}`)).attachments;
      await asks(admin, "POST", `/api/admin/attachments/${id}/approve`);
      pictures.push([list, id, data.id]);
    }
    const statusOf = async (id) => (await firstAnswer(`${BASE_URL}/api/attachments/${id}`)).status;
    for (const [list, id] of pictures) {
      assert.equal(await statusOf(id), 200);
      const when = list === "ncii_hashes" ? "created_at" : "revoked_at";
      await changeRows([`INSERT INTO ${list} (hash, ${when}) SELECT hash, ? FROM attachments WHERE id = ?`, now(), id]);
      assert.equal(await statusOf(id), 404, `on ${list}`);
    }
    // A post whose picture is gone would be on everybody's front page.
    for (const [, , post] of pictures) await asks(me.person, "DELETE", `/api/posts/${post}`);
    for (const method of ["PUT", "HEAD", "POST"]) {
      const { status, headers } = await firstAnswer(`${BASE_URL}/cdn-copy/npm/left-pad@1.0.0/index.js`, { method });
      assert.equal(status, 405, method);
      assert.match(headers["content-type"], /^text\/plain/, method);
    }
  });
});
