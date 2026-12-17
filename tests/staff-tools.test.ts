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

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession, RequestOptions } from "./helpers/seed.ts";
import { parseIds } from "#client/staff-tools.js";

interface World {
  env: TestEnv;
  owner: ForgedSession;
  admin: ForgedSession;
  member: ForgedSession;
  adminId: number;
  memberId: number;
  otherId: number;
  rootA: number;
  rootB: number;
  replyA: number;
}

const MODULES = ["user-silence", "bulk-actions", "move-posts", "whispers"];

async function world(on: boolean): Promise<World> {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "stowner", role: "admin" });
  const adminId = await seedUser(env.__sqlite, { username: "stadmin", role: "moderator" });
  const memberId = await seedUser(env.__sqlite, { username: "stmember" });
  const otherId = await seedUser(env.__sqlite, { username: "stother" });
  const owner = forgeSession(env.__sqlite, ownerId);
  if (on) {
    for (const key of MODULES) {
      const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key, value: true } });
      assert.equal(res.status, 200);
    }
  }
  const rootA = seedPost(env.__sqlite, { authorId: otherId, body: "root a", board: "general" });
  const rootB = seedPost(env.__sqlite, { authorId: otherId, body: "root b", board: "meta" });
  const replyA = seedPost(env.__sqlite, { authorId: memberId, body: "reply a", parentId: rootA });
  return { env, owner, admin: forgeSession(env.__sqlite, adminId), member: forgeSession(env.__sqlite, memberId), adminId, memberId, otherId, rootA, rootB, replyA };
}
const send = (w: World, path: string, method: string, session: ForgedSession | null, body?: unknown): Promise<Response> => {
  const options: RequestOptions = { method, session };
  if (body !== undefined) options.body = body;
  return call(w.env, path, options);
};
const count = (w: World, sql: string, ...args: (string | number)[]): number =>
  Number((w.env.__sqlite.prepare(sql).get(...args) as { n: number }).n);

test("every module is off by default: the routes 404", async () => {
  const w = await world(false);
  assert.equal((await send(w, "/api/admin/silence", "GET", w.admin)).status, 404);
  assert.equal((await send(w, "/api/admin/bulk-hide", "POST", w.admin, { ids: [w.replyA] })).status, 404);
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.replyA, rootId: w.rootB })).status, 404);
  assert.equal((await send(w, "/api/whispers?root=" + w.rootA, "GET", w.admin)).status, 404);
});

test("members are refused on every staff route", async () => {
  const w = await world(true);
  assert.equal((await send(w, "/api/admin/silence", "GET", w.member)).status, 403);
  assert.equal((await send(w, "/api/admin/silence", "POST", w.member, { username: "stother", hours: 1, reason: "x" })).status, 403);
  assert.equal((await send(w, "/api/admin/bulk-hide", "POST", w.member, { ids: [w.replyA] })).status, 403);
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.member, { replyId: w.replyA, rootId: w.rootB })).status, 403);
  assert.equal((await send(w, "/api/whispers?root=" + w.rootA, "GET", w.member)).status, 403);
  assert.equal((await send(w, "/api/whispers", "POST", w.member, { rootId: w.rootA, body: "hi" })).status, 403);
});

test("silence: blocks posting, logs, refuses staff and double silences, lifts", async () => {
  const w = await world(true);
  const silence = (username: string, hours = 2) => send(w, "/api/admin/silence", "POST", w.admin, { username, hours, reason: "cool off" });
  assert.equal((await silence("stadmin")).status, 403, "can't silence staff or yourself");
  assert.equal((await silence("stowner")).status, 403);
  assert.equal((await silence("nobodyhere")).status, 404);
  assert.equal((await send(w, "/api/admin/silence", "POST", w.admin, { username: "stmember", hours: 0, reason: "x" })).status, 400);
  assert.equal((await send(w, "/api/admin/silence", "POST", w.admin, { username: "stmember", hours: 1 })).status, 400);
  const ok = await silence("stmember");
  assert.ok(ok.status === 200 || ok.status === 201, await ok.clone().text());
  assert.equal((await silence("stmember")).status, 409);
  const blocked = await send(w, "/api/posts", "POST", w.member, { title: "hello there", body: "hi all" });
  assert.equal(blocked.status, 403);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM mod_staff_events WHERE action = 'silence'"), 1);
  const list = (await (await send(w, "/api/admin/silence", "GET", w.admin)).json()) as { silences?: unknown[] };
  assert.equal(Array.isArray(list.silences) ? list.silences.length : 1, 1);
  assert.equal((await send(w, "/api/admin/silence/" + w.memberId, "DELETE", w.admin)).status, 200);
  assert.equal((await send(w, "/api/admin/silence/" + w.memberId, "DELETE", w.admin)).status, 404);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM mod_staff_events WHERE action = 'unsilence'"), 1);
  const after = await send(w, "/api/posts", "POST", w.member, { title: "hello there", body: "hi all" });
  assert.notEqual(after.status, 403, "lifted silence lets them post again");
});

test("silence stops mattering when the module is turned off again", async () => {
  const w = await world(true);
  await send(w, "/api/admin/silence", "POST", w.admin, { username: "stmember", hours: 2, reason: "x" });
  const off = await send(w, "/api/admin/settings", "PUT", w.owner, { key: "user-silence", value: false });
  assert.equal(off.status, 200);
  const res = await send(w, "/api/posts", "POST", w.member, { title: "hello there", body: "hi all" });
  assert.notEqual(res.status, 403);
});

test("bulk hide: hides member posts under a staff hold, skips staff authors, logs, and unhide restores", async () => {
  const w = await world(true);
  const staffPost = seedPost(w.env.__sqlite, { authorId: w.adminId, body: "staff post" });
  const staged = seedPost(w.env.__sqlite, { authorId: w.memberId, body: "already hidden", visibility: "hidden" });
  assert.equal((await send(w, "/api/admin/bulk-hide", "POST", w.admin, { ids: [] })).status, 400);
  assert.equal((await send(w, "/api/admin/bulk-hide", "POST", w.admin, { ids: [staffPost, staged] })).status, 409);
  const res = await send(w, "/api/admin/bulk-hide", "POST", w.admin, { ids: [w.replyA, staffPost, staged], reason: "spam wave" });
  assert.equal(res.status, 200, await res.clone().text());
  const out = (await res.json()) as { hidden: number; postIds: number[]; skipped: number };
  assert.equal(out.hidden, 1);
  assert.deepEqual(out.postIds, [w.replyA]);
  assert.equal(out.skipped, 2);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM posts WHERE id = ? AND visibility = 'hidden'", w.replyA), 1);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM posts WHERE id = ? AND visibility = 'public'", staffPost), 1);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM mod_staff_events WHERE action = 'bulk_hide'"), 1);
  const back = await send(w, "/api/admin/posts/unhide", "POST", w.admin, { ids: [w.replyA] });
  assert.equal(back.status, 200, await back.clone().text());
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM posts WHERE id = ? AND visibility = 'public'", w.replyA), 1);
});

test("bulk hide caps the batch at 50 ids", async () => {
  const w = await world(true);
  const ids = Array.from({ length: 51 }, (_, i) => i + 1);
  assert.equal((await send(w, "/api/admin/bulk-hide", "POST", w.admin, { ids })).status, 400);
});

test("move reply: moves under a public root, board follows, same root 409, event logged", async () => {
  const w = await world(true);
  const child = seedPost(w.env.__sqlite, { authorId: w.otherId, body: "child", parentId: w.replyA });
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.replyA, rootId: w.rootA })).status, 409);
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.rootA, rootId: w.rootB })).status, 404, "a root is not a reply");
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.replyA, rootId: w.replyA })).status, 404, "target must be a root");
  const res = await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.replyA, rootId: w.rootB, reason: "wrong thread" });
  assert.equal(res.status, 200, await res.clone().text());
  const row = w.env.__sqlite.prepare("SELECT parent_id, board FROM posts WHERE id = ?").get(w.replyA) as { parent_id: number; board: string };
  assert.equal(Number(row.parent_id), w.rootB);
  assert.equal(row.board, "meta");
  const kid = w.env.__sqlite.prepare("SELECT parent_id, board FROM posts WHERE id = ?").get(child) as { parent_id: number; board: string };
  assert.equal(Number(kid.parent_id), w.replyA, "children travel with it");
  assert.equal(kid.board, "meta");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM mod_staff_events WHERE action = 'move'"), 1);
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.replyA, rootId: w.rootB })).status, 409);
});

test("move reply refuses a hidden target root", async () => {
  const w = await world(true);
  const hidden = seedPost(w.env.__sqlite, { authorId: w.otherId, body: "hidden root", visibility: "hidden" });
  assert.equal((await send(w, "/api/admin/move-reply", "POST", w.admin, { replyId: w.replyA, rootId: hidden })).status, 404);
});

test("whispers: staff read and write, members never see them, cap and delete", async () => {
  const w = await world(true);
  assert.equal((await send(w, "/api/whispers", "POST", w.admin, { rootId: w.rootA, body: "   " })).status, 400);
  const made = await send(w, "/api/whispers", "POST", w.admin, { rootId: w.rootA, body: "watch this one" });
  assert.ok(made.status === 200 || made.status === 201, await made.clone().text());
  const read = await send(w, "/api/whispers?root=" + w.rootA, "GET", w.admin);
  assert.equal(read.status, 200);
  assert.match(await read.text(), /watch this one/);
  for (const path of ["/api/posts/" + w.rootA, "/api/posts?board=general", "/api/me/export"]) {
    const res = await send(w, path, "GET", w.member);
    assert.equal((await res.text()).includes("watch this one"), false, path);
  }
  const id = Number((w.env.__sqlite.prepare("SELECT id FROM whispers LIMIT 1").get() as { id: number }).id);
  assert.equal((await send(w, "/api/whispers/" + id, "DELETE", w.member)).status, 403);
  assert.equal((await send(w, "/api/whispers/" + id, "DELETE", w.admin)).status, 200);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM whispers"), 0);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM mod_staff_events WHERE action IN ('whisper','whisper_delete')"), 2);
});

test("whispers: 50 per thread, the 51st is a 409; deleting the root removes them", async () => {
  const w = await world(true);
  for (let i = 0; i < 50; i++) {
    const res = await send(w, "/api/whispers", "POST", w.admin, { rootId: w.rootB, body: "note " + i });
    assert.ok(res.status === 200 || res.status === 201, "note " + i);
  }
  assert.equal((await send(w, "/api/whispers", "POST", w.admin, { rootId: w.rootB, body: "one too many" })).status, 409);
  w.env.__sqlite.prepare("DELETE FROM posts WHERE id = ?").run(w.rootB);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM whispers"), 0);
});

test("client parseIds dedupes ids and returns null for anything else", () => {
  assert.deepEqual(parseIds("4 5, 5 9"), [4, 5, 9]);
  assert.equal(parseIds("4 x 9"), null);
  assert.equal(parseIds("0"), null);
  assert.equal(parseIds(""), null);
  assert.equal(parseIds(Array.from({ length: 51 }, (_, i) => i + 1).join(" ")), null);
});
