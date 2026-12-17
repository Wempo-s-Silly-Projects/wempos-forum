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

// reviewable_claiming (Discourse-parity F8): disabled refuses new claims
// (old ones can still be released), optional keeps the v5.43 behaviour,
// required lets only the claim holder resolve a report.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { createClaimControl } from "#client/desk/staff-tools.js";

async function world(mode?: string) {
  const env = makeEnv({ CAPTCHA: "off" });
  const db = env.__sqlite;
  const boss = await seedUser(db, { username: "rcboss", role: "admin" });
  const deputy = await seedUser(db, { username: "rcdeputy", role: "moderator" });
  const alice = await seedUser(db, { username: "rcalice" });
  const post = seedPost(db, { authorId: alice, body: "reported" });
  const report = Number(db.prepare(
    "INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'spam', 'open', ?)",
  ).run(post, alice, now()).lastInsertRowid);
  const s = { boss: forgeSession(db, boss), deputy: forgeSession(db, deputy) };
  if (mode) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: s.boss, body: { key: "reviewable_claiming", value: mode } });
    assert.equal(res.status, 200);
  }
  return { env, db, report, s };
}
const claim = (env: TestEnv, session: ForgedSession, id: number, method = "POST") => call(env, "/api/admin/reports/" + id + "/claim", { method, session });
const resolve = (env: TestEnv, session: ForgedSession, id: number) => call(env, "/api/admin/reports/" + id + "/resolve", { method: "POST", session, body: { action: "dismiss" } });
const queue = async (env: TestEnv, session: ForgedSession) =>
  ((await (await call(env, "/api/admin/reports", { session })).json()) as { reports: Record<string, unknown>[] }).reports;

test("default is optional: claim if you like, anyone resolves, the queue says so", async () => {
  const { env, report, s } = await world();
  assert.equal((await queue(env, s.boss))[0]?.claiming, "optional");
  assert.equal((await claim(env, s.deputy, report)).status, 200);
  assert.equal((await resolve(env, s.boss, report)).status, 200);
});

test("disabled refuses new claims but still lets an old one be released", async () => {
  const { env, db, report, s } = await world("disabled");
  assert.equal((await claim(env, s.deputy, report)).status, 409);
  db.prepare("INSERT INTO report_claims (report_id, staff_id, claimed_at) VALUES (?, (SELECT id FROM users WHERE username = 'rcdeputy'), ?)").run(report, now());
  assert.equal((await claim(env, s.boss, report, "DELETE")).status, 200);
  assert.equal((await resolve(env, s.boss, report)).status, 200);
});

test("required: only the claim holder can resolve", async () => {
  const { env, report, s } = await world("required");
  assert.equal((await resolve(env, s.boss, report)).status, 409);
  assert.equal((await claim(env, s.deputy, report)).status, 200);
  assert.equal((await resolve(env, s.boss, report)).status, 409);
  assert.equal((await resolve(env, s.deputy, report)).status, 200);
});

test("the claim control follows the mode", () => {
  const document = makeFakeDocument();
  const buttons = (report: Parameters<typeof createClaimControl>[1]) => Array.from(asFake(createClaimControl(document, report)).querySelectorAll("button")).map((b) => b.dataset.action);
  assert.deepEqual(buttons({ id: 1, claiming: "disabled", claim: null }), []);
  assert.deepEqual(buttons({ id: 1, claiming: "disabled", claim: { username: "x" } }), ["report-release"]);
  assert.deepEqual(buttons({ id: 1, claiming: "optional", claim: null }), ["report-claim"]);
  const required = createClaimControl(document, { id: 1, claiming: "required", claim: null });
  assert.ok(required.querySelector(".report-claim-hint"));
});
