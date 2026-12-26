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

// Private messages: chats between two members, groups, and their pictures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchExcerpt } from "../api/dm-search.js";
import { ANN, BANNED, BLOCKED, BOB, NOW, forum, justBefore } from "./helpers/forum.js";
import { png } from "./helpers/png.js";

/** The forum's own chat is off unless the server says so. */
async function chatty() {
  const place = await forum();
  place.env.LEGACY_FORUM_CHAT = "on";
  return place;
}

const picture = (bytes = png({ text: "taken at home" })) => {
  const form = new FormData();
  form.set("image", new Blob([bytes]));
  return form;
};
const count = (run, table) => run(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;

function makeKid(run, userId) {
  const needed = run("SELECT name, type FROM pragma_table_info('kid_accounts') WHERE \"notnull\" = 1 AND dflt_value IS NULL");
  const row = { ...Object.fromEntries(needed.map(({ name, type }) => [name, type === "INTEGER" ? 1 : "x"])), user_id: userId, status: "live", dms_allowed: 1 };
  run(`INSERT INTO kid_accounts (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => "?")})`, ...Object.values(row));
}

async function annAndBob() {
  const place = await chatty();
  const { body } = await place.ann("dm/threads", "POST", { username: " BOB " });
  return { ...place, chat: `dm/threads/${body.id}` };
}

async function annsGroup() {
  const place = await chatty();
  const { body } = await place.ann("dm/groups", "POST", { name: "club", usernames: ["bob", "mia"] });
  return { ...place, group: `dm/groups/${body.id}` };
}

test("private messages are a 404 while the forum's own chat is off", async () => {
  const { ann } = await forum();
  assert.equal((await ann("dm/threads")).status, 404);
});

test("two members share one chat, and only they can open it", async () => {
  const { chat, run, guest, ann, bob, admin, owner } = await annAndBob();
  assert.equal((await bob("dm/threads", "POST", { userId: ANN })).body.id, Number(chat.split("/")[2]));
  assert.equal(count(run, "dm_threads"), 1);
  const sent = await ann(chat, "POST", { body: " hi bob " });
  assert.deepEqual([sent.status, sent.body.message.body, sent.body.message.mine], [201, "hi bob", true]);

  const seen = (await bob(chat)).body;
  assert.deepEqual([seen.other.username, seen.unread, seen.messages.map((m) => [m.body, m.mine])], ["Ann", 1, [["hi bob", false]]]);
  assert.equal((await guest(chat)).status, 401);
  for (const other of [admin, owner]) {
    for (const [path, method, body] of [
      [chat], [chat, "POST", { body: "hello" }], [`${chat}/read`, "POST"], [`${chat}/search?q=hi`], [`${chat}/images`, "POST", picture()],
    ]) {
      const answer = await other(path, method, body);
      assert.deepEqual([answer.status, answer.body.code], [404, "conversation_missing"], `${method} ${path}`);
    }
  }
  assert.equal(count(run, "dm_messages"), 1);
});

test("a chat needs somebody to talk to", async () => {
  const { ann, run } = await chatty();
  const open = async (body) => (await ann("dm/threads", "POST", body)).status;
  assert.deepEqual(await Promise.all([{}, { username: "nobody" }, { userId: 99 }, { userId: ANN }, { userId: BLOCKED }].map(open)), [400, 400, 400, 400, 403]);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, 1)", ANN);
  assert.equal(await open({ userId: BOB }), 403);
  assert.equal(count(run, "dm_threads"), 0);
});

test("unread counts leave out what the reader can't see, until they can again", async () => {
  const { chat, run, ann, bob } = await annAndBob();
  for (const body of ["one", "two", "three"]) await ann(chat, "POST", { body });
  const unread = async () => {
    const { dmUnread, threads } = (await bob("dm/threads")).body;
    return [dmUnread, threads[0].unread, threads[0].lastMessagePreview, (await bob(chat)).body.messages.length];
  };
  assert.deepEqual(await unread(), [3, 3, "three", 3]);
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)", ANN, BOB);
  assert.deepEqual(await unread(), [0, 0, "", 0]);
  assert.equal((await bob(chat, "POST", { body: "hey" })).status, 403);
  run("UPDATE blocks SET blocker_id = 1 WHERE blocker_id = ? AND blocked_id = ?", ANN, BOB);
  assert.deepEqual(await unread(), [3, 3, "three", 3]);
  await bob(`${chat}/read`, "POST");
  assert.deepEqual(await unread(), [0, 0, "three", 3]);
});

test("a long chat comes fifty messages at a time", async () => {
  const { chat, run, ann } = await annAndBob();
  for (let n = 1; n <= 70; n += 1) run("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (1, ?, ?, ?)", BOB, `m${n}`, NOW + n);
  const newest = (await ann(chat)).body.messages;
  assert.deepEqual([newest.length, newest[0].body], [50, "m70"]);
  const older = (await ann(`${chat}?after=${newest.at(-1).id}`)).body.messages;
  assert.deepEqual([older.length, older.at(-1).body], [20, "m1"]);
});

test("members cut off at a thousand characters, and nobody can type a picture", async () => {
  const { chat, ann } = await annAndBob();
  assert.equal((await ann(chat, "POST", { body: "x".repeat(1500) })).body.message.body.length, 1000);
  assert.equal((await ann(chat, "POST", { body: "  " })).body.code, "write_something");
  assert.equal((await ann(chat, "POST", { body: `[img:${crypto.randomUUID()}]` })).status, 400);
});

test("each of the two has one reaction to a message", async () => {
  const { chat, run, ann, bob, admin } = await annAndBob();
  const { id } = (await ann(chat, "POST", { body: "hi" })).body.message;
  const reaction = `dm/messages/${id}/reaction`;
  assert.deepEqual((await bob(reaction, "PUT", { value: "like" })).body, { ok: true, mine: "like" });
  await bob(reaction, "PUT", { value: "dislike" });
  await ann(reaction, "PUT", { value: "like" });
  const shown = async (asker) => (await asker(chat)).body.messages[0].reactions;
  assert.deepEqual(await shown(ann), { like: 1, dislike: 1, mine: "like" });
  assert.equal((await bob(reaction, "PUT", { value: "love" })).status, 400);
  assert.equal((await admin(reaction, "PUT", { value: "like" })).status, 404);
  assert.equal((await bob(reaction)).status, 405);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', 1, 1)", BOB);
  assert.deepEqual(await shown(ann), { like: 1, dislike: 0, mine: "like" });
  assert.deepEqual((await ann(reaction, "DELETE")).body, { ok: true, mine: null });
  assert.equal((await shown(ann)).mine, null);
});

test("whoever makes a group picks its members", async () => {
  const { group, run, ann, bob, admin, blocked } = await annsGroup();
  assert.deepEqual((await bob(group)).body.members.map((member) => member.username), ["Ann", "Bob", "Mia"]);
  assert.deepEqual([(await ann(group)).body.canManage, (await bob(group)).body.canManage], [true, false]);
  assert.equal((await blocked(group)).status, 404);
  const add = (asker, username) => asker(`${group}/members`, "POST", { username });
  assert.equal((await add(bob, "olu")).status, 403);
  assert.deepEqual([(await add(ann, "bob")).status, (await add(ann, "ban")).status, (await add(ann, "blo")).status], [400, 400, 403]);
  assert.equal((await add(ann, "olu")).body.member.role, "owner");
  assert.deepEqual((await ann(group, "PATCH", { name: "chess" })).body, { ok: true, name: "chess" });
  assert.equal((await bob(group, "PATCH", { name: "mine" })).status, 403);

  assert.equal((await ann(`${group}/members/${BOB}`, "DELETE")).status, 200);
  assert.equal((await bob(group)).status, 404);
  assert.equal((await ann(`${group}/members/${ANN}`, "DELETE")).status, 400);
  await ann(group, "POST", { body: "bye" });
  for (const asker of [ann, admin]) await asker(`${group}/leave`, "POST");
  assert.equal(count(run, "dm_group_messages"), 1);
});

test("the last one out takes the group along", async () => {
  const { group, run, ann, bob, admin } = await annsGroup();
  await ann(group, "POST", { body: "hello" });
  await ann(`${group}/images`, "POST", picture());
  for (const asker of [ann, bob]) await asker(`${group}/leave`, "POST");
  assert.equal(count(run, "dm_groups"), 1);
  await admin(`${group}/leave`, "POST");
  assert.deepEqual(["dm_groups", "dm_group_messages", "dm_images", "dm_image_chunks"].map((table) => count(run, table)), [0, 0, 0, 0]);
});

test("a group is made whole or not at all", async () => {
  const { env, run, ann } = await chatty();
  const make = async (usernames, name = "x") => (await ann("dm/groups", "POST", { name, usernames })).status;
  assert.deepEqual(await Promise.all([[], ["ann"], ["nobody"], ["bob", "ban"], ["bob", "blo"]].map((names) => make(names))), [400, 400, 400, 400, 403]);
  assert.equal(await make(["bob"], "n".repeat(61)), 400);
  // Bob's account goes away while the group is being made.
  justBefore(env, "INSERT INTO dm_groups", () => run("DELETE FROM users WHERE id = ?", BOB));
  assert.equal(await make(["bob", "BOB", "mia"]), 201);
  assert.deepEqual(run("SELECT user_id FROM dm_group_members ORDER BY user_id").map((row) => row.user_id), [2, ANN]);
});

test("a group holds ten", async () => {
  const { group, run, ann } = await annsGroup();
  for (let id = 20; id < 28; id += 1) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', 1)", id, `u${id}`, `u${id}`);
  }
  const statuses = [];
  for (let id = 20; id < 28; id += 1) statuses.push((await ann(`${group}/members`, "POST", { username: `u${id}` })).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 200, 400]);
});

test("group messages count as unread for everyone else, and groups come in pages", async () => {
  const { group, run, ann, bob } = await annsGroup();
  await ann(group, "POST", { body: "hi all" });
  const first = (await bob("dm/threads")).body;
  assert.deepEqual([first.dmUnread, first.groups[0].unread, first.groupsCursor], [1, 1, null]);
  assert.equal((await ann("dm/threads")).body.dmUnread, 0);
  await bob(`${group}/read`, "POST");
  assert.equal((await bob(group)).body.unread, 0);

  for (let id = 101; id <= 160; id += 1) {
    run("INSERT INTO dm_groups (id, creator_id, name, created_at) VALUES (?, 1, 'g', ?)", id, NOW - (id % 3));
    run("INSERT INTO dm_group_members (group_id, user_id, joined_at) VALUES (?, ?, 1)", id, BOB);
  }
  const page = (await bob("dm/threads")).body;
  const rest = (await bob(`dm/threads?before=${page.groupsCursor}`)).body;
  assert.deepEqual([page.groups.length, rest.groups.length, rest.groupsCursor], [50, 11, null]);
  assert.equal(new Set([...page.groups, ...rest.groups].map((row) => row.id)).size, 61);
  assert.equal((await bob("dm/threads?before=x")).status, 400);
});

test("only the people in a conversation can open its pictures", async () => {
  const { chat, run, guest, ann, bob, admin } = await annAndBob();
  const sent = await ann(`${chat}/images`, "POST", picture());
  assert.equal(sent.status, 201);
  const path = `dm/images/${sent.body.message.body.slice(5, -1)}`;
  const see = async () => Promise.all([ann, bob, admin, guest].map(async (asker) => (await asker(path)).status));
  assert.deepEqual(await see(), [200, 200, 404, 401]);
  const served = await bob(path);
  assert.equal(served.headers.get("Cache-Control"), "private, no-store");
  assert.doesNotMatch(Buffer.from(served.body).toString("latin1"), /taken at home/);
  assert.equal((await bob("dm/threads")).body.dmUnread, 1);
  assert.equal((await bob(path, "DELETE")).status, 405);

  run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) SELECT hash, 1, 1 FROM dm_images");
  assert.deepEqual(await see(), [404, 404, 404, 401]);
  assert.equal((await bob(`${chat}/images`, "POST", picture())).status, 400);
  assert.equal((await ann(`${chat}/images`, "POST", picture(new TextEncoder().encode("<svg/>")))).status, 400);
  assert.equal(count(run, "dm_messages"), 1);
});

test("somebody who left a group can't open its pictures any more", async () => {
  const { group, ann, bob } = await annsGroup();
  const { body } = (await ann(`${group}/images`, "POST", picture())).body.message;
  const path = `dm/images/${body.slice(5, -1)}`;
  assert.equal((await bob(path)).status, 200);
  await bob(`${group}/leave`, "POST");
  assert.equal((await bob(path)).status, 404);
});

test("a kid account's grown-up decides about private messages", async () => {
  const { chat, run, ann, bob } = await annAndBob();
  makeKid(run, BOB);
  assert.equal((await bob(chat, "POST", { body: "hi" })).status, 201);
  assert.equal((await bob(chat, "POST", { body: "call 555 123 4567" })).status, 400);
  assert.equal((await bob(`${chat}/images`, "POST", picture())).status, 403);
  run("UPDATE kid_accounts SET dms_allowed = 0");
  assert.match((await bob(chat, "POST", { body: "hi" })).body.error, /direct messages are off/);
  assert.match((await ann(chat, "POST", { body: "hi" })).body.error, /can't get direct messages/);
  assert.match((await ann("dm/groups", "POST", { usernames: ["bob"] })).body.error, /can't get direct messages/);
  for (const asker of [ann, bob]) assert.equal((await asker("dm/messages/1/reaction", "PUT", { value: "like" })).status, 403);
  assert.equal((await bob("dm/messages/1/reaction", "DELETE")).status, 200);
});

test("a kid account's group names follow the same rules as its messages", async () => {
  const { run, ann, bob } = await annAndBob();
  makeKid(run, BOB);
  assert.equal((await bob("dm/groups", "POST", { name: "call 555 123 4567", usernames: ["ann"] })).status, 400);
  const { body } = await bob("dm/groups", "POST", { name: "club", usernames: ["ann"] });
  const rename = async (name) => (await bob(`dm/groups/${body.id}`, "PATCH", { name })).status;
  assert.deepEqual([await rename("me@example.com"), await rename("chess")], [400, 200]);
  run("UPDATE kid_accounts SET dms_allowed = 0");
  assert.equal(await rename("games"), 403);
  assert.equal((await ann("dm/threads")).body.groups[0].name, "chess");
});

test("deleting a message takes its picture and its unread mark along", async () => {
  const { chat, run, ann, bob } = await annAndBob();
  const say = async (asker, body) => (await asker(chat, "POST", { body })).body.message.id;
  const unread = async () => (await bob("dm/threads")).body.dmUnread;
  const old = await say(ann, "read already");
  await bob(`${chat}/read`, "POST");
  const own = await say(bob, "mine");
  const { id, body } = (await ann(`${chat}/images`, "POST", picture())).body.message;
  const newest = await say(ann, "unread");
  const path = `dm/images/${body.slice(5, -1)}`;
  const remove = async (asker, which) => (await asker(`dm-messages/${which}`, "DELETE")).status;
  assert.deepEqual([await unread(), await remove(bob, id), (await bob(path)).status], [2, 404, 200]);
  assert.deepEqual([await remove(ann, old), await unread()], [200, 2]);
  assert.deepEqual([await remove(bob, own), await unread()], [200, 2]);
  assert.deepEqual([await remove(ann, id), await unread(), (await bob(path)).status, (await ann(path)).status], [200, 1, 404, 404]);
  assert.deepEqual([count(run, "dm_images"), count(run, "dm_image_chunks")], [0, 0]);
  assert.equal(await remove(ann, newest), 200);
  assert.equal(run("SELECT unread_a + unread_b AS n FROM dm_threads")[0].n, 0);
});

test("a picture without its message can't be opened, and words can't delete one", async () => {
  const { chat, run, ann, bob } = await annAndBob();
  const { id, body } = (await ann(`${chat}/images`, "POST", picture())).body.message;
  const words = (await ann(chat, "POST", { body: `look:${body.slice(5, -1)}` })).body.message.id;
  assert.equal((await ann(`dm-messages/${words}`, "DELETE")).status, 200);
  const see = async () => (await bob(`dm/images/${body.slice(5, -1)}`)).status;
  assert.equal(await see(), 200);
  run("UPDATE dm_messages SET body = 'gone' WHERE id = ?", id);
  assert.equal(await see(), 404);
});

test("somebody taken out of a group while sending sends nothing", async () => {
  const { group, env, run, ann, bob } = await annsGroup();
  for (const [path, body] of [[group, { body: "hi" }], [`${group}/images`, picture()]]) {
    justBefore(env, "INSERT INTO dm_group_messages", () => ann(`${group}/members/${BOB}`, "DELETE"));
    const answer = await bob(path, "POST", body);
    assert.deepEqual([answer.status, answer.body.code], [404, "conversation_missing"]);
    assert.deepEqual(["dm_group_messages", "dm_images", "dm_image_chunks"].map((table) => count(run, table)), [0, 0, 0]);
    assert.equal(run("SELECT SUM(unread) AS n FROM dm_group_members")[0].n, 0);
    assert.equal((await ann(`${group}/members`, "POST", { username: "bob" })).status, 200);
  }
});

test("adding somebody twice at once adds them once", async () => {
  const { group, run, ann } = await annsGroup();
  await ann(`${group}/members/${BOB}`, "DELETE");
  const add = () => ann(`${group}/members`, "POST", { username: "bob" });
  const answers = await Promise.all([add(), add()]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 400]);
  assert.match(answers.find(({ status }) => status === 400).body.error, /already in this group/);
  assert.equal(count(run, "dm_group_members"), 3);
});

test("search finds words, not patterns, and never opens a spoiler", async () => {
  const { chat, ann, bob } = await annAndBob();
  for (const body of ["100% sure", "100 more", `||hidden|| ${"long ".repeat(40)}`]) await ann(chat, "POST", { body });
  const find = async (words) => (await bob(`${chat}/search?q=${encodeURIComponent(words)}`)).body.results;
  assert.deepEqual((await find("0%")).map((hit) => hit.maskedExcerpt), ["100% sure"]);
  assert.equal((await find("100")).length, 2);
  assert.equal((await find("LONG ".repeat(19))).length, 1);
  const [hit] = await find("hidden");
  assert.doesNotMatch(hit.maskedExcerpt, /hidden/);
  assert.equal((await bob(`${chat}/search?q=x`)).status, 400);
  const smile = "\u{1F600}";
  const cut = matchExcerpt(smile.repeat(80) + " find me " + smile.repeat(80), "find me");
  assert.ok(cut.isWellFormed() && cut.includes("find me") && cut.startsWith("…") && cut.endsWith("…"));
});

test("one open report per member and chat, for staff to settle", async () => {
  const { chat, ann, bob, admin, blocked } = await annAndBob();
  const report = (asker, reason = "being mean") => asker(`${chat}/reports`, "POST", { reason });
  assert.deepEqual([(await report(ann)).status, (await report(ann)).status, (await report(blocked)).status, (await report(bob, "")).status], [201, 409, 403, 400]);
  assert.equal((await bob("admin/dm-reports")).status, 403);
  const [open] = (await admin("admin/dm-reports")).body.dmReports;
  assert.deepEqual([open.reporter, open.other, open.reason], ["Ann", "Bob", "being mean"]);
  const resolve = async () => (await admin(`admin/dm-reports/${open.id}/resolve`, "POST")).status;
  assert.deepEqual([await resolve(), await resolve()], [200, 404]);
  assert.equal((await report(ann)).status, 201);
});

test("a banned member's messages go and come back with the ban", async () => {
  const { run, ann } = await chatty();
  run("INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (7, ?, ?, 1)", ANN, BANNED);
  run("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (7, ?, 'old', 1)", BANNED);
  assert.equal((await ann("dm/threads/7")).body.messages.length, 0);
  run("UPDATE bans SET revoked_at = 1");
  assert.equal((await ann("dm/threads/7")).body.messages[0].body, "old");
});
