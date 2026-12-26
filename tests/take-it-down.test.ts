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

// TAKE IT DOWN requests (47 USC 223a) and owner legal holds (migration 0129):
// guests can file, only the owner sees or decides, removal takes identical
// copies with it and keeps the file out, and a hold stops every delete path.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { cleanTakeItDownRequest, clearOldTakeItDownContacts, readPostIds, CONTACT_RETENTION_SECONDS, TAKE_IT_DOWN_DEADLINE_SECONDS } from "../api/take-it-down.ts";
import { isNciiBlockedHash } from "../api/attachments.ts";
import { postIdsIn, prefilledLocation, takeItDownBody, takeItDownHref } from "#client/safety-notices.js";

const GOOD = { locations: "https://wempos-forum.com/posts/1", actingFor: "self", goodFaith: true, details: "", signature: "Sam Example", contact: "sam@example.com" };

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "tid" + role.slice(0, 3) + counter, role });
  return { id, username: "tid" + role.slice(0, 3) + counter, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
async function setup() {
  const env = makeEnv({ CAPTCHA: "off" });
  return { env, owner: await person(env, "admin"), member: await person(env) };
}
const guest = (env: TestEnv) => forgeSession(env.__sqlite, null);
const file = (env: TestEnv, body: unknown, session = guest(env)) => call(env, "/api/take-it-down", { method: "POST", session, body });
const list = async (env: TestEnv, who: Person) =>
  (await (await call(env, "/api/admin/take-it-down", { session: who.session })).json<{ requests: Record<string, unknown>[] }>()).requests;
const remove = (env: TestEnv, who: Person, id: number, postIds: number[]) =>
  call(env, `/api/admin/take-it-down/${id}/remove`, { method: "POST", session: who.session, body: { postIds } });
const hold = (env: TestEnv, who: Person, kind: string, target: unknown) =>
  call(env, "/api/admin/legal-holds", { method: "POST", session: who.session, body: { kind, target } });
const attach = (env: TestEnv, id: string, postId: number, by: number, hash: string, status = "approved") =>
  env.__sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, 0, 'image/png', 'v1', ?, ?)")
    .run(id, postId, by, status, hash);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const count = (env: TestEnv, sql: string, ...args: (string | number)[]) => Number(env.__sqlite.prepare(sql).get(...args)?.n);

test("cleanTakeItDownRequest needs the five things and caps lengths", () => {
  assert.equal(cleanTakeItDownRequest(GOOD).signature, "Sam Example");
  assert.throws(() => cleanTakeItDownRequest({ ...GOOD, locations: "  " }), /where the image is/);
  assert.throws(() => cleanTakeItDownRequest({ ...GOOD, actingFor: "nobody" }), /permission to act for/);
  assert.throws(() => cleanTakeItDownRequest({ ...GOOD, goodFaith: "yes" }), /statement box/);
  assert.throws(() => cleanTakeItDownRequest({ ...GOOD, signature: "" }), /full name/);
  assert.throws(() => cleanTakeItDownRequest({ ...GOOD, contact: "" }), /reach you/);
  assert.throws(() => cleanTakeItDownRequest({ ...GOOD, details: "x".repeat(3000) }), /too long/);
  assert.throws(() => cleanTakeItDownRequest(null), /where the image is/);
  assert.deepEqual(readPostIds([3, "3", 4]), [3, 4]);
  assert.throws(() => readPostIds([3, -1]), /whole numbers/);
});

test("a guest can file without an account, the owner is told, and the deadline is 48 hours", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await call(env, "/api/take-it-down", { method: "POST", body: GOOD })).status, 403, "CSRF still applies");
  const res = await file(env, GOOD);
  assert.equal(res.status, 201);
  const { id, dueAt } = await res.json<{ id: number; dueAt: string }>();
  const row = env.__sqlite.prepare("SELECT created_at, due_at, status FROM ncii_requests WHERE id = ?").get(id);
  assert.equal(Number(row?.due_at) - Number(row?.created_at), TAKE_IT_DOWN_DEADLINE_SECONDS);
  assert.equal(row?.status, "open");
  assert.ok(Date.parse(dueAt) > Date.now());
  const ownerLabels = env.__sqlite.prepare("SELECT label FROM notifications WHERE user_id = ?").all(owner.id).map((r) => r.label);
  assert.deepEqual(ownerLabels, ["takeitdown:new"]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?", member.id), 0);
  assert.equal((await file(env, { ...GOOD, goodFaith: false })).status, 400);
});

test("only the owner can see or decide requests and holds", async () => {
  const { env, owner, member } = await setup();
  const admin = await person(env, "moderator");
  await file(env, GOOD);
  for (const who of [member, admin]) {
    assert.equal((await call(env, "/api/admin/take-it-down", { session: who.session })).status, 403);
    assert.equal((await remove(env, who, 1, [1])).status, 403);
    assert.equal((await hold(env, who, "user", member.username)).status, 403);
  }
  assert.equal((await call(env, "/api/admin/take-it-down", { session: guest(env) })).status, 401);
  const requests = await list(env, owner);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.signature, "Sam Example");
});

test("removal hides the posts, deletes identical copies elsewhere and blocks the file", async () => {
  const { env, owner, member } = await setup();
  const target = seedPost(env.__sqlite, { authorId: member.id, body: "bad post" });
  const copy = seedPost(env.__sqlite, { authorId: member.id, body: "repost" });
  const other = seedPost(env.__sqlite, { authorId: owner.id, body: "unrelated" });
  attach(env, uuid(1), target, member.id, "hash-a");
  attach(env, uuid(2), copy, member.id, "hash-a");
  attach(env, uuid(3), other, owner.id, "hash-b");
  const { id } = await (await file(env, GOOD)).json<{ id: number }>();
  assert.equal((await remove(env, owner, id, [999999])).status, 404);
  const res = await remove(env, owner, id, [target]);
  assert.equal(res.status, 200);
  const body = await res.json<{ posts: number; copies: number }>();
  assert.equal(body.posts, 1);
  assert.equal(body.copies, 1);
  assert.equal(env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(target)?.visibility, "hidden");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments WHERE hash = 'hash-a'"), 0);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments WHERE hash = 'hash-b'"), 1, "other images untouched");
  assert.equal(await isNciiBlockedHash(env.FORUM_DB, "hash-a"), true);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM revoked_attachment_hashes WHERE hash = 'hash-a'"), 1);
  const [request] = await list(env, owner);
  assert.equal(request?.status, "removed");
  assert.equal((await remove(env, owner, id, [target])).status, 404, "a decided request can't be decided again");

  // The same bytes uploaded again and waiting in the queue can't be approved back.
  const fresh = seedPost(env.__sqlite, { authorId: member.id, body: "again" });
  attach(env, uuid(4), fresh, member.id, "hash-a", "pending");
  assert.equal((await call(env, `/api/admin/attachments/${uuid(4)}/approve`, { method: "POST", session: owner.session })).status, 409);
});

test("a legal hold stops post delete, account delete, erase and cascades", async () => {
  const { env, owner, member } = await setup();
  const held = seedPost(env.__sqlite, { authorId: member.id, body: "evidence" });
  const reply = seedPost(env.__sqlite, { authorId: owner.id, body: "reply", parentId: held });
  assert.equal((await hold(env, owner, "post", held)).status, 201);
  assert.equal((await hold(env, owner, "post", held)).status, 201, "holding twice is harmless");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM legal_holds"), 1);

  const del = await call(env, "/api/posts/" + held, { method: "DELETE", session: member.session });
  assert.equal(del.status, 409);
  assert.equal((await del.json<{ code: string }>()).code, "legal_hold");
  assert.equal((await call(env, "/api/me/delete", { method: "POST", session: member.session })).status, 409, "the author can't delete their account either");
  const erase = await call(env, `/api/admin/users/${member.id}/erase`, { method: "POST", session: owner.session, body: { confirm: member.username } });
  assert.equal(erase.status, 409);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM posts WHERE id IN (?, ?)", held, reply), 2);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM users WHERE id = ?", member.id), 1);

  // Releasing it lets the normal delete go through again.
  const holdId = Number(env.__sqlite.prepare("SELECT id FROM legal_holds").get()?.id);
  assert.equal((await call(env, "/api/admin/legal-holds/" + holdId, { method: "DELETE", session: owner.session })).status, 200);
  assert.equal((await call(env, "/api/posts/" + held, { method: "DELETE", session: member.session })).status, 200);
});

test("an account hold keeps the account and its uploads", async () => {
  const { env, owner, member } = await setup();
  const post = seedPost(env.__sqlite, { authorId: member.id, body: "x" });
  attach(env, uuid(9), post, member.id, "hash-z");
  assert.equal((await hold(env, owner, "user", member.username)).status, 201);
  assert.equal((await hold(env, owner, "user", "nobody-here")).status, 404);
  assert.equal((await call(env, "/api/me/delete", { method: "POST", session: member.session })).status, 409);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments WHERE created_by = ?", member.id), 1);
  const holds = await (await call(env, "/api/admin/legal-holds", { session: owner.session })).json<{ holds: unknown[] }>();
  assert.equal(holds.holds.length, 1);
});

test("signature, contact and details are cleared a year after the decision, not while open", async () => {
  const { env, owner } = await setup();
  const openId = (await (await file(env, { ...GOOD, details: "my ex posted it" })).json<{ id: number }>()).id;
  const doneId = (await (await file(env, { ...GOOD, details: "same" })).json<{ id: number }>()).id;
  assert.equal((await call(env, `/api/admin/take-it-down/${doneId}/decline`, { method: "POST", session: owner.session })).status, 200);
  const later = Math.floor(Date.now() / 1000) + CONTACT_RETENTION_SECONDS + 60;
  assert.equal(await clearOldTakeItDownContacts(env, later), 1);
  const done = env.__sqlite.prepare("SELECT signature, contact, details, locations, personal_cleared_at FROM ncii_requests WHERE id = ?").get(doneId);
  assert.equal(done?.signature, null);
  assert.equal(done?.contact, null);
  assert.equal(done?.details, "");
  assert.ok(String(done?.locations).length > 0, "the record of where it was stays");
  assert.ok(Number(done?.personal_cleared_at) > 0);
  const open = env.__sqlite.prepare("SELECT signature, details FROM ncii_requests WHERE id = ?").get(openId);
  assert.equal(open?.signature, "Sam Example");
  assert.equal(open?.details, "my ex posted it");
  // The daily job runs the same clean-up.
  const oldId = (await (await file(env, GOOD)).json<{ id: number }>()).id;
  assert.equal((await call(env, `/api/admin/take-it-down/${oldId}/decline`, { method: "POST", session: owner.session })).status, 200);
  env.__sqlite.prepare("UPDATE ncii_requests SET decided_at = decided_at - ? WHERE id = ?").run(CONTACT_RETENTION_SECONDS + 60, oldId);
  await worker.scheduled({ cron: "17 3 * * *" } as ScheduledController, env);
  assert.equal(env.__sqlite.prepare("SELECT signature FROM ncii_requests WHERE id = ?").get(oldId)?.signature, null);
});

test("client helpers: report-menu link, prefill, body and post ids", () => {
  assert.equal(takeItDownHref(42), "/take-it-down?post=42");
  assert.equal(prefilledLocation("?post=42", "https://wempos-forum.com"), "https://wempos-forum.com/posts/42");
  assert.equal(prefilledLocation("?post=abc", "https://wempos-forum.com"), "");
  const values = new Map<string, string>([["locations", "x"], ["actingFor", "self"], ["goodFaith", "on"], ["signature", "S"], ["contact", "c"]]);
  assert.equal(takeItDownBody(values).goodFaith, true);
  assert.deepEqual(postIdsIn("see /posts/12 and https://wempos-forum.com/posts/15#r and /posts/12"), [12, 15]);
  // A reply link means the reply, never the thread it's in.
  assert.deepEqual(postIdsIn("https://wempos-forum.com/posts/12#reply-34\n/posts/7?x=1#reply-8, /posts/12#other"), [34, 8, 12]);
});
