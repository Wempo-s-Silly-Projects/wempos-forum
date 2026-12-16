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
// sticky blind buckets, release-only gate, owner-only switch, counts-only
// results and a vote tally that can't be traced back to a member.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.mjs";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.mjs";
import {
  ARM_A, ARM_B, EXPERIMENTS, EXPERIMENT_TALLY_PREFIX, PRODUCTION_ORIGIN, armFor, armsForUser, bucketFor,
  experimentsLive, readState, readTally, recordVote, results, writeState,
} from "../api/core/experiments.mjs";

let counter = 0;
async function person(env, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ab" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ID = EXPERIMENTS[0].id;
const settingRows = (env, prefix) =>
  env.__sqlite.prepare("SELECT key, value FROM site_settings WHERE key LIKE ?").all(prefix + "%");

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

test("share splits members roughly as asked; 0 and 100 are exact", async () => {
  const state = (share) => ({ on: true, share, started: 1234 });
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
  const env = makeEnv();
  await writeState(env, ID, { on: true, share: 100, started: now() });
  assert.deepEqual(await armsForUser({ ...env, SITE_ORIGIN: "https://beta.wempos-forum.com" }, 5), {});
});

test("an experiment that isn't ready is never served", async () => {
  const env = makeEnv({ EXPERIMENTS: "on" });
  await writeState(env, ID, { on: true, share: 100, started: now() });
  assert.equal(EXPERIMENTS[0].ready, false, "flatmoji-v2 stays not-ready until its art lands");
  assert.deepEqual(await armsForUser(env, 5), {});
});

test("votes count once per member per run and store no link to the voter", async () => {
  const env = makeEnv();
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
  // A new run starts a fresh tally.
  const fresh = { ...state, started: 6000 };
  assert.equal(await recordVote(env, ID, fresh, 9, ARM_A, "up"), true);
  assert.deepEqual((await readTally(env, ID, 6000)).a, { up: 1, down: 0 });
  assert.equal(JSON.parse(settingRows(env, EXPERIMENT_TALLY_PREFIX)[0].value).started, 6000);
});

test("results split activity since the start by arm, counts only", async () => {
  const env = makeEnv();
  const started = now() - 10;
  const a = await person(env);
  const b = await person(env);
  const state = { on: true, share: 50, started };
  // Find one member per arm deterministically by picking the share.
  const armA = await armFor(ID, state, a.id);
  const armB = await armFor(ID, state, b.id);
  const post = seedPost(env.__sqlite, { authorId: a.id, body: "hi" });
  seedPost(env.__sqlite, { authorId: a.id, body: "reply", parentId: post });
  seedPost(env.__sqlite, { authorId: b.id, body: "yo" });
  const out = await results(env, ID, state);
  const total = (key) => out.arms.a[key] + out.arms.b[key];
  assert.equal(total("members"), 2);
  assert.equal(total("posts"), 2);
  assert.equal(total("replies"), 1);
  assert.equal(out.arms[armA].replies, 1);
  assert.ok(out.arms[armB].posts >= 1);
  assert.equal(out.capped, false);
  assert.deepEqual(Object.keys(out.arms).sort(), ["a", "b"], "only per-arm counts, no member list");
  for (const arm of Object.values(out.arms)) assert.deepEqual(Object.keys(arm).sort(), ["members", "posts", "reactions", "replies"]);
});

test("routes: guests get {}, staff can read, only the owner can switch", async () => {
  const env = makeEnv({ EXPERIMENTS: "on" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  const guest = await call(env, "/api/experiments", {});
  assert.equal(guest.status, 200);
  assert.deepEqual((await guest.json()).arms, {});
  assert.equal((await call(env, "/api/admin/experiments", { session: member.session })).status, 403);
  const list = await call(env, "/api/admin/experiments", { session: staff.session });
  assert.equal(list.status, 200);
  const body = await list.json();
  assert.equal(body.live, true);
  assert.equal(body.experiments[0].id, ID);
  assert.equal(body.experiments[0].on, false);
  const put = (who, payload) => call(env, `/api/admin/experiments/${ID}`, { method: "PUT", session: who.session, body: payload });
  assert.equal((await put(staff, { share: 20 })).status, 403);
  assert.equal((await put(owner, { share: 101 })).status, 400);
  assert.equal((await put(owner, { on: "yes" })).status, 400);
  assert.equal((await put(owner, { on: true })).status, 409, "not ready yet");
  const shared = await put(owner, { share: 20 });
  assert.equal(shared.status, 200);
  assert.equal((await readState(env, ID)).share, 20);
  assert.equal((await call(env, "/api/admin/experiments/nope", { method: "PUT", session: owner.session, body: {} })).status, 404);
  assert.equal((await call(env, `/api/experiments/${ID}/vote`, { method: "POST", session: member.session, body: { vote: "up" } })).status, 409);
  assert.equal((await call(env, `/api/experiments/${ID}/vote`, { method: "POST", session: member.session, body: { vote: "meh" } })).status, 400);
});
