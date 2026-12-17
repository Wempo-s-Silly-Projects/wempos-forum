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

// Post approval (Discourse-parity F1, module approve-post-count): off by
// default; a member's first approve_post_count posts and replies are written
// hidden with a pending row in the same batch, skip every fan-out, replay as
// 202, and go public only when staff approve. Staff are never held.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import {
  POST_APPROVAL_MODULE, POST_APPROVED_LABEL, QUEUE_HELD_POST_SQL, parsePostDecision,
} from "../api/post-approvals.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pa" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/admin/post-approvals";
type Person = Awaited<ReturnType<typeof person>>;
interface Queue { pending: { id: number; preview: string; isReply: boolean }[]; rejected: { id: number }[] }
const put = (env: TestEnv, owner: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const post = (env: TestEnv, who: Person, body: string, headers: Record<string, string> = {}) => call(env, "/api/posts", { method: "POST", session: who.session, body: { body }, headers });
const reply = (env: TestEnv, who: Person, id: number, body: string) => call(env, `/api/posts/${id}/replies`, { method: "POST", session: who.session, body: { body } });
const read = (env: TestEnv, who: Person | null, id: number) => call(env, `/api/posts/${id}`, { session: who?.session ?? forgeSession(env.__sqlite, null) });
const list = (env: TestEnv, who: Person) => call(env, ROUTE, { session: who.session });
const decide = (env: TestEnv, who: Person, id: number, decision: string) => call(env, `${ROUTE}/${id}/${decision}`, { method: "POST", session: who.session });
const row = (env: TestEnv, id: number) => env.__sqlite.prepare("SELECT visibility, last_activity_at FROM posts WHERE id = ?").get(id) as { visibility: string; last_activity_at: number };
const approvalOf = (env: TestEnv, id: number) => env.__sqlite.prepare("SELECT status, decided_by FROM post_approvals WHERE post_id = ?").get(id) as { status: string; decided_by: number | null } | undefined;
const bells = (env: TestEnv, userId: number) => env.__sqlite.prepare("SELECT target_post_id, reply_id, label FROM notifications WHERE user_id = ? ORDER BY id").all(userId) as { target_post_id: number; reply_id: number; label: string }[];

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  if (on) assert.equal((await put(env, owner, POST_APPROVAL_MODULE, true)).status, 200);
  return { env, owner, staff, member };
}

test("parsePostDecision only knows approve and reject", () => {
  assert.equal(parsePostDecision("approve"), "approve");
  assert.equal(parsePostDecision("reject"), "reject");
  assert.equal(parsePostDecision("toString"), null);
  assert.equal(parsePostDecision(""), null);
});

test("off by default: a member's first post goes straight up and the queue 404s", async () => {
  const { env, staff, member } = await setup({ on: false });
  const made = await post(env, member, "hello there");
  assert.equal(made.status, 201);
  const { id } = (await made.json()) as { id: number };
  assert.equal(row(env, id).visibility, "public");
  assert.equal(approvalOf(env, id), undefined);
  assert.equal((await list(env, staff)).status, 404);
});

test("on: a new member's first post is held, hidden from others, and replays as 202", async () => {
  const { env, staff, member } = await setup();
  const other = await person(env);
  const key = "held-post-key-0001";
  const made = await post(env, member, "first post!", { "Idempotency-Key": key });
  assert.equal(made.status, 202);
  const body = (await made.json()) as { held: boolean; id: number };
  assert.equal(body.held, true);
  assert.equal(row(env, body.id).visibility, "hidden");
  assert.equal(approvalOf(env, body.id)?.status, "pending");
  assert.equal((await read(env, other, body.id)).status, 404, "another member can't see it");
  assert.equal((await read(env, null, body.id)).status, 404, "a guest can't see it");
  assert.equal((await read(env, staff, body.id)).status, 200, "staff can review it");
  const retry = await post(env, member, "first post!", { "Idempotency-Key": key });
  assert.equal(retry.status, 202, "a retry gets the same answer, not a 409");
  assert.equal(((await retry.json()) as { id: number }).id, body.id);
  const queue = (await (await list(env, staff)).json()) as Queue;
  assert.deepEqual(queue.pending.map((entry) => entry.id), [body.id]);
  assert.equal(queue.pending[0]?.preview, "first post!");
  assert.equal(queue.pending[0]?.isReply, false);
});

test("approve makes it public, rings the author once, and the next post skips the queue", async () => {
  const { env, staff, member } = await setup();
  const { id } = (await (await post(env, member, "first post!")).json()) as { id: number };
  const ok = await decide(env, staff, id, "approve");
  assert.equal(ok.status, 200);
  assert.equal(row(env, id).visibility, "public");
  assert.deepEqual({ ...approvalOf(env, id) }, { status: "approved", decided_by: staff.id });
  assert.deepEqual(bells(env, member.id).map((b) => ({ ...b })), [{ target_post_id: id, reply_id: id, label: POST_APPROVED_LABEL }]);
  assert.equal((await decide(env, staff, id, "approve")).status, 404, "nothing left to approve");
  assert.equal(bells(env, member.id).length, 1);
  assert.equal((await post(env, member, "second post")).status, 201, "one approved post is enough by default");
});

test("approve_post_count = 2 holds the first two posts", async () => {
  const { env, owner, staff, member } = await setup();
  assert.equal((await put(env, owner, "approve_post_count", 2)).status, 200);
  const first = (await (await post(env, member, "one")).json()) as { id: number };
  await decide(env, staff, first.id, "approve");
  assert.equal((await post(env, member, "two")).status, 202);
});

test("a held reply stays hidden, doesn't bump or ping, and approving links the bell to the root", async () => {
  const { env, staff, member } = await setup();
  const author = await person(env);
  const root = await seedPost(env.__sqlite, { authorId: author.id, body: "root" });
  const before = row(env, root).last_activity_at;
  const made = await reply(env, member, root, "a reply @" + "nobody");
  assert.equal(made.status, 202);
  const { id } = (await made.json()) as { id: number };
  assert.equal(row(env, id).visibility, "hidden");
  assert.equal(row(env, root).last_activity_at, before, "no bump while held");
  assert.equal(bells(env, author.id).length, 0, "the root's author isn't pinged");
  const queue = (await (await list(env, staff)).json()) as Queue;
  assert.equal(queue.pending[0]?.isReply, true);
  await decide(env, staff, id, "approve");
  assert.equal(row(env, id).visibility, "public");
  assert.deepEqual(bells(env, member.id).map((b) => ({ ...b })), [{ target_post_id: root, reply_id: id, label: POST_APPROVED_LABEL }]);
});

test("reject keeps the post hidden and deletes nothing; staff can still approve later", async () => {
  const { env, staff, member } = await setup();
  const { id } = (await (await post(env, member, "hmm")).json()) as { id: number };
  assert.equal((await decide(env, staff, id, "reject")).status, 200);
  assert.equal(row(env, id).visibility, "hidden");
  assert.equal(approvalOf(env, id)?.status, "rejected");
  const queue = (await (await list(env, staff)).json()) as Queue;
  assert.deepEqual(queue.rejected.map((entry) => entry.id), [id]);
  assert.equal((await decide(env, staff, id, "reject")).status, 404, "reject only from pending");
  assert.equal((await decide(env, staff, id, "approve")).status, 200);
  assert.equal(row(env, id).visibility, "public");
});

test("staff are never held; members can't read or work the queue", async () => {
  const { env, owner, staff, member } = await setup();
  assert.equal((await post(env, owner, "owner post")).status, 201);
  assert.equal((await post(env, staff, "admin post")).status, 201);
  const { id } = (await (await post(env, member, "held")).json()) as { id: number };
  assert.equal((await list(env, member)).status, 403);
  assert.equal((await decide(env, member, id, "approve")).status, 403);
  assert.equal(row(env, id).visibility, "hidden");
  assert.equal((await decide(env, staff, id, "maybe")).status, 404);
});

test("the queue statement never picks up a row when the post insert was refused", async () => {
  const { env, member } = await setup();
  const db = env.__sqlite;
  db.prepare("INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at) VALUES (?, NULL, 'x', 'hidden', 1, 1)").run(member.id);
  const stray = Number((db.prepare("SELECT last_insert_rowid() AS id").get() as { id: number }).id);
  // A refused guarded insert changes nothing, but last_insert_rowid() still points at the stray row.
  db.prepare("INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at) SELECT ?, NULL, 'y', 'hidden', 1, 1 WHERE 0").run(member.id);
  db.prepare(QUEUE_HELD_POST_SQL).run(2, member.id);
  assert.equal(approvalOf(env, stray), undefined);
});
