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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Bookmark reminders (Discourse-parity A29, module bookmark-reminders):
// api/bookmark-reminders.ts (routes + the minute cron sweep) and the
// post-page picker in public/js/bookmark-reminders.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import {
  BOOKMARK_REMINDER_LABEL, MAX_REMINDER_LIST, MAX_PENDING_REMINDERS, runDueBookmarkReminders,
} from "../api/bookmark-reminders.ts";
import { attachBookmarkReminders, presetTime } from "../public/js/bookmark-reminders.js";

let counter = 0;
async function person(env, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "bm" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/bookmark-reminders";
const nowSec = () => Math.floor(Date.now() / 1000);
const save = (env, who, post) => call(env, `/api/posts/${post}/bookmark`, { method: "PUT", session: who.session });
const unsave = (env, who, post) => call(env, `/api/posts/${post}/bookmark`, { method: "DELETE", session: who.session });
const remind = (env, who, post, at) => call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who.session, body: { at } });
const clear = (env, who, post) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const list = async (env, who, ids) => (await call(env, `${ROUTE}?posts=${ids.join(",")}`, { session: who.session })).json();
const setting = (env, admin, key, value) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });
const pings = (env, user) => env.__sqlite.prepare(
  "SELECT target_post_id, reply_id, label FROM notifications WHERE user_id = ? AND label = ?",
).all(user, BOOKMARK_REMINDER_LABEL).map((row) => ({ ...row }));
const pending = (env) => env.__sqlite.prepare("SELECT COUNT(*) AS n FROM bookmark_reminders").get().n;

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const post = seedPost(env.__sqlite, { authorId: bob.id, body: "a recipe worth keeping" });
  const reply = seedPost(env.__sqlite, { authorId: bob.id, body: "step two", parentId: post });
  if (on) assert.equal((await setting(env, admin, "bookmark-reminders", true)).status, 200);
  return { env, admin, ann, bob, post, reply };
}

test("off by default: routes 404 and the sweep sends nothing", async () => {
  const { env, ann, post } = await setup({ on: false });
  await save(env, ann, post);
  assert.equal((await remind(env, ann, post, nowSec() + 3600)).status, 404);
  env.__sqlite.prepare("INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) VALUES (?, ?, 1, 1)").run(ann.id, post);
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec()), { sent: 0, dropped: 0 });
  assert.deepEqual(pings(env, ann.id), []);
  assert.equal(pending(env), 1, "an off module never touches the table");
});

test("set, list, move and clear a reminder on a saved post", async () => {
  const { env, ann, post } = await setup();
  assert.equal((await remind(env, ann, post, nowSec() + 3600)).status, 409, "save the post first");
  await save(env, ann, post);
  const at = nowSec() + 3600;
  const response = await remind(env, ann, post, at);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).at, new Date(at * 1000).toISOString());
  assert.deepEqual(await list(env, ann, [post]), { reminders: { [post]: new Date(at * 1000).toISOString() } });
  assert.equal((await remind(env, ann, post, at + 60)).status, 200, "setting again moves it");
  assert.equal(pending(env), 1);
  assert.equal((await clear(env, ann, post)).status, 200);
  assert.deepEqual(await list(env, ann, [post]), { reminders: {} });
});

test("the time must be 1 minute to 1 year ahead, as whole seconds", async () => {
  const { env, ann, post } = await setup();
  await save(env, ann, post);
  assert.equal((await remind(env, ann, post, nowSec() + 10)).status, 400);
  assert.equal((await remind(env, ann, post, nowSec() + 400 * 86400)).status, 400);
  assert.equal((await remind(env, ann, post, "tomorrow")).status, 400);
  assert.equal((await remind(env, ann, post, nowSec() + 3600.5)).status, 400);
});

test("the sweep pings once, linking to the root post, then drops the row", async () => {
  const { env, ann, post, reply } = await setup();
  await save(env, ann, reply);
  await remind(env, ann, reply, nowSec() + 120);
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec()), { sent: 0, dropped: 0 }, "not due yet");
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec() + 200), { sent: 1, dropped: 0 });
  assert.deepEqual(pings(env, ann.id), [{ target_post_id: post, reply_id: reply, label: BOOKMARK_REMINDER_LABEL }]);
  assert.equal(pending(env), 0);
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec() + 300), { sent: 0, dropped: 0 });
});

test("the sweep drops a reminder whose bookmark is gone or whose post is hidden or blocked", async () => {
  const { env, ann, bob, post, reply } = await setup();
  await save(env, ann, post);
  await save(env, ann, reply);
  await remind(env, ann, post, nowSec() + 120);
  await remind(env, ann, reply, nowSec() + 120);
  await unsave(env, ann, post);
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(reply);
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec() + 200), { sent: 0, dropped: 2 });
  assert.deepEqual(pings(env, ann.id), []);
  assert.equal(pending(env), 0);
  // A block pair set after the reminder also stops it.
  env.__sqlite.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(reply);
  await remind(env, ann, reply, nowSec() + 120);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(bob.id, ann.id);
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec() + 200), { sent: 0, dropped: 1 });
});

test("no reminders on posts you can't see; list limits and bad input", async () => {
  const { env, ann, bob, post } = await setup();
  await save(env, ann, post);
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  assert.equal((await remind(env, ann, post, nowSec() + 3600)).status, 404);
  const many = Array.from({ length: MAX_REMINDER_LIST + 1 }, (_, i) => i + 1);
  assert.equal((await call(env, `${ROUTE}?posts=${many.join(",")}`, { session: bob.session })).status, 400);
  assert.equal((await call(env, `${ROUTE}?posts=1,abc`, { session: bob.session })).status, 400);
  assert.equal((await call(env, `${ROUTE}?post=0`, { method: "DELETE", session: bob.session })).status, 400);
  assert.equal((await call(env, ROUTE, { method: "POST", session: bob.session })).status, 405);
  assert.ok([401, 403].includes((await call(env, `${ROUTE}?posts=1`)).status), "guests can't read");
  assert.ok(MAX_PENDING_REMINDERS >= 50);
});

const docWith = (on) => makeFakeDocument({
  querySelector: (selector) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, bookmark-reminders" } : null),
});
function card(doc, id, saved) {
  const node = doc.createElement("article");
  node.dataset.postId = String(id);
  const actions = doc.createElement("div");
  actions.className = "post-actions";
  const toggle = doc.createElement("button");
  toggle.className = "bookmark-toggle";
  toggle.dataset.bookmarked = saved ? "1" : "0";
  actions.append(toggle);
  node.append(actions);
  return node;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("client presets: +3h, tomorrow 9:00 and a week out at 9:00, local time", () => {
  const now = new Date(2026, 11, 17, 14, 30).getTime();
  assert.equal(presetTime("later", now), Math.floor(now / 1000) + 3 * 3600);
  assert.equal(presetTime("tomorrow", now), new Date(2026, 11, 18, 9, 0).getTime() / 1000);
  assert.equal(presetTime("nextWeek", now), new Date(2026, 11, 24, 9, 0).getTime() / 1000);
});

test("client: pickers on saved cards only; picking saves, clearing deletes", async () => {
  const doc = docWith(true);
  const [a, b] = [card(doc, 1, true), card(doc, 2, false)];
  const calls = [];
  const request = async (path, options = {}) => {
    calls.push([path, options.method ?? "GET", options.body]);
    if (options.method === "PUT") return { ok: true, at: "2026-12-18T09:00:00.000Z" };
    if (options.method === "DELETE") return { ok: true, at: null };
    return { reminders: {} };
  };
  await attachBookmarkReminders([a, b], doc, { request });
  assert.deepEqual(calls, [["/api/bookmark-reminders?posts=1", "GET", undefined]]);
  assert.equal(b.querySelector(".bookmark-reminder"), null);
  const picker = a.querySelector(".bookmark-reminder");
  assert.equal(picker.children.length, 4, "placeholder + 3 presets, no clear yet");
  picker.value = "tomorrow";
  picker.listeners.change[0]();
  await tick();
  await tick();
  assert.equal(calls[1][0], "/api/bookmark-reminders?post=1");
  assert.equal(calls[1][1], "PUT");
  assert.ok(Number.isSafeInteger(calls[1][2].at));
  assert.equal(a.querySelectorAll(".bookmark-reminder").length, 1, "repaint replaces, never duplicates");
  const again = a.querySelector(".bookmark-reminder");
  assert.equal(again.children.length, 5, "clear shows once a reminder is set");
  assert.ok(a.reminderStatus.textContent.length > 0);
  again.value = "clear";
  again.listeners.change[0]();
  await tick();
  await tick();
  assert.deepEqual(calls[2].slice(0, 2), ["/api/bookmark-reminders?post=1", "DELETE"]);
  assert.equal(a.querySelector(".bookmark-reminder").children.length, 4);
});

test("client: off, or nothing saved, means no read", async () => {
  let reads = 0;
  const request = async () => { reads += 1; return {}; };
  assert.equal(await attachBookmarkReminders([card(docWith(false), 1, true)], docWith(false), { request }), null);
  assert.equal(await attachBookmarkReminders([card(docWith(true), 1, false)], docWith(true), { request }), null);
  assert.equal(reads, 0);
});
