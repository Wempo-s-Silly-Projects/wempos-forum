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

// Auto-hide after flags (Discourse-parity F3, module hide-post-sensitivity):
// off by default; enough distinct, settled, unbanned reporters hide a member's
// post with an automod hold (holder -1) and a bell; dismissing the last open
// report releases that hold and restores the post only if nothing else holds it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { FLAG_HIDDEN_LABEL, FLAG_HIDE_MODULE, FLAG_HOLD_ID, flaggersNeeded } from "../api/flag-auto-hide.ts";

const DAY = 86400;
let counter = 0;
async function person(env: TestEnv, role = "member", { fresh = false }: { fresh?: boolean } = {}) {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "fh" + role.slice(0, 3) + counter, role });
  if (!fresh) env.__sqlite.prepare("UPDATE users SET created_at = created_at - ? WHERE id = ?").run(2 * DAY, id);
  return { id, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
const put = (env: TestEnv, owner: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const report = (env: TestEnv, who: Person, postId: number) => call(env, `/api/posts/${postId}/reports`, { method: "POST", session: who.session, body: { reason: "spammy" } });
const resolve = (env: TestEnv, staff: Person, reportId: number, action = "dismiss") => call(env, `/api/admin/reports/${reportId}/resolve`, { method: "POST", session: staff.session, body: { action } });
const visibility = (env: TestEnv, id: number) => (env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(id) as { visibility: string }).visibility;
const liveHolds = (env: TestEnv, id: number) => env.__sqlite.prepare("SELECT holder_kind, holder_id FROM mod_holds WHERE target_id = ? AND released_at IS NULL ORDER BY id").all(id).map((r) => ({ ...r }));
const bells = (env: TestEnv, userId: number) => env.__sqlite.prepare("SELECT target_post_id, label FROM notifications WHERE user_id = ? AND label = ?").all(userId, FLAG_HIDDEN_LABEL).map((r) => ({ ...r }));
const openReports = (env: TestEnv, postId: number) => env.__sqlite.prepare("SELECT id FROM reports WHERE post_id = ? AND status = 'open' ORDER BY id").all(postId).map((r) => Number(r["id"]));

async function setup({ on = true, sensitivity = null }: { on?: boolean; sensitivity?: string | null } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const author = await person(env);
  if (on) assert.equal((await put(env, owner, FLAG_HIDE_MODULE, true)).status, 200);
  if (sensitivity) assert.equal((await put(env, owner, "hide_post_sensitivity", sensitivity)).status, 200);
  const postId = seedPost(env.__sqlite, { authorId: author.id, body: "buy my stuff" });
  return { env, owner, staff, author, postId };
}
async function flagBy(env: TestEnv, postId: number, n: number, opts?: { fresh?: boolean }) {
  for (let i = 0; i < n; i += 1) assert.equal((await report(env, await person(env, "member", opts), postId)).status, 201);
}

test("flaggersNeeded maps Discourse's sensitivities and falls back to medium", () => {
  assert.equal(flaggersNeeded("low"), 5);
  assert.equal(flaggersNeeded("medium"), 3);
  assert.equal(flaggersNeeded("high"), 2);
  assert.equal(flaggersNeeded("constructor"), 3);
  assert.equal(flaggersNeeded(undefined), 3);
});

test("off by default: three reports leave the post public", async () => {
  const { env, postId, author } = await setup({ on: false });
  await flagBy(env, postId, 3);
  assert.equal(visibility(env, postId), "public");
  assert.deepEqual(liveHolds(env, postId), []);
  assert.deepEqual(bells(env, author.id), []);
});

test("medium: the third distinct reporter hides the post with a flag hold and a bell", async () => {
  const { env, postId, author } = await setup();
  await flagBy(env, postId, 2);
  assert.equal(visibility(env, postId), "public");
  await flagBy(env, postId, 1);
  assert.equal(visibility(env, postId), "hidden");
  assert.deepEqual(liveHolds(env, postId), [{ holder_kind: "automod", holder_id: FLAG_HOLD_ID }]);
  assert.deepEqual(bells(env, author.id), [{ target_post_id: null, label: FLAG_HIDDEN_LABEL }]);
  // Members can't see the hidden post any more, so a fourth report is a 404
  // and adds no second hold or bell.
  assert.equal((await report(env, await person(env), postId)).status, 404);
  assert.equal(liveHolds(env, postId).length, 1);
  assert.equal(bells(env, author.id).length, 1);
});

test("high needs two reporters, low needs five", async () => {
  const high = await setup({ sensitivity: "high" });
  await flagBy(high.env, high.postId, 2);
  assert.equal(visibility(high.env, high.postId), "hidden");
  const low = await setup({ sensitivity: "low" });
  await flagBy(low.env, low.postId, 4);
  assert.equal(visibility(low.env, low.postId), "public");
  await flagBy(low.env, low.postId, 1);
  assert.equal(visibility(low.env, low.postId), "hidden");
});

test("day-old accounts and banned reporters don't count", async () => {
  const { env, postId } = await setup();
  await flagBy(env, postId, 2, { fresh: true });
  await flagBy(env, postId, 2);
  assert.equal(visibility(env, postId), "public");
  // Ban one settled reporter after the fact: still short of three.
  const last = (env.__sqlite.prepare("SELECT reporter_id FROM reports WHERE post_id = ? ORDER BY id").all(postId) as { reporter_id: number }[])[3] ?? assert.fail("a fourth reporter");
  env.__sqlite.prepare("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', 0)").run(last.reporter_id);
  await flagBy(env, postId, 1);
  assert.equal(visibility(env, postId), "public");
  await flagBy(env, postId, 1);
  assert.equal(visibility(env, postId), "hidden");
});

test("admin and owner posts are never auto-hidden", async () => {
  const { env, staff } = await setup({ sensitivity: "high" });
  const postId = seedPost(env.__sqlite, { authorId: staff.id, body: "staff notice" });
  await flagBy(env, postId, 3);
  assert.equal(visibility(env, postId), "public");
  assert.deepEqual(liveHolds(env, postId), []);
});

test("dismissing the last open report restores the post", async () => {
  const { env, postId, staff } = await setup({ sensitivity: "high" });
  await flagBy(env, postId, 2);
  const [first = 0, second = 0] = openReports(env, postId);
  assert.equal((await resolve(env, staff, first)).status, 200);
  assert.equal(visibility(env, postId), "hidden", "one report is still open");
  assert.equal((await resolve(env, staff, second)).status, 200);
  assert.equal(visibility(env, postId), "public");
  assert.deepEqual(liveHolds(env, postId), []);
});

test("other live holds stay put and keep the post hidden after the flags are dismissed", async () => {
  const { env, postId, staff } = await setup({ sensitivity: "high" });
  // A keyword AutoMod hold (holder NULL) already sits on the public post.
  env.__sqlite.prepare(
    "INSERT INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) VALUES ('post', ?, NULL, 'automod', NULL, 0)",
  ).run(postId);
  await flagBy(env, postId, 2);
  assert.equal(visibility(env, postId), "hidden");
  assert.deepEqual(liveHolds(env, postId), [
    { holder_kind: "automod", holder_id: null },
    { holder_kind: "automod", holder_id: FLAG_HOLD_ID },
  ]);
  for (const id of openReports(env, postId)) assert.equal((await resolve(env, staff, id)).status, 200);
  assert.equal(visibility(env, postId), "hidden");
  assert.deepEqual(liveHolds(env, postId), [{ holder_kind: "automod", holder_id: null }]);
});
