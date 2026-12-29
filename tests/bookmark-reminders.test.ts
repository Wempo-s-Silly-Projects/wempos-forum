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

// Bookmark reminders (Discourse-parity A29, module bookmark-reminders):
// api/bookmark-reminders.ts (routes + the minute cron sweep) and the
// post-page picker in public/js/bookmark-reminders.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { countQueries, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, toDom, type FakeDocument, type FakeNode } from "./helpers/fake-dom.ts";
import {
  BOOKMARK_REMINDER_LABEL, MAX_REMINDER_LIST, REMINDER_BATCH, MAX_PENDING_REMINDERS, runDueBookmarkReminders,
} from "../api/bookmark-reminders.ts";
import { attachBookmarkReminders, presetTime } from "#client/bookmark-reminders.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "bm" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
type Call = [string, string, unknown];
const ROUTE = "/api/bookmark-reminders";
const nowSec = () => Math.floor(Date.now() / 1000);
const save = (env: TestEnv, who: Person, post: number) => call(env, `/api/posts/${post}/bookmark`, { method: "PUT", session: who.session });
const unsave = (env: TestEnv, who: Person, post: number) => call(env, `/api/posts/${post}/bookmark`, { method: "DELETE", session: who.session });
const remind = (env: TestEnv, who: Person, post: number, at: number | string) => call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who.session, body: { at } });
const clear = (env: TestEnv, who: Person, post: number) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const list = async (env: TestEnv, who: Person, ids: number[]) => (await call(env, `${ROUTE}?posts=${ids.join(",")}`, { session: who.session })).json();
const setting = (env: TestEnv, admin: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });
const pings = (env: TestEnv, user: number) => env.__sqlite.prepare(
  "SELECT target_post_id, reply_id, label FROM notifications WHERE user_id = ? AND label = ?",
).all(user, BOOKMARK_REMINDER_LABEL).map((row) => ({ ...row }));
const pending = (env: TestEnv) => (env.__sqlite.prepare("SELECT COUNT(*) AS n FROM bookmark_reminders").get() as { n: number }).n;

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
  assert.equal((await response.json<{ at: string }>()).at, new Date(at * 1000).toISOString());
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

test("an admin's reminder on a hidden post still goes out, like the owner's", async () => {
  const { env, bob, admin, post } = await setup();
  const staff = await person(env, "moderator"); // stored name for the admin tier
  for (const who of [admin, staff, bob]) { await save(env, who, post); await remind(env, who, post, nowSec() + 120); }
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  assert.deepEqual(await runDueBookmarkReminders(env, nowSec() + 200), { sent: 2, dropped: 1 });
  assert.equal(pings(env, staff.id).length, 1);
  assert.equal(pings(env, admin.id).length, 1);
});

// The free plan allows 50 D1 queries per run, shared with everything else on
// the minute tick.
test("a busy minute stays well under the query limit, and nobody's reminder is lost", async () => {
  const { env, reply } = await setup();
  const people: Person[] = [];
  for (let i = 0; i < REMINDER_BATCH; i++) people.push(await person(env));
  for (const [i, who] of people.entries()) {
    env.__sqlite.prepare("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, 1)").run(who.id, reply);
    env.__sqlite.prepare("INSERT INTO bookmark_reminders (user_id, post_id, remind_at, set_at) VALUES (?, ?, ?, 1)").run(who.id, reply, 100 + i);
  }
  let sent = 0;
  for (let minute = 0; minute < REMINDER_BATCH && pending(env) > 0; minute++) {
    const { watched, queries } = countQueries(env);
    sent += (await runDueBookmarkReminders(watched, nowSec())).sent;
    assert.ok(queries() > 0 && queries() <= 30, `used ${queries()} queries`);
  }
  assert.equal(sent, REMINDER_BATCH);
  assert.ok(people.every((who) => pings(env, who.id).length === 1));
});

test("a post deleted or a reminder cancelled mid-run is skipped, and everyone else's still goes out", async () => {
  const { env, ann, bob, admin, post, reply } = await setup();
  for (const [who, id] of [[ann, reply], [bob, post], [admin, post]] as const) {
    await save(env, who, id);
    await remind(env, who, id, nowSec() + 120);
  }
  // At the last moment, right before the batch runs.
  const db = new Proxy(env.FORUM_DB, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]): unknown => {
        if (key === "batch") {
          env.__sqlite.prepare("DELETE FROM posts WHERE id = ?").run(reply);
          env.__sqlite.prepare("DELETE FROM bookmark_reminders WHERE user_id = ?").run(admin.id);
        }
        return Reflect.apply(value, target, args);
      };
    },
  });
  assert.deepEqual(await runDueBookmarkReminders({ ...env, FORUM_DB: db }, nowSec() + 200), { sent: 1, dropped: 2 });
  assert.deepEqual([ann, bob, admin].map((who) => pings(env, who.id).length), [0, 1, 0]);
  assert.equal(pending(env), 0);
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

const docWith = (on: boolean) => makeFakeDocument({
  querySelector: (selector: string) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, bookmark-reminders" } : null),
});
function card(doc: FakeDocument, id: number, saved: boolean) {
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
const fireChange = (node: FakeNode) => {
  (node.listeners.change?.[0] ?? assert.fail("no change listener"))({ preventDefault: () => undefined });
};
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
  const calls: Call[] = [];
  const request = async (path: string, options: { method?: string; body?: unknown } = {}) => {
    calls.push([path, options.method ?? "GET", options.body]);
    if (options.method === "PUT") return { ok: true, at: "2026-12-18T09:00:00.000Z" };
    if (options.method === "DELETE") return { ok: true, at: null };
    return { reminders: {} };
  };
  await attachBookmarkReminders([a, b], toDom(doc), { request });
  assert.deepEqual(calls, [["/api/bookmark-reminders?posts=1", "GET", undefined]]);
  assert.equal(b.querySelector(".bookmark-reminder"), null);
  const picker = a.querySelector(".bookmark-reminder") ?? assert.fail("picker");
  assert.equal(picker.children.length, 4, "placeholder + 3 presets, no clear yet");
  picker.value = "tomorrow";
  fireChange(picker);
  await tick();
  await tick();
  assert.equal(calls[1]?.[0], "/api/bookmark-reminders?post=1");
  assert.equal(calls[1]?.[1], "PUT");
  assert.ok(Number.isSafeInteger((calls[1]?.[2] as { at: number }).at));
  assert.equal(a.querySelectorAll(".bookmark-reminder").length, 1, "repaint replaces, never duplicates");
  const again = a.querySelector(".bookmark-reminder") ?? assert.fail("repainted picker");
  assert.equal(again.children.length, 5, "clear shows once a reminder is set");
  assert.ok(asFake(a.reminderStatus).textContent.length > 0);
  again.value = "clear";
  fireChange(again);
  await tick();
  await tick();
  assert.deepEqual(calls[2]?.slice(0, 2), ["/api/bookmark-reminders?post=1", "DELETE"]);
  assert.equal((a.querySelector(".bookmark-reminder") ?? assert.fail("picker")).children.length, 4);
});

test("client: off, or nothing saved, means no read", async () => {
  let reads = 0;
  const request = async () => { reads += 1; return {}; };
  assert.equal(await attachBookmarkReminders([card(docWith(false), 1, true)], toDom(docWith(false)), { request }), null);
  assert.equal(await attachBookmarkReminders([card(docWith(true), 1, false)], toDom(docWith(true)), { request }), null);
  assert.equal(reads, 0);
});
