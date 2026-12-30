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

// Avatar bytes in R2 on the MEDIA_STEP switch (api/avatar-media.js,
// migration 0145). The MEDIA bucket is an in-memory fake with the R2Bucket
// calls the code uses; put checks the sha256 option like R2 does.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.js";
import { runAvatarMediaTick } from "../api/avatar-media.js";
import { flushR2Usage, resetR2UsageForTests } from "../api/core/media-store.js";
import { call, fakeBucket, forgeSession, makeEnv, ORIGIN, png, seedUser, sha, ZERO_TICK } from "./helpers/media.js";

const ctx = { waitUntil() {} };
const hexOf = (bytes) => Buffer.from(bytes).toString("hex");

function setVars(env, vars) {
  const bag = env;
  for (const [name, value] of Object.entries(vars)) {
    if (value === null) delete bag[name];
    else bag[name] = value;
  }
}

async function world(step = null, extra = {}) {
  resetR2UsageForTests();
  const env = makeEnv();
  const bucket = fakeBucket();
  const member = await seedUser(env.__sqlite, { username: "member" });
  const other = await seedUser(env.__sqlite, { username: "other" });
  const admin = await seedUser(env.__sqlite, { username: "boss", role: "moderator" });
  if (step !== null) setVars(env, { MEDIA: bucket, MEDIA_STEP: String(step), ...extra });
  return {
    env, bucket, member, other, admin,
    memberSession: forgeSession(env.__sqlite, member),
    otherSession: forgeSession(env.__sqlite, other),
    adminSession: forgeSession(env.__sqlite, admin),
  };
}

async function upload(env, session, seed) {
  const form = new FormData();
  form.append("avatar", new File([png(seed)], "me.png", { type: "image/png" }));
  const headers = new Headers({ Cookie: session.cookie, Origin: ORIGIN, "X-CSRF-Token": session.csrf });
  const response = await worker.fetch(new Request(ORIGIN + "/api/me/avatar", { method: "POST", headers, body: form }), env, ctx);
  assert.equal(response.status, 200, await response.clone().text());
  const body = await response.json();
  return { status: body.avatarStatus, version: body.avatarUrl.split("?v=")[1] ?? "" };
}

// Approving names the version that was looked at, like the desk does.
async function decide(env, admin, userId, action, pendingVersion = userRow(env, userId).pending_avatar_version) {
  const response = await call(env, `/api/admin/avatars/${userId}/${action}`, {
    method: "POST", session: admin, body: pendingVersion ? { pendingVersion } : {},
  });
  assert.equal(response.status, 200, await response.clone().text());
}

async function serve(env, userId, session = null) {
  const response = await call(env, "/api/avatars/" + userId, { session });
  const body = hexOf(new Uint8Array(await response.arrayBuffer()));
  return { status: response.status, type: response.headers.get("Content-Type"), cache: response.headers.get("Cache-Control"), body };
}

function userRow(env, userId) {
  return { ...(env.__sqlite.prepare(
    "SELECT avatar_version, pending_avatar_version, length(avatar_data) AS alen, length(pending_avatar_data) AS plen, avatar_status FROM users WHERE id = ?",
  ).get(userId)) };
}
function ledger(env, userId) {
  const rows = env.__sqlite.prepare(
    "SELECT user_id, version, size, sha256 FROM r2_avatar_objects " + (userId ? "WHERE user_id = ? " : "") + "ORDER BY version",
  ).all(...(userId ? [userId] : []));
  return rows.map((row) => ({ ...row }));
}
function queued(env) {
  return (env.__sqlite.prepare("SELECT key FROM r2_deletions ORDER BY key").all()).map((row) => row.key);
}
const key = (userId, version) => `avatars/${userId}/v/${version}`;
// Lets the ten minutes an upload's queue entry waits go by.
function due(env) {
  env.__sqlite.prepare("UPDATE r2_deletions SET queued_at = 1").run();
}
// Drops the entries that uploads leave behind once a ledger row vouches for
// them, so what is left is what a change of avatar queued.
function settledQueue(env) {
  const named = new Set(ledger(env).map((row) => key(row.user_id, row.version)));
  return queued(env).filter((item) => !named.has(item));
}
function rearm(env) {
  env.__sqlite.prepare("UPDATE r2_avatar_copy_state SET finished_at = NULL, cursor = ''").run();
}
function d1Bytes(env, userId, column = "avatar_data") {
  return String((env.__sqlite.prepare(`SELECT hex(${column}) AS h FROM users WHERE id = ?`).get(userId)).h).toLowerCase();
}

test("step 0 (binding present): uploads stay in D1, nothing touches R2, the tick does nothing", async () => {
  const w = await world(0);
  await upload(w.env, w.memberSession, 1);
  await decide(w.env, w.adminSession, w.member, "approve");
  assert.deepEqual(ledger(w.env), []);
  assert.deepEqual(await runAvatarMediaTick(w.env), ZERO_TICK);
  const served = await serve(w.env, w.member);
  assert.equal(served.status, 200);
  assert.deepEqual(w.bucket.ops, { get: 0, put: 0, head: 0, delete: 0 });
});

test("step 1: the copy job copies approved and pending sets with verified SHA-256; D1 keeps every byte; reads stay D1", async () => {
  const w = await world(null);
  await upload(w.env, w.memberSession, 2);
  await decide(w.env, w.adminSession, w.member, "approve");
  await upload(w.env, w.memberSession, 3);
  const before = { pub: await serve(w.env, w.member), own: await serve(w.env, w.member, w.memberSession) };
  setVars(w.env, { MEDIA: w.bucket, MEDIA_STEP: "1" });
  const tick = await runAvatarMediaTick(w.env);
  assert.equal(tick.copied, 2);
  const row = userRow(w.env, w.member);
  for (const [version, column] of [[row.avatar_version, "avatar_data"], [row.pending_avatar_version, "pending_avatar_data"]]) {
    const object = w.bucket.objects.get(key(w.member, String(version))) ?? assert.fail("object in R2");
    assert.equal(hexOf(object), d1Bytes(w.env, w.member, column), "R2 bytes equal the D1 bytes");
    const entry = ledger(w.env, w.member).find((item) => item.version === version) ?? assert.fail("ledger row");
    assert.equal(entry.sha256, sha(object));
  }
  assert.ok(Number(row.alen) > 0 && Number(row.plen) > 0, "D1 keeps the bytes");
  const gets = w.bucket.ops.get;
  assert.deepEqual(await serve(w.env, w.member), before.pub);
  assert.deepEqual(await serve(w.env, w.member, w.memberSession), before.own);
  assert.equal(w.bucket.ops.get, gets, "step 1 never reads R2");
  // The pass finished: next tick rests; re-armed, copied sets are skipped.
  assert.deepEqual(await runAvatarMediaTick(w.env), ZERO_TICK);
  rearm(w.env);
  const puts = w.bucket.ops.put;
  assert.deepEqual(await runAvatarMediaTick(w.env), ZERO_TICK);
  assert.equal(w.bucket.ops.put, puts);
  // Never touches the old avatars/<id> objects.
  assert.ok([...w.bucket.objects.keys()].every((name) => name.includes("/v/")));
});

test("step 2: member upload goes to D1 and R2; approve keeps the same key; re-upload and reject queue the stale object", async () => {
  const w = await world(2);
  const first = await upload(w.env, w.memberSession, 4);
  assert.equal(first.status, "pending");
  assert.ok(Number(userRow(w.env, w.member).plen) > 0, "D1 keeps the bytes at step 2");
  const object = w.bucket.objects.get(key(w.member, first.version)) ?? assert.fail("object in R2");
  assert.equal(hexOf(object), d1Bytes(w.env, w.member, "pending_avatar_data"));
  assert.deepEqual(ledger(w.env).map((row) => row.version), [first.version]);
  const gets = w.bucket.ops.get;
  assert.equal((await serve(w.env, w.member, w.memberSession)).body, hexOf(object));
  assert.equal(w.bucket.ops.get, gets, "reads stay on D1 at step 2");

  // Re-upload while pending: the old pending version's ledger row goes and its key is queued.
  const second = await upload(w.env, w.memberSession, 5);
  assert.deepEqual(ledger(w.env).map((row) => row.version), [second.version]);
  assert.deepEqual(settledQueue(w.env), [key(w.member, first.version)]);

  // Approve: the pending version becomes avatar_version, same key, no copy.
  const puts = w.bucket.ops.put;
  await decide(w.env, w.adminSession, w.member, "approve", second.version);
  assert.equal(userRow(w.env, w.member).avatar_version, second.version);
  assert.deepEqual(ledger(w.env).map((row) => row.version), [second.version]);
  assert.equal(w.bucket.ops.put, puts);

  // Upload a third and reject it: its key is queued, the approved one stays.
  const third = await upload(w.env, w.memberSession, 6);
  await decide(w.env, w.adminSession, w.member, "reject");
  assert.deepEqual(ledger(w.env).map((row) => row.version), [second.version]);
  assert.deepEqual(settledQueue(w.env).sort(), [key(w.member, first.version), key(w.member, third.version)].sort());

  due(w.env);
  const tick = await runAvatarMediaTick(w.env);
  assert.equal(tick.deleted, 2);
  assert.deepEqual([...w.bucket.objects.keys()], [key(w.member, second.version)]);
  assert.deepEqual(queued(w.env), []);
  assert.equal((await serve(w.env, w.member)).status, 200);
});

test("step 2: an admin's upload is approved at once and replaces the old approved and pending versions", async () => {
  const w = await world(2);
  const first = await upload(w.env, w.adminSession, 7);
  assert.equal(first.status, "approved");
  assert.ok(Number(userRow(w.env, w.admin).alen) > 0);
  const second = await upload(w.env, w.adminSession, 8);
  assert.deepEqual(ledger(w.env, w.admin).map((row) => row.version), [second.version]);
  assert.deepEqual(settledQueue(w.env), [key(w.admin, first.version)]);
  await runAvatarMediaTick(w.env);
  assert.deepEqual([...w.bucket.objects.keys()], [key(w.admin, second.version)]);
});

test("step 3: reads come from R2 only for versions with a ledger row; a miss falls back to D1 and is counted", async () => {
  const w = await world(null);
  await upload(w.env, w.otherSession, 9);
  await decide(w.env, w.adminSession, w.other, "approve");
  const oldServed = await serve(w.env, w.other);
  setVars(w.env, { MEDIA: w.bucket, MEDIA_STEP: "3" });
  // An object under the key with no ledger row is never read (no blind reads).
  w.bucket.objects.set(key(w.other, String(userRow(w.env, w.other).avatar_version)), png(99));
  assert.deepEqual(await serve(w.env, w.other), oldServed);
  assert.equal(w.bucket.ops.get, 0);

  const fresh = await upload(w.env, w.memberSession, 10);
  await decide(w.env, w.adminSession, w.member, "approve");
  const served = await serve(w.env, w.member);
  assert.equal(served.status, 200);
  assert.equal(served.body, hexOf(w.bucket.objects.get(key(w.member, fresh.version)) ?? new Uint8Array()));
  assert.equal(w.bucket.ops.get, 1);

  w.bucket.objects.delete(key(w.member, fresh.version));
  const fallback = await serve(w.env, w.member);
  assert.deepEqual(fallback, served, "D1 still has the bytes at step 3");
  await flushR2Usage(w.env);
  const usage = w.env.__sqlite.prepare("SELECT d1_fallbacks FROM r2_usage").get();
  assert.equal(usage.d1_fallbacks, 1);
});

test("step 4: uploads keep only the X'' marker in D1; approve, re-upload, reject and admin auto-approve all work from R2", async () => {
  const plain = await world(null);
  await upload(plain.env, plain.memberSession, 11);
  const plainPending = await serve(plain.env, plain.member, plain.memberSession);
  await decide(plain.env, plain.adminSession, plain.member, "approve");
  const plainPublic = await serve(plain.env, plain.member);

  const w = await world(4);
  const first = await upload(w.env, w.memberSession, 11);
  const row = userRow(w.env, w.member);
  assert.equal(row.plen, 0, "zero-length marker, still NOT NULL");
  assert.equal(row.avatar_status, "pending");
  assert.deepEqual(await serve(w.env, w.member, w.memberSession), plainPending);
  assert.equal((await serve(w.env, w.member, w.otherSession)).status, 404);
  assert.equal((await serve(w.env, w.member, w.adminSession)).status, 200);
  assert.equal((await serve(w.env, w.member)).status, 404, "guests never see a pending avatar");
  await decide(w.env, w.adminSession, w.member, "approve", first.version);
  assert.equal(userRow(w.env, w.member).alen, 0);
  assert.deepEqual(await serve(w.env, w.member), plainPublic);

  const second = await upload(w.env, w.memberSession, 12);
  await decide(w.env, w.adminSession, w.member, "reject");
  assert.deepEqual(settledQueue(w.env), [key(w.member, second.version)]);
  assert.deepEqual(await serve(w.env, w.member), plainPublic, "the approved avatar is back");

  const boss = await upload(w.env, w.adminSession, 13);
  const bossAgain = await upload(w.env, w.adminSession, 14);
  assert.equal(userRow(w.env, w.admin).alen, 0);
  assert.ok(queued(w.env).includes(key(w.admin, boss.version)));
  assert.deepEqual(ledger(w.env, w.admin).map((item) => item.version), [bossAgain.version]);
  await runAvatarMediaTick(w.env);
  assert.deepEqual([...w.bucket.objects.keys()].sort(), [key(w.member, first.version), key(w.admin, bossAgain.version)].sort());
  assert.equal((await serve(w.env, w.admin)).status, 200);
});

test("step 4 move job: verified D1 bytes become the marker; a bad head() keeps them", async () => {
  const w = await world(null);
  await upload(w.env, w.memberSession, 15);
  await decide(w.env, w.adminSession, w.member, "approve");
  await upload(w.env, w.memberSession, 16);
  const before = { pub: await serve(w.env, w.member), own: await serve(w.env, w.member, w.memberSession) };

  const bad = fakeBucket({ corruptHead: true });
  setVars(w.env, { MEDIA: bad, MEDIA_STEP: "4" });
  const refused = await runAvatarMediaTick(w.env);
  assert.equal(refused.moved, 0);
  assert.equal(refused.failed, 2);
  assert.ok(Number(userRow(w.env, w.member).alen) > 0 && Number(userRow(w.env, w.member).plen) > 0);
  assert.deepEqual(ledger(w.env), []);
  due(w.env);
  assert.equal((await runAvatarMediaTick(w.env, false)).deleted, 0, "the avatars still exist, so their keys only wait");
  assert.equal(queued(w.env).length, 2);

  setVars(w.env, { MEDIA: w.bucket });
  rearm(w.env);
  const moved = await runAvatarMediaTick(w.env);
  assert.equal(moved.moved, 2);
  const row = userRow(w.env, w.member);
  assert.deepEqual([row.alen, row.plen], [0, 0]);
  assert.deepEqual(await serve(w.env, w.member), before.pub);
  assert.deepEqual(await serve(w.env, w.member, w.memberSession), before.own);
  for (const entry of ledger(w.env, w.member)) {
    assert.equal(entry.sha256, sha(w.bucket.objects.get(key(w.member, entry.version)) ?? new Uint8Array()));
  }
});

test("restore (step 3 + MEDIA_RESTORE=yes): marker rows get their bytes back after a SHA-256 check; ledger and objects stay", async () => {
  const w = await world(4);
  await upload(w.env, w.memberSession, 17);
  await decide(w.env, w.adminSession, w.member, "approve");
  await upload(w.env, w.otherSession, 18);
  const before = await serve(w.env, w.member);
  const otherKey = key(w.other, String(userRow(w.env, w.other).pending_avatar_version));
  w.bucket.objects.set(otherKey, png(77)); // corrupted object: never restored

  setVars(w.env, { MEDIA_STEP: "4", MEDIA_RESTORE: "yes" });
  assert.equal((await runAvatarMediaTick(w.env)).restored, 0, "no restore while step 4 runs");
  setVars(w.env, { MEDIA_STEP: "3" });
  const tick = await runAvatarMediaTick(w.env);
  assert.equal(tick.restored, 1);
  assert.equal(tick.failed, 1);
  assert.ok(Number(userRow(w.env, w.member).alen) > 0);
  assert.equal(userRow(w.env, w.other).plen, 0, "a SHA-256 mismatch keeps the marker");
  assert.equal(ledger(w.env).length, 2);

  setVars(w.env, { MEDIA_STEP: "2", MEDIA_RESTORE: null });
  const gets = w.bucket.ops.get;
  assert.deepEqual(await serve(w.env, w.member), before);
  assert.equal(w.bucket.ops.get, gets, "restored bytes serve from D1");
});

test("going back below step 3 without restore: marker rows with a ledger row still serve from R2", async () => {
  const w = await world(4);
  await upload(w.env, w.memberSession, 19);
  await decide(w.env, w.adminSession, w.member, "approve");
  const before = await serve(w.env, w.member);
  for (const step of ["2", "1", "0"]) {
    setVars(w.env, { MEDIA_STEP: step });
    assert.deepEqual(await serve(w.env, w.member), before);
  }
});

test("account deletion cascades the ledger and queues the objects; the tick deletes them", async () => {
  const w = await world(2);
  const approved = await upload(w.env, w.memberSession, 20);
  await decide(w.env, w.adminSession, w.member, "approve");
  const pending = await upload(w.env, w.memberSession, 21);
  w.env.__sqlite.prepare("DELETE FROM users WHERE id = ?").run(w.member);
  assert.deepEqual(ledger(w.env), []);
  assert.deepEqual(queued(w.env).sort(), [key(w.member, approved.version), key(w.member, pending.version)].sort());
  assert.equal((await runAvatarMediaTick(w.env)).deleted, 2);
  assert.equal(w.bucket.objects.size, 0);
});

test("the drain never touches old avatars/<id> keys or other kinds, and never deletes a version still named", async () => {
  const w = await world(2);
  const live = await upload(w.env, w.memberSession, 22);
  w.bucket.objects.set("avatars/" + w.member, png(1));
  w.bucket.objects.set("attachments/abc", png(2));
  const insert = w.env.__sqlite.prepare("INSERT OR REPLACE INTO r2_deletions (key, queued_at) VALUES (?, 1)");
  insert.run("avatars/" + w.member);
  insert.run("attachments/abc");
  insert.run(key(w.member, live.version)); // what a table rebuild could queue
  const tick = await runAvatarMediaTick(w.env);
  assert.equal(tick.deleted, 0);
  assert.ok(w.bucket.objects.has("avatars/" + w.member));
  assert.ok(w.bucket.objects.has("attachments/abc"));
  assert.ok(w.bucket.objects.has(key(w.member, live.version)));
  assert.deepEqual(queued(w.env).sort(), ["attachments/abc", "avatars/" + w.member].sort(), "other keys stay queued for their own drains");
});

test("usage guard refusal: uploads stay whole in D1 with no ledger row, at step 2 and step 4", async () => {
  for (const step of [2, 4]) {
    const w = await world(step, { R2_MAX_CLASS_A: "0" });
    const up = await upload(w.env, w.memberSession, 23);
    assert.equal(w.bucket.ops.put, 0);
    assert.deepEqual(ledger(w.env), []);
    assert.ok(Number(userRow(w.env, w.member).plen) > 0, "D1 bytes at step " + step);
    assert.equal((await serve(w.env, w.member, w.memberSession)).status, 200);
    assert.equal(up.status, "pending");
    // The copy job waits too.
    assert.equal((await runAvatarMediaTick(w.env)).moved, 0);
    assert.ok(Number(userRow(w.env, w.member).plen) > 0);
  }
});

test("a banned member's upload leaves nothing behind in R2", async () => {
  const w = await world(2);
  w.env.__sqlite.prepare("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', 1)").run(w.member);
  const form = new FormData();
  form.append("avatar", new File([png(24)], "me.png", { type: "image/png" }));
  const headers = new Headers({ Cookie: w.memberSession.cookie, Origin: ORIGIN, "X-CSRF-Token": w.memberSession.csrf });
  const response = await worker.fetch(new Request(ORIGIN + "/api/me/avatar", { method: "POST", headers, body: form }), w.env, ctx);
  assert.equal(response.status, 403);
  assert.equal(w.bucket.objects.size, 0);
  assert.deepEqual(ledger(w.env), []);
});

test("step 4: a waiting picture that was taken down since can't be approved, nor one R2 can't hand over", async () => {
  const { env, bucket, member, memberSession, adminSession } = await world(4);
  const { version } = await upload(env, memberSession, 7);
  assert.equal(d1Bytes(env, member, "pending_avatar_data"), "", "only the marker is in D1");
  const approve = () => call(env, `/api/admin/avatars/${member}/approve`, { method: "POST", session: adminSession, body: { pendingVersion: version } });
  env.__sqlite.prepare("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)").run(sha(png(7)));
  assert.equal((await approve()).status, 409);
  assert.equal(userRow(env, member).avatar_status, "pending");
  env.__sqlite.prepare("UPDATE ncii_hashes SET hash = ?").run("0".repeat(64));
  const bytes = bucket.objects.get(key(member, version));
  bucket.objects.delete(key(member, version));
  assert.equal((await approve()).status, 503);
  assert.equal(userRow(env, member).avatar_status, "pending");
  bucket.objects.set(key(member, version), bytes);
  assert.equal((await approve()).status, 200);
});
