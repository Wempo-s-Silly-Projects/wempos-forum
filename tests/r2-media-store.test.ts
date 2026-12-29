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

// The shared R2 media core (api/core/media-store.ts): the MEDIA_STEP switch,
// the hard usage guard against R2 overage, and the hex byte decoder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  flushR2Usage, guardedGet, guardedPutVerified, hexToBytes, joinedHexRows, mediaStep, noteR2, r2Allows,
  readsFromR2, resetR2UsageForTests, restoreRequested, usageMonth, writesToR2, type MediaBucket,
} from "../api/core/media-store.ts";
import { forumDb } from "../api/core/forum-db.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";

const bucket = (): MediaBucket & { objects: Map<string, Uint8Array>; calls: string[] } => {
  const objects = new Map<string, Uint8Array>();
  const calls: string[] = [];
  return {
    objects, calls,
    async get(key) { calls.push("get"); const b = objects.get(key); return b ? { arrayBuffer: async () => b.slice().buffer } : null; },
    async head(key) {
      calls.push("head");
      const b = objects.get(key);
      if (!b) return null;
      const d = createHash("sha256").update(b).digest();
      return { size: b.length, checksums: { sha256: d.buffer.slice(d.byteOffset, d.byteOffset + d.length) } };
    },
    async put(key, value, options) {
      calls.push("put");
      if (createHash("sha256").update(value).digest("hex") !== options.sha256) throw new Error("checksum mismatch");
      objects.set(key, new Uint8Array(value));
    },
    async delete(keys) { calls.push("delete"); for (const k of Array.isArray(keys) ? keys : [keys]) objects.delete(k); },
  };
};
const withVars = (env: TestEnv, vars: Record<string, unknown>) => Object.assign(env as unknown as Record<string, unknown>, vars) as unknown as Env;
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

test("mediaStep is 0 without a bucket and only accepts 0-4", () => {
  assert.equal(mediaStep({ MEDIA_STEP: "3" }), 0);
  const media = bucket();
  assert.equal(mediaStep({ MEDIA: media, MEDIA_STEP: "3" }), 3);
  assert.equal(mediaStep({ MEDIA: media, MEDIA_STEP: "9" }), 0);
  assert.equal(mediaStep({ MEDIA: media, MEDIA_STEP: "two" }), 0);
  assert.equal(mediaStep({ MEDIA: media }), 0);
  assert.equal(writesToR2({ MEDIA: media, MEDIA_STEP: "1" }), false);
  assert.equal(writesToR2({ MEDIA: media, MEDIA_STEP: "2" }), true);
  assert.equal(readsFromR2({ MEDIA: media, MEDIA_STEP: "2" }), false);
  assert.equal(restoreRequested({ MEDIA: media, MEDIA_STEP: "4", MEDIA_RESTORE: "yes" }), false);
  assert.equal(restoreRequested({ MEDIA: media, MEDIA_STEP: "3", MEDIA_RESTORE: "yes" }), true);
});

test("hexToBytes round-trips SQLite hex() output and rejects junk", () => {
  const bytes = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) & 255);
  const upper = Buffer.from(bytes).toString("hex").toUpperCase();
  assert.deepEqual(hexToBytes(upper), bytes);
  assert.deepEqual(hexToBytes(""), new Uint8Array(0));
  assert.throws(() => hexToBytes("abc"));
  assert.throws(() => hexToBytes("zz"));
});

test("joinedHexRows joins chunks in order and treats a lone marker as missing", async () => {
  const env = makeEnv();
  const db = forumDb(env);
  env.__sqlite.exec("CREATE TABLE t (k INTEGER, seq INTEGER, data BLOB)");
  env.__sqlite.prepare("INSERT INTO t VALUES (1, 1, X'0304'), (1, 0, X'0102'), (2, 0, X'')").run();
  const one = await joinedHexRows(db, "SELECT hex(data) AS h FROM t WHERE k = ? ORDER BY seq", [1]);
  assert.deepEqual(one, Uint8Array.from([1, 2, 3, 4]));
  assert.equal(await joinedHexRows(db, "SELECT hex(data) AS h FROM t WHERE k = ? ORDER BY seq", [2]), null);
  assert.equal(await joinedHexRows(db, "SELECT hex(data) AS h FROM t WHERE k = ? ORDER BY seq", [3]), null);
});

test("guard: a zero cap blocks puts, the object never reaches R2", async () => {
  resetR2UsageForTests();
  const media = bucket();
  const env = withVars(makeEnv(), { MEDIA: media, MEDIA_STEP: "2", R2_MAX_CLASS_A: "0" });
  const bytes = Uint8Array.from([1, 2, 3]);
  assert.equal(await guardedPutVerified(env, media, "k", bytes, sha(bytes)), false);
  assert.equal(media.objects.size, 0);
  assert.deepEqual(media.calls, []);
});

test("guard: stored-bytes cap blocks a put that would cross it", async () => {
  resetR2UsageForTests();
  const media = bucket();
  const env = withVars(makeEnv(), { MEDIA: media, MEDIA_STEP: "2", R2_MAX_BYTES: "10" });
  await flushR2Usage(env, 8);
  resetR2UsageForTests();
  assert.equal(await r2Allows(env, "A", 2), true);
  assert.equal(await r2Allows(env, "A", 3), false);
});

test("guard: counts flush to r2_usage and reads stop at the Class B cap", async () => {
  resetR2UsageForTests();
  const media = bucket();
  const raw = makeEnv();
  const env = withVars(raw, { MEDIA: media, MEDIA_STEP: "3", R2_MAX_CLASS_B: "3" });
  const bytes = Uint8Array.from([9, 9]);
  media.objects.set("k", bytes);
  assert.deepEqual(await guardedGet(env, media, "k"), bytes);
  assert.deepEqual(await guardedGet(env, media, "k"), bytes);
  assert.deepEqual(await guardedGet(env, media, "k"), bytes);
  assert.equal(await guardedGet(env, media, "k"), null, "fourth read is over the cap");
  await noteR2(env, "fallback");
  await flushR2Usage(env);
  const row = raw.__sqlite.prepare("SELECT class_a, class_b, d1_fallbacks FROM r2_usage WHERE month = ?").get(usageMonth()) as Record<string, number>;
  assert.deepEqual({ ...row }, { class_a: 0, class_b: 3, d1_fallbacks: 1 });
});

test("guardedPutVerified deletes an object whose checksum R2 refuses", async () => {
  resetR2UsageForTests();
  const media = bucket();
  const env = withVars(makeEnv(), { MEDIA: media, MEDIA_STEP: "2" });
  const bytes = Uint8Array.from([5, 6, 7]);
  assert.equal(await guardedPutVerified(env, media, "k", bytes, "0".repeat(64)), false);
  assert.equal(media.objects.has("k"), false);
  assert.equal(await guardedPutVerified(env, media, "k", bytes, sha(bytes)), true);
  assert.deepEqual(media.objects.get("k"), bytes);
});
