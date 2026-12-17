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

// A/B experiments framework (owner ask 2026-12-16, "only on release"):
// sticky blind buckets, release-only gate, owner-only switch and results,
// split locked during a run, exposure logging, aggregate-only results with
// uncertainty, and markers that can't be traced back to a member.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";
import {
  ARM_A, ARM_B, EXPERIMENTS, EXPERIMENT_TALLY_PREFIX, PRODUCTION_ORIGIN, armFor, armsForUser, bucketFor,
  clearRunMarkers, experimentEntry, experimentsLive, readState, readTally, recordExposure, recordVote,
  runMarkerKeyer, writeState,
} from "../api/core/experiments.ts";
import { MIN_EXPOSED_PER_ARM, results, wilson } from "../api/core/experiment-results.ts";

const DAY = 86400;
const ID = "test-ready";
const DRAFT = "test-draft";
const REGISTRY = Object.freeze([
  experimentEntry({ id: ID, labelKey: "experiments.none", descriptionKey: "experiments.none", ready: true }),
  experimentEntry({ id: DRAFT, labelKey: "experiments.none", descriptionKey: "experiments.none" }),
]);
const testEnv = (overrides = {}) => ({ ...makeEnv(overrides), __experimentRegistry: REGISTRY });

type Person = Awaited<ReturnType<typeof person>>;
let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ab" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const settingRows = (env: TestEnv, prefix: string) =>
  env.__sqlite.prepare("SELECT key, value FROM site_settings WHERE key LIKE ?").all(prefix + "%") as { key: string; value: string }[];

test("the real registry is empty: Flatmoji was scrapped, Twemoji stays", () => {
  assert.deepEqual(EXPERIMENTS, []);
});

test("experiments are live only on release unless forced", () => {
  assert.equal(experimentsLive({ SITE_ORIGIN: PRODUCTION_ORIGIN }), true);
  assert.equal(experimentsLive({ SITE_ORIGIN: PRODUCTION_ORIGIN + "/" }), true);
  assert.equal(experimentsLive({ SITE_ORIGIN: "https://beta.wempos-forum.com" }), false);
  assert.equal(experimentsLive({}), false);
  assert.equal(experimentsLive({ SITE_ORIGIN: "https://beta.wempos-forum.com", EXPERIMENTS: "on" }), true);
  assert.equal(experimentsLive({ SITE_ORIGIN: PRODUCTION_ORIGIN, EXPERIMENTS: "off" }), false);
});

test("main's wrangler.toml is beta config, so experiments stay inert there", async () => {
  const { readFile } = await import("node:fs/promises");
  const toml = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  const origin = toml.match(/^SITE_ORIGIN\s*=\s*"([^"]+)"/m)?.[1];
  const forced = toml.match(/^EXPERIMENTS\s*=\s*"([^"]+)"/m)?.[1];
  assert.equal(experimentsLive({ SITE_ORIGIN: origin, EXPERIMENTS: forced }), origin === PRODUCTION_ORIGIN);
});

test("buckets are sticky per member and reshuffle on restart", async () => {
  const first = await bucketFor(ID, 1000, 42);
  assert.equal(await bucketFor(ID, 1000, 42), first);
  assert.ok(first >= 0 && first < 100);
  const shuffled = [];
  for (let user = 1; user <= 50; user += 1) shuffled.push((await bucketFor(ID, 1000, user)) === (await bucketFor(ID, 2000, user)));
  assert.ok(shuffled.includes(false), "a restart moves at least some members");
});

test("overlapping experiments split members independently", async () => {
  const same = [];
  for (let user = 1; user <= 50; user += 1) same.push((await bucketFor(ID, 1000, user)) === (await bucketFor(DRAFT, 1000, user)));
  assert.ok(same.includes(false), "the experiment id is part of the hash");
});

test("share splits members roughly as asked; 0 and 100 are exact", async () => {
  const state = (share: number) => ({ on: true, share, started: 1234 });
  let inB = 0;
  for (let user = 1; user <= 2000; user += 1) if ((await armFor(ID, state(30), user)) === ARM_B) inB += 1;
  assert.ok(inB > 2000 * 0.25 && inB < 2000 * 0.35, `30% share put ${inB} of 2000 in b`);
  for (let user = 1; user <= 50; user += 1) {
    assert.equal(await armFor(ID, state(0), user), ARM_A);
    assert.equal(await armFor(ID, state(100), user), ARM_B);
  }
});

test("guests, stopped runs and bad ids always get arm a", async () => {
  assert.equal(await armFor(ID, { on: true, share: 100, started: 1 }, null), ARM_A);
  assert.equal(await armFor(ID, { on: true, share: 100, started: 1 }, "nope"), ARM_A);
  assert.equal(await armFor(ID, { on: false, share: 100, started: 1 }, 7), ARM_A);
  assert.equal(await armFor(ID, { on: true, share: 100, started: null }, 7), ARM_A);
});

test("beta hands every member an empty arm map even when a run is on", async () => {
  const env = testEnv();
  await writeState(env, ID, { on: true, share: 100, started: now() });
  assert.deepEqual(await armsForUser({ ...env, SITE_ORIGIN: "https://beta.wempos-forum.com" }, 5), {});
  assert.deepEqual(await armsForUser({ ...env, EXPERIMENTS: "on" }, 5), { [ID]: ARM_B });
});

test("an experiment that isn't ready is never served", async () => {
  const env = testEnv({ EXPERIMENTS: "on" });
  await writeState(env, DRAFT, { on: true, share: 100, started: now() });
  assert.deepEqual(await armsForUser(env, 5), {});
});

test("votes count once per member per run and store no link to the voter", async () => {
  const env = testEnv();
  const state = { on: true, share: 50, started: 5000 };
  assert.equal(await recordVote(env, ID, state, 9, ARM_B, "up"), true);
  assert.equal(await recordVote(env, ID, state, 9, ARM_B, "down"), false, "second vote ignored");
  assert.equal(await recordVote(env, ID, state, 10, ARM_A, "down"), true);
  const tally = await readTally(env, ID, 5000);
  assert.deepEqual([tally.a, tally.b], [{ up: 0, down: 1 }, { up: 1, down: 0 }]);
  for (const row of settingRows(env, "experiment_voted.")) {
    assert.equal(row.value, "1", "the marker holds no vote");
    assert.ok(!row.key.includes(":9") && !row.key.endsWith(".9"), "the marker is not the raw user id");
  }
  const fresh = { ...state, started: 6000 };
  assert.equal(await recordVote(env, ID, fresh, 9, ARM_A, "up"), true);
  assert.deepEqual((await readTally(env, ID, 6000)).a, { up: 1, down: 0 });
  assert.equal(JSON.parse(settingRows(env, EXPERIMENT_TALLY_PREFIX)[0]?.value ?? "").started, 6000);
});

test("exposure is logged once per run, holds only arm + time, and restarts clear it", async () => {
  const env = testEnv();
  const state = { on: true, share: 50, started: 7000 };
  assert.equal(await recordExposure(env, ID, state, 11, ARM_B), true);
  assert.equal(await recordExposure(env, ID, state, 11, ARM_B), false, "first sighting only");
  const rows = settingRows(env, "experiment_seen.");
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(rows[0]?.value ?? "")).sort(), ["arm", "at"]);
  assert.ok(!rows[0]?.key.endsWith(".11"), "the marker is not the raw user id");
  await recordVote(env, ID, state, 11, ARM_B, "up");
  await clearRunMarkers(env, ID);
  assert.equal(settingRows(env, "experiment_seen.").length, 0);
  assert.equal(settingRows(env, "experiment_voted.").length, 0);
});

test("wilson intervals stay inside 0..1 and bracket the rate", () => {
  assert.equal(wilson(0, 0), null);
  const half = wilson(50, 100) ?? assert.fail("wilson(50, 100)");
  assert.equal(half.rate, 0.5);
  assert.ok(half.low < 0.5 && half.high > 0.5 && half.low > 0.38 && half.high < 0.62);
  assert.equal(wilson(0, 10)?.low, 0);
  assert.equal(wilson(10, 10)?.high, 1);
});

async function expose(env: TestEnv, userId: number, arm: string, at: number, started: number) {
  const key = await (await runMarkerKeyer(env, "seen", ID, started))(userId);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
    .run(key, JSON.stringify({ arm, at }), at);
}

test("results count only exposed members, per group, aggregate only", async () => {
  const env = testEnv();
  const clock = now();
  const started = clock - 3 * DAY;
  const state = { on: true, share: 50, started };
  const [early, late, reactor, unseen] = [await person(env), await person(env), await person(env), await person(env)];
  await expose(env, early.id, ARM_A, started + 10, started);
  await expose(env, late.id, ARM_A, clock - 10, started);
  await expose(env, reactor.id, ARM_B, started + 10, started);
  const first = seedPost(env.__sqlite, { authorId: early.id, body: "hi" });
  seedPost(env.__sqlite, { authorId: early.id, body: "again", parentId: first });
  seedPost(env.__sqlite, { authorId: unseen.id, body: "never saw it" });
  env.__sqlite.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)")
    .run(first, reactor.id, started + 20);
  const out = await results(env, ID, state, clock);
  const { a, b } = out.arms;
  assert.equal(a.exposed, 2);
  assert.equal(a.contributors, 1);
  assert.equal(a.engagement?.rate, 0.5);
  assert.equal(a.postsPerContributor, 2);
  assert.equal(a.returnRate?.rate, 1, "came back a day after first seeing it");
  assert.equal(a.early?.rate, 1);
  assert.equal(a.late?.rate, 0);
  assert.equal(b.exposed, 1);
  assert.equal(b.contributors, 0);
  assert.equal(b.postsPerContributor, null);
  assert.equal(b.reactionsPerActive, 1);
  assert.equal(b.returnRate?.rate, 0);
  assert.equal(b.late, null);
  assert.equal(out.enough, false, `needs ${MIN_EXPOSED_PER_ARM} per group`);
  assert.equal(out.capped, false);
  assert.deepEqual(Object.keys(out.arms).sort(), ["a", "b"], "no member list");
  assert.deepEqual(Object.keys(a).sort(), [
    "contributors", "early", "engagement", "exposed", "late", "postsPerContributor", "reactionsPerActive", "returnRate",
  ]);
});

test("routes: owner-only desk, split lock, exposure and votes", async () => {
  const env = testEnv({ EXPERIMENTS: "on" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  const guest = await call(env, "/api/experiments", {});
  assert.equal(guest.status, 200);
  assert.deepEqual(((await guest.json()) as { arms: unknown }).arms, {});
  assert.equal((await call(env, "/api/admin/experiments", { session: member.session })).status, 403);
  assert.equal((await call(env, "/api/admin/experiments", { session: staff.session })).status, 403, "results are owner-only");
  const list = await call(env, "/api/admin/experiments", { session: owner.session });
  assert.equal(list.status, 200);
  const body = (await list.json()) as { live: boolean; minExposed: number; experiments: { id: string }[] };
  assert.equal(body.live, true);
  assert.equal(body.minExposed, MIN_EXPOSED_PER_ARM);
  assert.deepEqual(body.experiments.map((experiment) => experiment.id), [ID, DRAFT]);
  const put = (who: Person, id: string, payload: unknown) => call(env, `/api/admin/experiments/${id}`, { method: "PUT", session: who.session, body: payload });
  const post = (id: string, kind: string, payload: unknown) => call(env, `/api/experiments/${id}/${kind}`, { method: "POST", session: member.session, body: payload });
  assert.equal((await put(staff, ID, { share: 20 })).status, 403);
  assert.equal((await put(owner, ID, { share: 101 })).status, 400);
  assert.equal((await put(owner, ID, { on: "yes" })).status, 400);
  assert.equal((await put(owner, DRAFT, { on: true })).status, 409, "not ready yet");
  assert.equal((await put(owner, "nope", {})).status, 404);
  assert.equal((await post(ID, "seen", {})).status, 409, "not running");
  assert.equal((await put(owner, ID, { share: 100 })).status, 200, "the split is free before a run");
  assert.equal((await put(owner, ID, { on: true })).status, 200);
  const started = (await readState(env, ID))?.started ?? assert.fail("run should have started");
  assert.ok(Number.isInteger(started));
  assert.equal((await put(owner, ID, { share: 40 })).status, 409, "the split is locked during a run");
  assert.equal((await put(owner, ID, { on: false })).status, 200, "pausing is fine");
  assert.equal((await readState(env, ID)).started, started, "a pause keeps the run");
  assert.equal((await put(owner, ID, { on: true })).status, 200);
  const seen = await post(ID, "seen", {});
  assert.equal(seen.status, 200);
  assert.deepEqual(await seen.json(), { ok: true, counted: true });
  assert.equal(((await (await post(ID, "seen", {})).json()) as { counted: boolean }).counted, false);
  assert.equal((await post(ID, "vote", { vote: "meh" })).status, 400);
  assert.equal(((await (await post(ID, "vote", { vote: "up" })).json()) as { counted: boolean }).counted, true);
  const results = ((await (await call(env, "/api/admin/experiments", { session: owner.session })).json()) as {
    experiments: { results: { arms: Record<string, { exposed: number }>; votes: Record<string, { up: number }> } }[];
  }).experiments[0]?.results ?? assert.fail("no results");
  assert.equal(results.arms.b?.exposed, 1, "100% share puts the member in b");
  assert.equal(results.votes.b?.up, 1);
  env.__sqlite.prepare("UPDATE site_settings SET value = json_set(value, '$.started', ?) WHERE key = ?").run(started - 5, "experiment." + ID);
  assert.equal((await put(owner, ID, { restart: true, share: 40 })).status, 200, "start over may change the split");
  const after = await readState(env, ID);
  assert.equal(after?.share, 40);
  assert.ok(after?.started != null && after.started > started - 5, "a fresh run");
  assert.equal(settingRows(env, "experiment_seen.").length, 0, "old exposures cleared");
  assert.equal((await put(owner, ID, { on: false, restart: true })).status, 200);
  assert.equal((await readState(env, ID)).started, null, "restarting while off waits for the next switch-on");
});
