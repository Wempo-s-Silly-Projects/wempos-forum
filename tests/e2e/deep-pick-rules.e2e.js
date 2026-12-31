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
// Small rules of the server that nothing else on the forum shows: what an
// answer says when it's a no, what a list leaves out, and what staff read back.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { PASSWORD, Person, closeBrowser } from "./browser.js";
import { addGif, putPosts } from "./deep-read-kit.js";
import { firstScreen } from "./deep-server1-kit.js";
import { outside } from "./deep-server2-kit.js";
import { DAY, asks, bells, isTold, look, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually, postAs, replyAs, uniquePicture } from "./kit.js";
import { OWNER } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const HOUR_AGO = 3600;

/** The month and year somebody was born in who turned `years` two months ago. */
function bornAgo(years) {
  const day = new Date();
  day.setUTCDate(1);
  day.setUTCMonth(day.getUTCMonth() - 2);
  return { birthYear: day.getUTCFullYear() - years, birthMonth: day.getUTCMonth() + 1 };
}

test("the age groups start on the birthday: 15, 16, 17 and 18 end up where they belong", async () => {
  const guest = await Person.open("age-groups");
  await withPeople("age-groups", [guest], async () => {
    for (const [years, group] of [[15, "13-15"], [16, "16-17"], [17, "16-17"], [18, "18+"]]) {
      const username = unique(`aged${years}`);
      await guest.page.context().clearCookies();
      await asks(guest, "POST", "/api/auth/register", {
        username, password: PASSWORD, age: bornAgo(years), consent: { country: "CA", agree: true },
      }, 201);
      const [facts] = await look("SELECT f.age_bracket AS age FROM member_facts f JOIN users u ON u.id = f.user_id WHERE u.username = ?", username);
      assert.equal(facts?.age, group, `turned ${years} two months ago`);
    }
  });
});

test("counts leave out who you blocked, a preview counts its own answers, and a card says the same as the post", async () => {
  const [me, friend, blocked] = [await newMember("counting"), await newMember("counted"), await newMember("uncounted")];
  await withPeople("reply-counts", [me.person, friend.person, blocked.person], async () => {
    const age = HOUR_AGO;
    const [thread] = await putPosts([{ by: me.id, body: unique("counted post"), age }]);
    const [seen, hidden] = await putPosts([
      { by: friend.id, body: "a reply", under: thread, age: age - 1 }, { by: blocked.id, body: "not for you", under: thread, age: age - 2 },
    ]);
    await putPosts([{ by: me.id, body: "an answer to the reply", under: seen, age: age - 3 }, { by: me.id, body: "another one", under: seen, age: age - 4 }, { by: friend.id, body: "to the one you don't see", under: hidden, age: age - 5 }]);
    const cardFor = async (person) => {
      const { posts } = await asks(person, "GET", `/api/posts?author=${me.username}`);
      const card = posts.find(({ id }) => id === thread) ?? (await asks(person, "GET", "/api/posts?sort=new")).posts.find(({ id }) => id === thread);
      return { replies: card.replyCount, latest: card.latestReplies.map(({ id, subReplyCount }) => [id, subReplyCount]) };
    };
    assert.deepEqual(await cardFor(me.person), { replies: 5, latest: [[hidden, 1], [seen, 2]] });
    await asks(me.person, "POST", `/api/users/${blocked.id}/block`);
    assert.deepEqual(await cardFor(me.person), { replies: 3, latest: [[seen, 2]] }, "with the block");
  });
});

test("a muted kind of notification stays quiet, only for who muted it", async () => {
  const [author, loud, quiet] = [await newMember("subauthor"), await newMember("subloud"), await newMember("subquiet")];
  await withPeople("muted-kind", [author.person, loud.person, quiet.person], async () => {
    const post = await postAs(author.person, unique("follow me"));
    for (const { person } of [loud, quiet]) await asks(person, "POST", `/api/posts/${post}/subscribe`);
    await asks(quiet.person, "PUT", "/api/me/notification-prefs", { muted: ["subscription"] });
    const answer = await replyAs(author.person, post, "news for everybody");
    const told = async (id) => Number((await look("SELECT COUNT(*) AS times FROM notifications WHERE user_id = ? AND reply_id = ?", id, answer))[0].times);
    assert.deepEqual([await told(loud.id), await told(quiet.id)], [1, 0]);
    assert.equal(await bells(quiet.id, "%"), 0, "nothing else either");
  });
});

test("a wrong page mark, a wrong name and somebody else's folder get a no that says so", async () => {
  const [me, other] = [await newMember("wrongs"), await newMember("wronged")];
  await withPeople("small-noes", [me.person, other.person], async () => {
    for (const order of ["", "sort=new&", "board=suggestions&"]) await isTold(me.person, 400, "that page link is broken. go back and try again.", "GET", `/api/posts?${order}before=nonsense`);
    await isTold(me.person, 404, "couldn't find that member.", "GET", `/api/users/${"x".repeat(65)}`);
    const { folder } = await asks(other.person, "POST", "/api/me/bookmark-folders", { name: "theirs" }, 201);
    for (const [method, more] of [["DELETE", ""], ["PATCH", ""], ["GET", "/items"]]) {
      await asks(me.person, method, `/api/me/bookmark-folders/${folder.id}${more}`, { name: "mine now" }, 404);
    }
    assert.deepEqual((await asks(other.person, "GET", "/api/me/bookmark-folders")).folders.map(({ name }) => name), ["theirs"]);
  });
});

test("a copy kept for reading offline goes when the post is hidden, and its replies with it", async () => {
  const [author, reader] = [await newMember("keptby"), await newMember("keptfor")];
  await withPeople("kept-copies", [author.person, reader.person], async () => {
    const [open, gone] = await putPosts([{ by: author.id, body: "still here" }, { by: author.id, body: "not anymore", hidden: true }]);
    const [reply, lost] = await putPosts([{ by: author.id, body: "one", under: open }, { by: author.id, body: "two", under: gone }]);
    const { threads } = await asks(reader.person, "POST", "/api/posts/still-visible", { threads: [{ id: open, replies: [reply, lost] }, { id: gone, replies: [lost] }] });
    assert.deepEqual(threads, [{ id: open, visible: true, replies: [reply] }, { id: gone, visible: false, replies: [] }]);
  });
});

test("the download of your data has your settings in it, and the sitemap leads to your post", async () => {
  const me = await newMember("exporting");
  await withPeople("export-settings", [me.person], async () => {
    const { settings } = await asks(me.person, "GET", "/api/me/export");
    assert.equal(settings.twoFactorEnabled, false);
    assert.equal(settings.twoFactorAlgorithm, null);
    assert.ok(Object.keys(settings).length > 3, `only ${Object.keys(settings)}`);
    const post = await postAs(me.person, unique("on the map"));
    const { status, text } = await outside(`/sitemap.xml?fresh=${post}`);
    assert.equal(status, 200);
    const places = [...text.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, place]) => new URL(place).pathname);
    assert.ok(places.some((place) => /^\/posts\/\d+$/.test(place)), "posts are on it");
    assert.deepEqual(places.filter((place) => !/^\/(?:c\/[a-z-]+|posts\/\d+)?$/.test(place)), [], "only addresses that exist");
  });
});

test("staff: your own notes are for others, no moving into the news, and a second responder is an adult", async () => {
  const [member, admin, owner] = [await newMember("youngadmin"), await openAdmin(), await openOwner()];
  await withPeople("staff-noes", [member.person, admin, owner], async () => {
    const { user } = await asks(admin, "GET", "/api/session");
    await isTold(admin, 403, "only admins can do that.", "GET", `/api/admin/members/${user.id}/notes`);
    await isTold(admin, 403, "only admins can do that.", "DELETE", `/api/admin/members/${user.id}/notes/1`);
    const post = await postAs(member.person, unique("stay here"));
    await isTold(admin, 400, "posts can't be moved into admin-only boards.", "POST", "/api/admin/move-board", { postId: post, board: "updates" });
    assert.equal((await asks(member.person, "GET", `/api/posts/${post}`)).board, "general");
    await changeRows(["UPDATE users SET role = 'moderator' WHERE id = ?", member.id], ["UPDATE member_facts SET age_bracket = '16-17' WHERE user_id = ?", member.id]);
    try {
      await isTold(owner, 400, "second responders have to be 18 or older", "POST", "/api/admin/removal-responders", { username: member.username });
      assert.deepEqual(await look("SELECT user_id FROM removal_responders WHERE user_id = ?", member.id), []);
    } finally {
      await changeRows(["UPDATE users SET role = 'member' WHERE id = ?", member.id], ["DELETE FROM removal_responders WHERE user_id = ?", member.id]);
    }
  });
});

test("staff read back what happened: who did it, from what to what, and until when", async () => {
  const [member, reporter, admin] = [await newMember("history"), await newMember("historian"), await openAdmin()];
  await withPeople("staff-history", [member.person, reporter.person, admin], async () => {
    const post = await postAs(member.person, unique("hide this"));
    await asks(reporter.person, "POST", `/api/posts/${post}/reports`, { reason: unique("bad") }, 201);
    await asks(admin, "POST", "/api/admin/cases", {
      username: member.username, outcome: "removal", removeContent: true, staffNote: "seen before",
      infractions: [{ reason: "spam", severity: "light", contentKind: "post", contentId: post }],
    }, 201);
    const [report] = await look("SELECT status, resolved_by AS judge FROM reports WHERE post_id = ?", post);
    assert.equal(report.status, "actioned", "what became of the report");
    const { cases } = await asks(admin, "GET", `/api/admin/users/${member.id}/moderation`);
    assert.equal(cases.length, 1);
    assert.equal(cases[0].staffNote, "seen before", "staff see their own notes");
    const [opened] = cases[0].events;
    assert.deepEqual([opened.action, opened.actor, opened.before], ["open", "admin_c", null]);
    assert.equal(opened.after?.outcome, "removal", "what it became");
    assert.equal(opened.after?.status, "active");

    const expiresAt = now() + 2 * DAY;
    await asks(admin, "POST", `/api/admin/users/${member.id}/bans`, { reason: "two days off", expiresAt }, 201);
    const row = (await asks(admin, "GET", "/api/admin/hidden")).hidden.find(({ id }) => id === post);
    assert.equal(row?.banReason, "two days off");
    assert.equal(Date.parse(row.banExpiresAt), expiresAt * 1000, "until when");
  });
});

test("the same post sent twice at the same moment is there once, and both get its number", async () => {
  const me = await newMember("twice");
  await withPeople("sent-twice", [me.person], async () => {
    const answers = await me.person.page.evaluate(async ([body, key]) => {
      const { csrfToken } = await (await fetch("/api/session")).json();
      const headers = { "content-type": "application/json", "x-csrf-token": csrfToken, "Idempotency-Key": key };
      const send = async () => {
        const answer = await fetch("/api/posts", { method: "POST", headers, body: JSON.stringify({ body, board: "general" }) });
        return { status: answer.status, id: (await answer.json()).id };
      };
      return Promise.all(Array.from({ length: 5 }, send));
    }, [unique("both at once"), `${unique("same")}_1234567890`]);
    assert.ok(answers.every(({ status }) => status < 300), JSON.stringify(answers));
    assert.equal(new Set(answers.map(({ id }) => id)).size, 1, JSON.stringify(answers));
  });
});

test("a GIF that was taken down can't be approved, and a copy of the pepper is written down", async () => {
  const [member, admin, owner] = [await newMember("badgif"), await openAdmin(), await openOwner()];
  await withPeople("gif-and-pepper", [member.person, admin, owner], async () => {
    const id = await addGif(member.person, uniquePicture("bad.gif"));
    const [{ hash }] = await look("SELECT hash FROM gifs WHERE id = ?", id);
    await changeRows(["INSERT INTO ncii_hashes (hash, created_at) VALUES (?, ?)", hash, now()]);
    await asks(admin, "POST", `/api/admin/gifs/${id}/approve`, {}, 409);
    assert.deepEqual(await look("SELECT status FROM gifs WHERE id = ?", id), [{ status: "pending" }]);
    const copies = () => look("SELECT s.id FROM staff_actions s JOIN users u ON u.id = s.actor_id WHERE u.username = ? AND s.path = '/api/owner/pepper-copy'", OWNER);
    const before = (await copies()).length;
    await asks(owner, "GET", "/api/owner/pepper-copy");
    await eventually("the copy stands in the staff log", async () => (await copies()).length === before + 1);
  });
});

test("the first screen of a folder has what's in it, and a list of watched words does nothing while that part is off", async () => {
  const me = await newMember("folders");
  const word = `picked${Math.random().toString(36).replace(/[^a-z]/g, "")}`;
  await withPeople("pick-folder", [me.person], async () => {
    const body = unique("kept in a folder");
    const [post] = await putPosts([{ by: me.id, body }]);
    const { folder } = await asks(me.person, "POST", "/api/me/bookmark-folders", { name: "Later" }, 201);
    await asks(me.person, "PUT", `/api/posts/${post}/bookmark`);
    await asks(me.person, "PUT", `/api/me/bookmark-folders/${folder.id}/items/${post}`);
    const { found: [cards] } = await firstScreen(me.person, `/bookmarks?folder=${folder.id}`, [".post-list > .post-card"]);
    assert.deepEqual(cards.map(({ text }) => text.includes(body)), [true]);
    try {
      await changeRows(["INSERT INTO site_settings (key, value, updated_at) VALUES (?, '', ?)", `watched_word.block.${word}`, now()]);
      await postAs(me.person, `nothing wrong with ${word} here`);
    } finally {
      await changeRows(["DELETE FROM site_settings WHERE key = ?", `watched_word.block.${word}`]);
    }
  });
});

test("what programs are told: every board there is, and how to get older posts", async () => {
  const paths = JSON.parse((await outside("/openapi.json")).text).paths;
  const names = paths["/api/posts"].get.parameters.filter((one) => one.in === "query").map(({ name }) => name);
  for (const name of ["board", "before", "sort"]) assert.ok(names.includes(name), `${name} of ${names}`);
  const call = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const answer = await outside("/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify(call) });
  const list = JSON.parse(answer.text).result.tools.find(({ name }) => name === "list_board");
  const boards = list.inputSchema.properties.board.enum;
  for (const board of ["general", "help", "suggestions", "showcase"]) assert.ok(boards.includes(board), `${board} of ${boards}`);
});
