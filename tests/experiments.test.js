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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ARM_A, ARM_B, EXPERIMENTS, OPEN_SIGNUPS, EXPERIMENT_SEEN_PREFIX, EXPERIMENT_VOTED_PREFIX, armFor, armsForUser, armsForVisitor, bucketFor,
  clearRunMarkers, experimentEntry, experimentsLive, readState, readTally, recordExposure, recordVote, writeState,
} from "../api/core/experiments.js";
import { MIN_EXPOSED_PER_ARM, results, wilson } from "../api/core/experiment-results.js";
import { testEnv } from "./helpers/d1.js";

const PEPPER = "test-pepper-not-real";

function liveEnv(registry = [experimentEntry({ id: "demo", ready: true })]) {
  const env = testEnv({ EXPERIMENTS: "on", PASSWORD_PEPPER: PEPPER, __experimentRegistry: registry });
  env.FORUM_DB.migrate();
  return env;
}

const keysWith = (env, prefix) => env.FORUM_DB.prepare("SELECT key, value FROM site_settings WHERE key LIKE ?")
  .bind(prefix + "%").all().then(({ results: found }) => found);

test("every real experiment is off until the owner starts it, and has its words", async () => {
  const words = JSON.parse(readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8"));
  const env = liveEnv(null);
  for (const { id, labelKey, descriptionKey } of EXPERIMENTS) {
    assert.deepEqual([(await readState(env, id)).on, typeof words[labelKey], typeof words[descriptionKey]], [false, "string", "string"], id);
  }
  assert.deepEqual(await armsForVisitor(env, "some-network"), {});
});

test("an experiment on visitors never puts a member in a group, and runs only on release", async () => {
  const env = liveEnv(null);
  await writeState(env, OPEN_SIGNUPS, { on: true, share: 100, started: 1 });
  assert.deepEqual(await armsForVisitor(env, "some-network"), { [OPEN_SIGNUPS]: ARM_B });
  assert.deepEqual(await armsForUser(env, 3), {});
  assert.deepEqual(await armsForVisitor({ ...env, EXPERIMENTS: "off" }, "some-network"), {});
  assert.deepEqual(await armsForVisitor({ ...env, EXPERIMENTS: "", SITE_ORIGIN: "https://beta.wempos-forum.com" }, "some-network"), {});
});

test("experiments run only on release unless forced", () => {
  assert.equal(experimentsLive({ SITE_ORIGIN: "https://wempos-forum.com/" }), true);
  assert.equal(experimentsLive({ SITE_ORIGIN: "https://beta.wempos-forum.com" }), false);
  assert.equal(experimentsLive({}), false);
  assert.equal(experimentsLive({ EXPERIMENTS: " ON " }), true);
  assert.equal(experimentsLive({ EXPERIMENTS: "off", SITE_ORIGIN: "https://wempos-forum.com" }), false);
});

test("a member's bucket stays put and reshuffles on a restart", async () => {
  assert.equal(await bucketFor("demo", 100, 7), await bucketFor("demo", 100, 7));
  const first = await Promise.all(Array.from({ length: 40 }, (_, i) => bucketFor("demo", 100, i + 1)));
  const restarted = await Promise.all(Array.from({ length: 40 }, (_, i) => bucketFor("demo", 200, i + 1)));
  assert.notDeepEqual(first, restarted);
  for (const bucket of first) assert.ok(bucket >= 0 && bucket < 100);
});

test("share 0 and 100 are exact, 50 splits roughly in half", async () => {
  const ids = Array.from({ length: 400 }, (_, i) => i + 1);
  const armsAt = (share) => Promise.all(ids.map((id) => armFor("demo", { on: true, share, started: 1 }, id)));
  assert.ok((await armsAt(0)).every((arm) => arm === ARM_A));
  assert.ok((await armsAt(100)).every((arm) => arm === ARM_B));
  const inB = (await armsAt(50)).filter((arm) => arm === ARM_B).length;
  assert.ok(inB > 140 && inB < 260, `arm b got ${inB} of 400`);
});

test("guests, stopped runs and bad ids get arm a", async () => {
  const running = { on: true, share: 100, started: 5 };
  for (const userId of [0, -3, "x", null, 1.5]) assert.equal(await armFor("demo", running, userId), ARM_A);
  assert.equal(await armFor("demo", { ...running, on: false }, 9), ARM_A);
  assert.equal(await armFor("demo", { ...running, started: null }, 9), ARM_A);
});

test("state reads defaults, round-trips and clamps the share", async () => {
  const env = liveEnv();
  assert.deepEqual(await readState(env, "demo"), { on: false, share: 50, started: null });
  await writeState(env, "demo", { on: true, share: 250, started: 42 });
  assert.deepEqual(await readState(env, "demo"), { on: true, share: 100, started: 42 });
});

test("arm maps: only live, running and ready experiments; empty off release", async () => {
  const env = liveEnv([experimentEntry({ id: "demo", ready: true }), experimentEntry({ id: "draft" })]);
  await writeState(env, "demo", { on: true, share: 100, started: 1 });
  await writeState(env, "draft", { on: true, share: 100, started: 1 });
  assert.deepEqual(await armsForUser(env, 3), { demo: ARM_B });
  assert.deepEqual(await armsForUser(env, null), {});
  assert.deepEqual(await armsForUser({ ...env, EXPERIMENTS: "off" }, 3), {});
});

test("votes count once per member per run and keep no link to the voter", async () => {
  const env = liveEnv();
  const state = { on: true, share: 50, started: 10 };
  assert.equal(await recordVote(env, "demo", state, 3, ARM_B, "up"), true);
  assert.equal(await recordVote(env, "demo", state, 3, ARM_B, "down"), false);
  assert.equal(await recordVote(env, "demo", state, 4, ARM_B, "up"), true);
  assert.equal(await recordVote(env, "demo", state, 5, ARM_A, "down"), true);
  assert.deepEqual(await readTally(env, "demo", 10), { started: 10, a: { up: 0, down: 1 }, b: { up: 2, down: 0 } });
  const markers = await keysWith(env, EXPERIMENT_VOTED_PREFIX);
  assert.equal(markers.length, 3);
  for (const { key, value } of markers) {
    assert.match(key, /^experiment_voted\.demo\.[0-9a-f]{64}$/);
    assert.equal(value, "1");
  }
  await assert.rejects(recordVote(env, "demo", state, 6, "c", "up"), TypeError);
});

test("a restarted run starts a fresh tally", async () => {
  const env = liveEnv();
  await recordVote(env, "demo", { started: 10 }, 3, ARM_A, "up");
  await recordVote(env, "demo", { started: 20 }, 3, ARM_A, "down");
  assert.deepEqual(await readTally(env, "demo", 20), { started: 20, a: { up: 0, down: 1 }, b: { up: 0, down: 0 } });
  assert.deepEqual((await readTally(env, "demo", 10)).a, { up: 0, down: 0 });
});

test("exposure is logged once per run with only arm and time, and a restart clears markers", async () => {
  const env = liveEnv();
  const state = { started: 10 };
  assert.equal(await recordExposure(env, "demo", state, 3, ARM_B), true);
  assert.equal(await recordExposure(env, "demo", state, 3, ARM_B), false);
  await recordVote(env, "demo", state, 3, ARM_B, "up");
  const [seen] = await keysWith(env, EXPERIMENT_SEEN_PREFIX);
  assert.deepEqual(Object.keys(JSON.parse(seen.value)).sort(), ["arm", "at"]);
  await clearRunMarkers(env, "demo");
  assert.equal((await keysWith(env, EXPERIMENT_SEEN_PREFIX)).length, 0);
  assert.equal((await keysWith(env, EXPERIMENT_VOTED_PREFIX)).length, 0);
});

test("markers can't be made without the pepper", async () => {
  const env = liveEnv();
  delete env.PASSWORD_PEPPER;
  await assert.rejects(recordExposure(env, "demo", { started: 1 }, 3, ARM_A), /PASSWORD_PEPPER/);
});

test("wilson intervals stay in 0..1 and bracket the rate", () => {
  assert.equal(wilson(0, 0), null);
  for (const [hits, total] of [[0, 10], [10, 10], [3, 7], [50, 100]]) {
    const { rate, low, high } = wilson(hits, total);
    assert.ok(low >= 0 && high <= 1 && low <= rate && rate <= high);
  }
});

test("results count exposed members per arm only", async () => {
  const env = liveEnv();
  env.FORUM_DB.exec("PRAGMA foreign_keys = OFF");
  const started = 1000;
  const now = started + 10 * 86400;
  const insertPost = (author, at) => env.FORUM_DB.prepare(
    "INSERT INTO posts (author_id, body, created_at) VALUES (?, 'hi', ?)").bind(author, at).runSync();
  // Member 1 saw arm b early and posted twice, once 2 days later; member 2
  // saw arm a and only reacted; member 3 posted but never saw anything.
  env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0), (?, ?, 0)")
    .bind(...await seenRows(env, started, [[1, ARM_B, started + 10], [2, ARM_A, now - 100]])).runSync();
  insertPost(1, started + 20);
  insertPost(1, started + 2 * 86400 + 20);
  insertPost(3, started + 30);
  env.FORUM_DB.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (1, 2, 'like', ?)")
    .bind(now - 50).runSync();
  const report = await results(env, "demo", { started }, now);
  assert.equal(report.arms.b.exposed, 1);
  assert.equal(report.arms.b.contributors, 1);
  assert.equal(report.arms.b.postsPerContributor, 2);
  assert.equal(report.arms.b.returnRate.rate, 1);
  assert.equal(report.arms.a.exposed, 1);
  assert.equal(report.arms.a.contributors, 0);
  assert.equal(report.arms.a.reactionsPerActive, 1);
  assert.equal(report.arms.a.returnRate, null);
  assert.equal(report.enough, MIN_EXPOSED_PER_ARM <= 1);
  assert.equal(report.capped, false);
  assert.ok(!JSON.stringify(report).includes('"id"'));
});

async function seenRows(env, started, entries) {
  const { runMarkerKeyer } = await import("../api/core/experiments.js");
  const keyFor = await runMarkerKeyer(env, "seen", "demo", started);
  const out = [];
  for (const [userId, arm, at] of entries) out.push(await keyFor(userId), JSON.stringify({ arm, at }));
  return out;
}
