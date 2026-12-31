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

// Forums where the removal clock doesn't run: its tables (0180) aren't there
// yet, or they are and REMOVAL_CLOCK isn't "on", like the live site. The form,
// the owner's list, uploads and the minute tick work as they did before it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isTakenDownHash } from "../api/attachments.js";
import { runRemovalClock } from "../api/removal-clock.js";
import { handleRemovalEmail } from "../api/removal-email.js";
import { runScheduledJobs } from "../api/scheduled.js";
import { call, forgeSession, makeEnv, now, seedPost, seedUser } from "./helpers/removal.js";

const HASH = "a".repeat(64);
const HOUR = 3600;

const OFF = [
  ["without 0180", { REMOVAL_CLOCK: "on" }, { clock: false }],
  ["with the switch not set", { REMOVAL_CLOCK: undefined }, {}],
  ["with the switch off", { REMOVAL_CLOCK: "off" }, {}],
];

async function setup(vars, tables) {
  const env = makeEnv({ REMOVAL_DRILLS: "on", ...vars }, tables);
  const owner = seedUser(env.sqlite, { username: "owner", role: "admin" });
  const member = seedUser(env.sqlite, { username: "member" });
  const post = seedPost(env.sqlite, { authorId: member, body: "pic" });
  env.sqlite.prepare("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES ('a1', ?, ?, ?, 'image/png', 'v1', 'approved', ?)").run(post, member, now(), HASH);
  return { env, post, owner: forgeSession(env.sqlite, owner), guest: forgeSession(env.sqlite, null) };
}

for (const [name, vars, tables] of OFF) {
  test(`${name} a request is filed, listed, removed and its picture blocked`, async () => {
    const { env, post, owner, guest } = await setup(vars, tables);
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

  test(`${name} the minute tick and the daily run log no clock failure`, async (t) => {
    const { env } = await setup(vars, tables);
    const logged = t.mock.method(console, "error", () => {});
    for (const cron of ["* * * * *", "17 3 * * *"]) await runScheduledJobs(cron, env, async () => new Response("{}"));
    const lines = logged.mock.calls.map(({ arguments: words }) => words.join(" ")).filter((line) => /removal|fingerprint/.test(line));
    assert.deepEqual(lines, []);
  });

  test(`${name} an emailed request is refused for now, so the sender's mail server tries again`, async (t) => {
    const { env } = await setup(vars, tables);
    t.mock.method(console, "error", () => {});
    const message = { from: "sam@example.com", to: "help@forum.test", headers: new Headers(), raw: new Blob(["Subject: x\r\n\r\nhi"]).stream() };
    await assert.rejects(handleRemovalEmail(message, env, undefined), /not filed/);
  });
}

test("requests that came in with the switch off ring first once it's on, and nothing is hidden for a full day", async () => {
  const { env, post, guest } = await setup({ REMOVAL_CLOCK: "off" }, {});
  const asked = await call(env, "/api/take-it-down", { method: "POST", session: guest, body: { locations: `/posts/${post}`, actingFor: "self", goodFaith: true, signature: "Jo Doe", contact: "jo@example.test" } });
  const { id, dueAt } = await asked.json();
  const request = () => env.sqlite.prepare("SELECT * FROM ncii_requests WHERE id = ?").get(id);
  const seen = () => env.sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(post).visibility;
  const later = now() + 60 * HOUR;
  await runRemovalClock(env, later);
  assert.deepEqual([request().next_alert_at, request().alert_step, seen()], [null, 0, "public"], "nothing runs while it's off");

  env.REMOVAL_CLOCK = "on";
  await runRemovalClock(env, later);
  assert.equal(request().alert_step, 1, "people hear about it in the first minute");
  await runRemovalClock(env, later + 23 * HOUR);
  assert.equal(seen(), "public");
  await runRemovalClock(env, later + 25 * HOUR);
  assert.equal(seen(), "hidden");
  assert.equal(new Date(request().due_at * 1000).toISOString(), dueAt, "the law's 48 hours still count from when it arrived");
});

test("what the clock hid stays hidden when it's switched off", async () => {
  const { env } = await setup({ REMOVAL_CLOCK: "on" }, {});
  const at = now();
  env.sqlite.prepare("INSERT INTO ncii_requests (locations, details, acting_for, good_faith, signature, contact, created_at, due_at) VALUES ('/posts/1', '', 'self', 1, 'Jo', 'jo@example.test', ?, ?)").run(at, at + 48 * HOUR);
  env.sqlite.prepare("INSERT INTO removal_targets (request_id, image_key, revoked, created_at) VALUES (1, ?, 1, ?)").run(HASH, at);
  assert.equal(await isTakenDownHash(env, HASH), true);
  env.REMOVAL_CLOCK = "off";
  assert.equal(await isTakenDownHash(env, HASH), true);
});

test("wrangler.toml switches the clock on for beta and nowhere else", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const sections = toml.split(/^(?=\[)/m).filter((section) => /^REMOVAL_CLOCK\s*=/m.test(section));
  assert.deepEqual(sections.map((section) => section.split("\n")[0]), ["[env.beta.vars]"]);
});
