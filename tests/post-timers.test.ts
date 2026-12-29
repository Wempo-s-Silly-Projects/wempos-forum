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

// Post timers (Discourse-parity A5, module topic-timers): the server gates,
// the cron firing rules, and the post-page notices and admin panel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { countQueries, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import {
  parseTimerTime, runDuePostTimers, timerKey, MIN_TIMER_LEAD_SECONDS, MAX_TIMER_LEAD_SECONDS, SCHEDULED_CLOSE_REASON, TIMER_BATCH,
} from "../api/post-timers.ts";
import {
  createPostTimerNotices, createPostTimersPanel, fromLocalInput, loadPostTimers, toLocalInput,
} from "#client/post-timers.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pt" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
const ADMIN = "/api/admin/post-timers";
const LIST = "/api/post-timers";
const put = (env: TestEnv, who: Person, post: number, kind: string, at: unknown) => call(env, `${ADMIN}?post=${post}&kind=${kind}`, { method: "PUT", session: who.session, body: { at } });
const isoIn = (seconds: number) => new Date((now() + seconds) * 1000).toISOString();
const locked = (env: TestEnv, post: number) =>
  env.__sqlite.prepare("SELECT reason, locked_by FROM thread_locks WHERE post_id = ?").get(post) as { reason: string; locked_by: number } | undefined;
const lockOf = (env: TestEnv, post: number) => { const row = locked(env, post); return row ? { ...row } : null; };
const timerRows = (env: TestEnv) =>
  env.__sqlite.prepare("SELECT key, value FROM site_settings WHERE key LIKE 'topic_timer.%' ORDER BY key").all() as { key: string; value: string }[];

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const member = await person(env, "member");
  const post = seedPost(env.__sqlite, { authorId: member.id, body: "hello timers" });
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key: "topic-timers", value: true } });
    assert.equal(res.status, 200);
  }
  return { env, admin, member, post };
}

// Writes a timer row straight in, already due, as if set earlier.
function dueTimer(env: TestEnv, post: number, kind: Parameters<typeof timerKey>[1], setBy: number, { at = now() - 5, setAt = now() - 3600 } = {}) {
  env.__sqlite.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
    .run(timerKey(post, kind), JSON.stringify({ at, setBy, setAt }), setAt);
}

test("off by default: every post timer route 404s and the cron does nothing", async () => {
  const { env, admin, member, post } = await setup({ on: false });
  assert.equal((await call(env, `${LIST}?post=${post}`, { session: member.session })).status, 404);
  assert.equal((await put(env, admin, post, "close", isoIn(3600))).status, 404);
  dueTimer(env, post, "close", admin.id);
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 0 });
  assert.equal(lockOf(env, post), null);
  assert.equal(timerRows(env).length, 1);
});

test("admins set, replace and cancel timers; members can't", async () => {
  const { env, admin, member, post } = await setup();
  assert.equal((await put(env, member, post, "close", isoIn(3600))).status, 403);
  const first = await put(env, admin, post, "close", isoIn(3600));
  assert.equal(first.status, 200);
  assert.equal((await put(env, admin, post, "close", isoIn(7200))).status, 200);
  assert.equal(timerRows(env).length, 1, "saving again replaces the timer");
  assert.equal((await put(env, admin, post, "open", isoIn(9000))).status, 200);
  const list = await (await call(env, `${ADMIN}?post=${post}`, { session: admin.session })).json<{ timers: { kind: string }[] }>();
  assert.deepEqual(list.timers.map((timer) => timer.kind), ["close", "open"]);
  assert.equal((await call(env, `${ADMIN}?post=${post}`, { session: member.session })).status, 403);
  assert.equal((await call(env, `${ADMIN}?post=${post}&kind=close`, { method: "DELETE", session: member.session })).status, 403);
  assert.equal((await call(env, `${ADMIN}?post=${post}&kind=close`, { method: "DELETE", session: admin.session })).status, 200);
  assert.deepEqual(timerRows(env).map((row) => row.key), [timerKey(post, "open")]);
});

test("bad input: replies, unknown kinds, missing posts and out-of-range times are refused", async () => {
  const { env, admin, member, post } = await setup();
  const reply = seedPost(env.__sqlite, { authorId: member.id, body: "a reply", parentId: post });
  assert.equal((await put(env, admin, reply, "close", isoIn(3600))).status, 400);
  assert.equal((await put(env, admin, post, "delete", isoIn(3600))).status, 400);
  assert.equal((await put(env, admin, 999999, "close", isoIn(3600))).status, 404);
  assert.equal((await put(env, admin, post, "close", isoIn(10))).status, 400);
  assert.equal((await put(env, admin, post, "close", "not a time")).status, 400);
  assert.equal(timerRows(env).length, 0);
  const at = now();
  assert.equal(parseTimerTime(at + MIN_TIMER_LEAD_SECONDS, at), at + MIN_TIMER_LEAD_SECONDS);
  assert.throws(() => parseTimerTime(at + MAX_TIMER_LEAD_SECONDS + 1, at), /year/);
  assert.equal(parseTimerTime(String(at + 120), at), at + 120);
});

test("public read: kind and time only, never who set it; hidden posts stay hidden", async () => {
  const { env, admin, member, post } = await setup();
  await put(env, admin, post, "close", isoIn(3600));
  const guest = await (await call(env, `${LIST}?post=${post}`)).json<{ timers: Record<string, unknown>[] }>();
  const [only = assert.fail("a timer")] = guest.timers;
  assert.equal(guest.timers.length, 1);
  assert.deepEqual(Object.keys(only).sort(), ["at", "kind"]);
  assert.equal("setBy" in only, false);
  const hidden = seedPost(env.__sqlite, { authorId: member.id, body: "secret", visibility: "hidden" });
  await put(env, admin, hidden, "close", isoIn(3600));
  assert.deepEqual((await (await call(env, `${LIST}?post=${hidden}`, { session: member.session })).json<{ timers: unknown[] }>()).timers, []);
  assert.equal((await (await call(env, `${LIST}?post=${hidden}`, { session: admin.session })).json<{ timers: unknown[] }>()).timers.length, 1);
});

test("cron: a due close locks the post once; the row goes and a re-run is a no-op", async () => {
  const { env, admin, post } = await setup();
  dueTimer(env, post, "close", admin.id);
  await put(env, admin, post, "open", isoIn(3600)); // not due yet
  assert.deepEqual(await runDuePostTimers(env), { fired: 1, skipped: 0 });
  assert.deepEqual(lockOf(env, post), { reason: SCHEDULED_CLOSE_REASON, locked_by: admin.id });
  assert.deepEqual(timerRows(env).map((row) => row.key), [timerKey(post, "open")]);
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 0 });
});

test("cron: close then reopen works even though the close fired after the reopen was set", async () => {
  const { env, admin, post } = await setup();
  const setAt = now() - 7200;
  dueTimer(env, post, "close", admin.id, { at: now() - 3600, setAt });
  await runDuePostTimers(env);
  assert.ok(locked(env, post));
  dueTimer(env, post, "open", admin.id, { at: now() - 5, setAt });
  assert.deepEqual(await runDuePostTimers(env), { fired: 1, skipped: 0 });
  assert.equal(lockOf(env, post), null);
});

test("cron: a manual lock made after the reopen timer was set wins", async () => {
  const { env, admin, post } = await setup();
  env.__sqlite.prepare("INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) VALUES (?, ?, ?, ?)")
    .run(post, admin.id, "spam wave", now() - 60);
  dueTimer(env, post, "open", admin.id, { setAt: now() - 3600 });
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 1 });
  assert.equal(locked(env, post)?.reason, "spam wave");
  assert.equal(timerRows(env).length, 0);
});

test("cron: an older manual lock is lifted; a close never overwrites an existing lock", async () => {
  const { env, admin, post } = await setup();
  env.__sqlite.prepare("INSERT INTO thread_locks (post_id, locked_by, reason, locked_at) VALUES (?, ?, ?, ?)")
    .run(post, admin.id, "cool down", now() - 7200);
  dueTimer(env, post, "close", admin.id);
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 1 });
  assert.equal(locked(env, post)?.reason, "cool down");
  dueTimer(env, post, "open", admin.id, { setAt: now() - 3600 });
  assert.deepEqual(await runDuePostTimers(env), { fired: 1, skipped: 0 });
  assert.equal(lockOf(env, post), null);
});

test("cron: a setter who lost admin or got banned fires nothing, and the timer is dropped", async () => {
  const { env, admin, post } = await setup();
  // (one admin per forum in the schema, so the "demoted" setter is a member now)
  const demoted = await person(env, "member");
  dueTimer(env, post, "close", demoted.id);
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 1 });
  seedBan(env.__sqlite, admin.id);
  dueTimer(env, post, "close", admin.id);
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 1 });
  assert.equal(lockOf(env, post), null);
  assert.equal(timerRows(env).length, 0);
});

test("cron: a timer an admin set fires too, not only the owner's", async () => {
  const { env, member, post } = await setup();
  const staff = await person(env, "moderator"); // stored name for the admin tier
  assert.equal((await put(env, staff, post, "close", isoIn(120))).status, 200);
  assert.deepEqual(await runDuePostTimers(env, now() + 180), { fired: 1, skipped: 0 });
  assert.deepEqual(lockOf(env, post), { reason: SCHEDULED_CLOSE_REASON, locked_by: staff.id });
  dueTimer(env, post, "open", staff.id);
  assert.deepEqual(await runDuePostTimers(env), { fired: 1, skipped: 0 });
  assert.equal(lockOf(env, post), null);
  dueTimer(env, post, "close", member.id);
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 1 });
});

// The free plan allows 50 D1 queries per run, shared with everything else on
// the minute tick. A batch() counts as one query.
test("cron: a full batch of timers costs a handful of queries, not a few each", async () => {
  const { env, admin, member } = await setup();
  const posts = Array.from({ length: TIMER_BATCH }, () => seedPost(env.__sqlite, { authorId: member.id, body: "busy day" }));
  for (const post of posts) dueTimer(env, post, "close", admin.id);
  const { watched, queries } = countQueries(env);
  assert.deepEqual(await runDuePostTimers(watched), { fired: TIMER_BATCH, skipped: 0 });
  assert.ok(posts.every((post) => locked(env, post)));
  assert.equal(timerRows(env).length, 0);
  assert.ok(queries() > 0 && queries() <= 5, `used ${queries()} queries`);
});

test("cron: an open and a close due together fire in the order they were set for", async () => {
  const { env, admin, post } = await setup();
  dueTimer(env, post, "open", admin.id, { at: now() - 60 });
  dueTimer(env, post, "close", admin.id, { at: now() - 5 });
  await runDuePostTimers(env);
  assert.equal(lockOf(env, post)?.reason, SCHEDULED_CLOSE_REASON, "the later close wins");
  dueTimer(env, post, "close", admin.id, { at: now() - 60 });
  dueTimer(env, post, "open", admin.id, { at: now() - 5 });
  await runDuePostTimers(env);
  assert.equal(lockOf(env, post), null, "the later open wins");
});

test("cron: a timer cancelled or moved after the run read it doesn't fire", async () => {
  const { env, admin, post } = await setup();
  dueTimer(env, post, "close", admin.id);
  // Moves the timer an hour out at the last moment: right before the batch runs.
  const db = new Proxy(env.FORUM_DB, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]): unknown => {
        if (key === "batch") dueTimer(env, post, "close", admin.id, { at: now() + 3600 });
        return Reflect.apply(value, target, args);
      };
    },
  });
  assert.deepEqual(await runDuePostTimers({ ...env, FORUM_DB: db }), { fired: 0, skipped: 1 });
  assert.equal(lockOf(env, post), null);
  assert.equal(timerRows(env).length, 1, "the moved timer is still there");
});

test("cron: only the row it read is removed, so a timer replaced mid-run stays", async () => {
  const { env, admin, post } = await setup();
  dueTimer(env, post, "close", admin.id);
  const read = timerRows(env)[0] ?? assert.fail("a timer row");
  await put(env, admin, post, "close", isoIn(3600)); // replaced
  env.__sqlite.prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").run(read.key, read.value);
  assert.equal(timerRows(env).length, 1, "the replacement survives a delete of the old value");
  assert.deepEqual(await runDuePostTimers(env), { fired: 0, skipped: 0 });
});

test("client: notices, local-input round trip, and nothing for replies or when off", async () => {
  const document = makeFakeDocument();
  const notes = createPostTimerNotices(document, [{ kind: "close", at: "2030-01-02T03:04:00.000Z" }, { kind: "bogus", at: "x" }]);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].getAttribute("role"), "status");
  assert.ok(notes[0].textContent.length > 0);
  const local = new Date(2030, 0, 2, 3, 4);
  assert.equal(toLocalInput(local), "2030-01-02T03:04");
  assert.equal(fromLocalInput("2030-01-02T03:04"), local.toISOString());
  assert.equal(fromLocalInput("tomorrow"), null);
  let calls = 0;
  const request = async () => { calls += 1; return { timers: [] }; };
  assert.deepEqual(await loadPostTimers(document, { id: 1, parent: null }, null, { request, enabled: false }), []);
  assert.deepEqual(await loadPostTimers(document, { id: 2, parent: { id: 1 } }, null, { request, enabled: true }), []);
  assert.equal(calls, 0);
});

test("client: members get notices only; admins also get the panel", async () => {
  const document = makeFakeDocument();
  const request = async () => ({ timers: [{ kind: "open", at: "2030-01-02T03:04:00.000Z" }] });
  const memberNodes = await loadPostTimers(document, { id: 3, parent: null }, { role: "member" }, { request, enabled: true });
  assert.equal(memberNodes.length, 1);
  const adminNodes = await loadPostTimers(document, { id: 3, parent: null }, { role: "admin" }, { request, enabled: true });
  assert.equal(adminNodes.length, 2);
  assert.equal(adminNodes[1].className, "post-timers");
});

test("client panel: needs a time, saves as UTC ISO through PUT, cancels through DELETE", async () => {
  const document = makeFakeDocument();
  const sent: { path: string; method: string; body: unknown }[] = [];
  let stored: { kind: string; at: unknown }[] = [];
  const request = async (path: string, options: { method?: string; body?: unknown } = {}) => {
    sent.push({ path, method: options.method || "GET", body: options.body });
    if (options.method === "PUT") stored = [{ kind: "close", at: (options.body as { at: unknown }).at }];
    if (options.method === "DELETE") stored = [];
    return { timers: stored };
  };
  const fixed = Date.UTC(2030, 0, 1, 12, 0);
  const panel = createPostTimersPanel(document, 7, { request, now: () => fixed });
  await panel.ready;
  const buttons = Array.from(asFake(panel).querySelectorAll("button"));
  const save = buttons.find((button) => button.className === "button") ?? assert.fail("a save button");
  void save.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(sent.filter((item) => item.method === "PUT").length, 0, "no time picked, nothing sent");
  void (buttons.find((button) => button.className === "button-link") ?? assert.fail("a quick-time button")).fire("click"); // "in 1 hour"
  void save.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  const putCall = sent.find((item) => item.method === "PUT") ?? assert.fail("a PUT call");
  assert.equal(putCall.path, "/api/admin/post-timers?post=7&kind=close");
  assert.equal((putCall.body as { at: unknown }).at, new Date(Math.floor((fixed + 3600000) / 60000) * 60000).toISOString());
  const cancel = Array.from(asFake(panel).querySelectorAll("button")).find((button) => button.closest?.("li") || button.parentNode?.tagName === "LI" || button.parentNode?.tagName === "li");
  assert.ok(cancel, "each timer has a cancel button");
  void cancel.fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(sent.some((item) => item.method === "DELETE" && item.path === "/api/admin/post-timers?post=7&kind=close"));
});
