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

// The AutoMod door: who gets in, what the queue gives, and what an action may do.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { ADMIN, ANN, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const KEY = "k".repeat(24);
const AUTH = { Authorization: `Bearer ${KEY}` };
const START = "p0.l0.w0.u0.d0";

let f;
beforeEach(async () => {
  f = await forum();
  f.env.AUTOMOD_ENABLED = "true";
  f.env.AUTOMOD_KEY = KEY;
});

const queue = (query = "", headers = AUTH) => f.guest(`automod/queue${query}`, "GET", undefined, headers);
const act = async (body) => (await f.guest("automod/action", "POST", { reason: "not nice", ...body }, AUTH));
const count = (table) => f.run(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;

test("off means it isn't there; on means only the key opens it", async () => {
  assert.equal((await queue("", {})).status, 401);
  for (const wrong of [KEY, `bearer ${KEY}`, `Bearer ${KEY}x`, "Bearer "]) assert.equal((await queue("", { Authorization: wrong })).status, 401, wrong);
  assert.equal((await f.owner("automod/queue")).status, 401, "not even the owner without it");
  assert.equal((await queue()).status, 200);
  assert.equal((await f.guest("automod/nope", "GET", undefined, AUTH)).status, 404);
  f.env.AUTOMOD_ENABLED = "yes";
  assert.equal((await queue()).status, 404);
  Object.assign(f.env, { AUTOMOD_ENABLED: "true", AUTOMOD_KEY: " " });
  assert.equal((await queue()).status, 404);
});

test("without a cursor the queue starts at now", async () => {
  f.post(100, ANN);
  assert.deepEqual((await queue()).body, { items: [], cursor: "p100.l0.w0.u0.d0" });
  for (const bad of ["?after=x", "?after=p1.l1", "?limit=0", "?limit=x", `?after=${START}&limit=-1`]) assert.equal((await queue(bad)).status, 400, bad);
});

test("walking the queue gives everything members wrote once, oldest first, and nothing by staff", async () => {
  f.post(100, ANN, { at: 10 });
  f.post(101, BOB, { at: 40, parent: 100, visibility: "hidden" });
  f.post(102, ADMIN, { at: 5 });
  f.run("INSERT INTO chat_messages (id, user_id, body, created_at) VALUES (1, ?, 'hey', 20), (2, ?, 'staff', 21), (3, ?, 'later', 50)", ANN, OWNER, BOB);
  f.run("INSERT INTO wall_posts (id, owner_id, author_id, body, created_at) VALUES (1, ?, ?, 'on your wall', 30)", ANN, BOB);
  f.run("UPDATE users SET bio = 'me', banner_text = 'banner' WHERE id = ?", ANN);
  f.run("INSERT INTO automod_profile_edits (id, user_id, created_at) VALUES (1, ?, 60)", ANN);
  const seen = [];
  let cursor = START;
  for (;;) {
    const { body } = await queue(`?after=${cursor}&limit=2`);
    if (!body.items.length) break;
    seen.push(...body.items);
    cursor = body.cursor;
  }
  assert.deepEqual(seen.map(({ type, id }) => `${type} ${id}`), ["post 100", "lobby 1", "wall 1", "reply 101", "lobby 3", `profile ${ANN}`]);
  assert.deepEqual([seen[3].hidden, seen[3].parentId, seen[2].wallOwnerId, seen[5].body], [true, 100, ANN, "me\nbanner"]);
  assert.deepEqual(seen[0].author, { id: ANN, username: "Ann", role: "member" });
});

test("private messages come along only when one of the two reported them, the last 30", async () => {
  f.run("INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (1, ?, ?, 1), (2, ?, ?, 1)", ANN, BOB, ADMIN, ANN);
  for (let id = 1; id <= 35; id += 1) f.run("INSERT INTO dm_messages (id, thread_id, user_id, body, created_at) VALUES (?, 1, ?, ?, ?)", id, BOB, `m${id}`, id);
  f.run("INSERT INTO dm_messages (id, thread_id, user_id, body, created_at) VALUES (99, 2, ?, 'private', 1)", ANN);
  assert.deepEqual((await queue(`?after=${START}`)).body.items, []);
  assert.equal((await act({ type: "dm", action: "report", id: 1 })).status, 404);
  f.run("INSERT INTO dm_reports (id, thread_id, reporter_id, reason, created_at) VALUES (1, 1, ?, 'rude', 9)", ANN);
  const { body } = await queue(`?after=${START}`);
  assert.equal(body.items.length, 1);
  assert.deepEqual([body.items[0].messages.length, body.items[0].messages[0].body, body.items[0].messages.at(-1).body], [30, "m6", "m35"]);
  assert.ok(!JSON.stringify(body).includes("private"));
  assert.equal((await act({ type: "dm", action: "report", id: 1 })).status, 200);
  assert.equal((await act({ type: "dm", action: "report", id: 99 })).status, 404);
});

test("what it asks for is checked first, in words that say what's wrong", async () => {
  f.post(100, ANN);
  const cases = [
    [{ type: "nope" }, 400], [{ type: "constructor", action: "hide", id: 1 }, 400], [{ type: "post", action: "toString", id: 100 }, 400],
    [{ type: "post", action: "hide", id: "100" }, 400], [{ type: "post", action: "hide", id: 100, reason: " " }, 400],
    [{ type: "post", action: "hide", id: 100, reason: "x".repeat(481) }, 400], [{ type: "post", action: "hide", id: 999 }, 404],
    [{ type: "profile", action: "hide", id: ANN }, 400], [{ type: "profile", action: "ban", id: ANN }, 400], [{ type: "profile", action: "ban", id: ANN, ban_hours: "5" }, 400],
  ];
  for (const [body, status] of cases) assert.equal((await act(body)).status, status, JSON.stringify(body));
  assert.equal(count("mod_cases") + count("automod_actions"), 0);
});

test("never on admins or the owner", async () => {
  f.post(100, ADMIN);
  f.post(101, OWNER);
  for (const id of [100, 101]) assert.equal((await act({ type: "post", action: "hide", id })).status, 403);
  for (const id of [ADMIN, OWNER]) assert.equal((await act({ type: "profile", action: "ban", id, ban_hours: 1 })).status, 403);
  assert.equal(count("mod_cases"), 0);
});

test("hiding opens a case; again does nothing, also after staff put the post back", async () => {
  f.post(100, ANN);
  const { body } = await act({ type: "post", action: "hide", id: 100, category: "spam" });
  assert.equal(body.ok, true);
  assert.ok(body.caseId);
  assert.equal(f.run("SELECT visibility FROM posts WHERE id = 100")[0].visibility, "hidden");
  assert.deepEqual((await act({ type: "post", action: "hide", id: 100 })).body, { ok: true, action: "hide", type: "post", id: 100, already: true });
  f.run("UPDATE posts SET visibility = 'public' WHERE id = 100");
  assert.equal((await act({ type: "post", action: "hide", id: 100 })).body.already, true);
  assert.equal(f.run("SELECT visibility FROM posts WHERE id = 100")[0].visibility, "public");
  f.run("UPDATE mod_cases SET status = 'overturned'");
  assert.ok((await act({ type: "post", action: "hide", id: 100 })).body.caseId, "an overturned case is no reason to leave it");
});

test("a ban is a day at most; longer waits for staff", async () => {
  const short = await act({ type: "profile", action: "ban", id: ANN, ban_hours: 3.9 });
  assert.deepEqual([short.body.banHours, short.body.pendingReview], [3, false]);
  const long = await act({ type: "profile", action: "ban", id: BOB, ban_hours: 200 });
  assert.deepEqual([long.body.banHours, long.body.pendingReview, long.body.suggestedHours], [24, true, 200]);
  const ends = f.run("SELECT expires_at FROM bans WHERE user_id = ?", BOB)[0].expires_at;
  assert.ok(ends <= NOW + 86400 + 60);
  assert.deepEqual(f.run("SELECT status, suggested_hours FROM mod_cases ORDER BY id"), [{ status: "active", suggested_hours: null }, { status: "pending_review", suggested_hours: 200 }]);
  assert.deepEqual((await act({ type: "profile", action: "ban", id: BOB, ban_hours: 5 })).body.already, true);
  assert.equal(count("automod_actions"), 2);
});

test("one unread warning at a time", async () => {
  assert.ok((await act({ type: "profile", action: "warn", id: ANN })).body.caseId);
  assert.equal((await act({ type: "profile", action: "warn", id: ANN })).body.already, true);
  f.run("UPDATE mod_cases SET acknowledged_at = 1");
  assert.ok((await act({ type: "profile", action: "warn", id: ANN })).body.caseId);
});

test("staff can read what it did, members can't", async () => {
  f.post(100, ANN);
  await act({ type: "post", action: "hide", id: 100 });
  await act({ type: "profile", action: "ban", id: ANN, ban_hours: 2 });
  await act({ type: "post", action: "report", id: 100 });
  assert.equal((await act({ type: "post", action: "report", id: 100 })).body.already, true);
  assert.equal((await f.ann("admin/automod")).status, 401, "the ban signed them out");
  assert.equal((await f.bob("admin/automod")).status, 403);
  const { status, body } = await f.admin("admin/automod");
  assert.equal(status, 200);
  assert.deepEqual(body.actions.map(({ action, stillHidden, banActive, banHours }) => [action, stillHidden, banActive, banHours]),
    [["report", true, false, null], ["ban", false, true, 2], ["hide", true, false, null]]);
  assert.deepEqual(body.actions[0].target, { id: ANN, username: "Ann" });
});
