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

// Assign a post to an admin (Discourse-parity C2, module discourse-assign):
// off by default; staff-only; the assignee must be a live, unbanned admin;
// max_assigned_topics is enforced in the insert; every change is logged; the
// assignee gets a bell unless they assigned themselves; payloads name people
// by id + username only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { ASSIGN_MODULE, ASSIGNED_LABEL } from "../api/post-assign.ts";
import { attachPostAssign, readAssignState } from "../src/client/post-assign.ts";
import { readAssignments } from "../src/client/desk/assignments.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "as" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
type AssignItem = { rootId: number; preview: string; assignee: Record<string, unknown>; assignedBy: unknown; isReply: boolean };
type Lists = { mine: AssignItem[]; all: AssignItem[] };
type Shown = { assignee: unknown; admins: { id: number; [key: string]: unknown }[] };
const put = (env: TestEnv, owner: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const route = (postId: number) => "/api/admin/assignments/post/" + postId;
const assign = (env: TestEnv, who: Person, postId: number, username: string) => call(env, route(postId), { method: "PUT", session: who.session, body: { username } });
const bells = (env: TestEnv, userId: number) => env.__sqlite.prepare("SELECT target_post_id, reply_id FROM notifications WHERE user_id = ? AND label = ?").all(userId, ASSIGNED_LABEL).map((r) => ({ ...r }));
const events = (env: TestEnv) => env.__sqlite.prepare("SELECT post_id, actor_id, assignee_id, action FROM post_assignment_events ORDER BY id").all().map((r) => ({ ...r }));

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const member = await person(env);
  if (on) assert.equal((await put(env, owner, ASSIGN_MODULE, true)).status, 200);
  const postId = seedPost(env.__sqlite, { authorId: member.id, body: "please look at this ||secret||" });
  return { env, owner, admin, member, postId };
}

test("off by default: the assignments routes are a 404", async () => {
  const { env, owner, admin, postId } = await setup({ on: false });
  assert.equal((await call(env, "/api/admin/assignments", { session: owner.session })).status, 404);
  assert.equal((await assign(env, owner, postId, admin.username)).status, 404);
});

test("members can't see or change assignments", async () => {
  const { env, admin, member, postId } = await setup();
  assert.equal((await call(env, route(postId), { session: member.session })).status, 403);
  assert.equal((await assign(env, member, postId, admin.username)).status, 403);
  assert.equal((await call(env, "/api/admin/assignments", { session: member.session })).status, 403);
});

test("the owner hands a post to an admin: bell, audit row, and both lists", async () => {
  const { env, owner, admin, postId } = await setup();
  const res = await assign(env, owner, postId, admin.username.toUpperCase());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { assignee: { id: admin.id, username: admin.username } });
  assert.deepEqual(bells(env, admin.id), [{ target_post_id: postId, reply_id: postId }]);
  assert.deepEqual(events(env), [{ post_id: postId, actor_id: owner.id, assignee_id: admin.id, action: "assign" }]);
  const shown = (await (await call(env, route(postId), { session: admin.session })).json()) as Shown;
  assert.deepEqual(shown.assignee, { id: admin.id, username: admin.username });
  assert.deepEqual(shown.admins.map((a) => Object.keys(a).sort()), [["id", "username"], ["id", "username"]]);
  const lists = (await (await call(env, "/api/admin/assignments", { session: admin.session })).json()) as Lists;
  assert.equal(lists.mine.length, 1);
  assert.equal(lists.all.length, 1);
  assert.equal(lists.mine[0]?.rootId, postId);
  assert.doesNotMatch(lists.mine[0]?.preview, /secret/);
  assert.deepEqual(Object.keys(lists.mine[0]?.assignee ?? {}).sort(), ["id", "username"]);
  assert.equal(typeof lists.mine[0]?.assignedBy, "string");
  const ownerLists = (await (await call(env, "/api/admin/assignments", { session: owner.session })).json()) as Lists;
  assert.equal(ownerLists.mine.length, 0);
  assert.equal(ownerLists.all.length, 1);
});

test("assigning yourself skips the bell; replies keep their root link", async () => {
  const { env, admin, member, postId } = await setup();
  const replyId = seedPost(env.__sqlite, { authorId: member.id, body: "reply", parentId: postId });
  assert.equal((await assign(env, admin, replyId, admin.username)).status, 200);
  assert.deepEqual(bells(env, admin.id), []);
  const lists = (await (await call(env, "/api/admin/assignments", { session: admin.session })).json()) as Lists;
  assert.equal(lists.mine[0]?.isReply, true);
  assert.equal(lists.mine[0]?.rootId, postId);
});

test("only live, unbanned admins can be picked", async () => {
  const { env, owner, admin, member, postId } = await setup();
  assert.equal((await assign(env, owner, postId, member.username)).status, 400);
  assert.equal((await assign(env, owner, postId, "nobody-here")).status, 400);
  assert.equal((await assign(env, owner, postId, "")).status, 400);
  seedBan(env.__sqlite, admin.id);
  assert.equal((await assign(env, owner, postId, admin.username)).status, 400);
  assert.equal((await assign(env, owner, 999999, owner.username)).status, 404);
});

test("max_assigned_topics caps open assignments and says so", async () => {
  const { env, owner, admin, member, postId } = await setup();
  assert.equal((await put(env, owner, "max_assigned_topics", 1)).status, 200);
  const second = seedPost(env.__sqlite, { authorId: member.id, body: "another" });
  assert.equal((await assign(env, owner, postId, admin.username)).status, 200);
  const over = await assign(env, owner, second, admin.username);
  assert.equal(over.status, 409);
  assert.match(((await over.json()) as { error: string }).error, /already has 1 posts/);
  assert.equal((await assign(env, owner, postId, admin.username)).status, 200, "re-assigning the same post is fine");
  assert.equal((await assign(env, owner, second, owner.username)).status, 200);
  assert.equal(events(env).length, 3);
});

test("unassign removes it, logs it, and a second unassign is a 404", async () => {
  const { env, owner, admin, postId } = await setup();
  await assign(env, owner, postId, admin.username);
  assert.equal((await call(env, route(postId), { method: "DELETE", session: admin.session })).status, 200);
  assert.equal((await call(env, route(postId), { method: "DELETE", session: admin.session })).status, 404);
  assert.deepEqual(events(env).map((e) => e.action), ["assign", "unassign"]);
  assert.equal(((await (await call(env, route(postId), { session: owner.session })).json()) as Shown).assignee, null);
});

test("an assignee who stops being an admin drops out of every list", async () => {
  const { env, owner, admin, postId } = await setup();
  await assign(env, owner, postId, admin.username);
  env.__sqlite.prepare("UPDATE users SET role = 'member' WHERE id = ?").run(admin.id);
  const lists = (await (await call(env, "/api/admin/assignments", { session: owner.session })).json()) as Lists;
  assert.deepEqual(lists.all, []);
  const shown = (await (await call(env, route(postId), { session: owner.session })).json()) as Shown;
  assert.equal(shown.assignee, null);
  assert.deepEqual(shown.admins.map((a) => a.id), [owner.id]);
});

test("client readers keep only well-formed rows; members never fetch", async () => {
  assert.deepEqual(readAssignState({ assignee: { id: 2, username: "kit" }, admins: [{ id: 2, username: "kit" }, { id: "x" }, null] }),
    { assignee: { id: 2, username: "kit" }, admins: [{ id: 2, username: "kit" }] });
  assert.deepEqual(readAssignState(null), { assignee: null, admins: [] });
  const lists = readAssignments({ mine: [{ id: 1, rootId: 1, author: "a", assignee: { id: 2, username: "kit" }, assignedAt: "2026-12-17T00:00:00Z" }, { id: 2 }], all: "nope" });
  assert.equal(lists.mine.length, 1);
  assert.deepEqual(lists.all, []);
  let fetched = false;
  const card = { dataset: { postId: "1" } };
  const doc = { documentElement: { dataset: { modules: "discourse-assign" } }, querySelector: () => null };
  assert.equal(await attachPostAssign(card, doc, { role: "member" }, { request: async () => { fetched = true; } }), null);
  assert.equal(fetched, false);
});
