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

// The removal clock's code on a database that doesn't have migration 0180
// yet: the form, the owner's list, uploads and the minute tick work as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTakenDownHash } from "../api/attachments.js";
import { handleRemovalEmail } from "../api/removal-email.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { call, forgeSession, makeEnv, now, seedPost, seedUser } from "./helpers/removal.js";

const HASH = "a".repeat(64);

async function setup() {
  const env = makeEnv({ REMOVAL_DRILLS: "on" }, { clock: false });
  const owner = seedUser(env.sqlite, { username: "owner", role: "admin" });
  const member = seedUser(env.sqlite, { username: "member" });
  const post = seedPost(env.sqlite, { authorId: member, body: "pic" });
  env.sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES ('a1', ?, ?, ?, 'image/png', 'v1', 'approved', ?)").run(post, member, now(), HASH);
  return { env, post, owner: forgeSession(env.sqlite, owner), guest: forgeSession(env.sqlite, null) };
}

test("without 0180 a request is filed, listed, removed and its picture blocked", async () => {
  const { env, post, owner, guest } = await setup();
  assert.equal(await isTakenDownHash(env, HASH), false);
  const asked = await call(env, "/api/take-it-down", { method: "POST", session: guest, body: { locations: `/posts/${post}`, actingFor: "self", goodFaith: true, signature: "Jo Doe", contact: "jo@example.test" } });
  assert.equal(asked.status, 201);
  const { id } = await asked.json();
  const listed = await (await call(env, "/api/admin/take-it-down", { session: owner })).json();
  assert.deepEqual([listed.requests.map((row) => row.id), "alerts" in listed], [[id], false]);
  const removed = await call(env, `/api/admin/take-it-down/${id}/remove`, { method: "POST", session: owner, body: { postIds: [post] } });
  assert.equal(removed.status, 200);
  assert.equal(await isTakenDownHash(env, HASH), true);
  assert.equal((await call(env, "/api/admin/removal-responders", { session: owner })).status, 404);
});

test("without 0180 the minute tick and the daily run log no clock failure", async (t) => {
  const { env } = await setup();
  const logged = t.mock.method(console, "error", () => {});
  for (const cron of ["* * * * *", "17 3 * * *"]) await runScheduledJobs(cron, env, async () => new Response("{}"));
  const lines = logged.mock.calls.map(({ arguments: words }) => words.join(" ")).filter((line) => /removal|fingerprint/.test(line));
  assert.deepEqual(lines, []);
});

test("without 0180 an emailed request is refused for now, so the sender's mail server tries again", async (t) => {
  const { env } = await setup();
  t.mock.method(console, "error", () => {});
  const message = { from: "sam@example.com", to: "help@forum.test", headers: new Headers(), raw: new Blob(["Subject: x\r\n\r\nhi"]).stream() };
  await assert.rejects(handleRemovalEmail(message, env, undefined), /not filed/);
});
