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

// Gallery image (gifs) bytes in R2 (docs/r2-migration.md, migration 0144),
// step by step on the one MEDIA_STEP switch. The MEDIA bucket is an in-memory
// fake; put checks the sha256 option like R2 does.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.ts";
import { gifBytes, runGifMediaTick } from "../api/gif-media.ts";
import { runMediaTick } from "../api/media-tick.ts";
import { flushR2Usage, resetR2UsageForTests } from "../api/core/media-store.ts";
import { ROLE_ADMIN_DB } from "../api/core/roles.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, ORIGIN, seedUser, type ForgedSession } from "./helpers/seed.ts";

const ctx = { waitUntil() {} } as unknown as ExecutionContext;
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const ascii = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const u32be = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const pngChunk = (type: string, data: Uint8Array) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
const png = (seed = 0) => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", concat(u32be(4), u32be(4), Uint8Array.from([8, 6, 0, 0, 0]))),
  pngChunk("IDAT", Uint8Array.from([seed])),
  pngChunk("IEND", new Uint8Array(0)),
);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ZERO_TICK = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };

type FakeOptions = { corruptHead?: boolean };
function fakeBucket(options: FakeOptions = {}) {
  const objects = new Map<string, Uint8Array>();
  const ops = { get: 0, put: 0, head: 0, delete: 0 };
  return {
    objects, ops,
    async get(key: string) {
      ops.get += 1;
      const bytes = objects.get(key);
      return bytes ? { arrayBuffer: async () => bytes.slice().buffer } : null;
    },
    async head(key: string) {
      ops.head += 1;
      const bytes = objects.get(key);
      if (!bytes) return null;
      const digest = createHash("sha256").update(bytes).digest();
      return {
        size: options.corruptHead ? bytes.length + 1 : bytes.length,
        checksums: { sha256: digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.length) },
      };
    },
    async put(key: string, value: Uint8Array, putOptions?: { sha256?: string }) {
      ops.put += 1;
      const bytes = new Uint8Array(value);
      if (putOptions?.sha256 && putOptions.sha256 !== sha(bytes)) {
        throw new Error("put: The SHA-256 checksum you specified did not match what we received.");
      }
      objects.set(key, bytes);
      return { key, size: bytes.length };
    },
    async delete(keys: string | string[]) {
      ops.delete += 1;
      for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key);
    },
  };
}
type Bucket = ReturnType<typeof fakeBucket>;

function setVar(env: TestEnv, name: string, value: unknown) {
  const bag = env as unknown as Record<string, unknown>;
  if (value === null) delete bag[name];
  else bag[name] = value;
}
function setStep(env: TestEnv, bucket: Bucket | null, step: number) {
  setVar(env, "MEDIA", bucket);
  setVar(env, "MEDIA_STEP", String(step));
}

beforeEach(() => resetR2UsageForTests());

async function world() {
  const env = makeEnv();
  const author = await seedUser(env.__sqlite, { username: "author" });
  const other = await seedUser(env.__sqlite, { username: "other" });
  const admin = await seedUser(env.__sqlite, { username: "boss", role: ROLE_ADMIN_DB });
  return {
    env,
    author: forgeSession(env.__sqlite, author),
    other: forgeSession(env.__sqlite, other),
    admin: forgeSession(env.__sqlite, admin),
  };
}

function headersFor(session: ForgedSession) {
  return new Headers({ Cookie: session.cookie, Origin: ORIGIN, "X-CSRF-Token": session.csrf });
}

async function uploadGif(env: TestEnv, session: ForgedSession, seed: number): Promise<{ id: string; status: number; body: Record<string, unknown> }> {
  const form = new FormData();
  form.append("gif", new File([png(seed)], "pic.png", { type: "image/png" }));
  const response = await worker.fetch(new Request(ORIGIN + "/api/gifs", { method: "POST", headers: headersFor(session), body: form }), env, ctx);
  const body = await response.json<Record<string, unknown>>();
  assert.ok(response.status === 200 || response.status === 201, JSON.stringify(body));
  return { id: String(body.id), status: response.status, body };
}

// A post that attaches a library gif by reference (no byte copy).
async function postWithGif(env: TestEnv, session: ForgedSession, gifId: string): Promise<string> {
  const form = new FormData();
  form.append("title", "gif post " + gifId.slice(0, 6));
  form.append("body", "look at this");
  form.append("gifIds", gifId);
  const response = await worker.fetch(new Request(ORIGIN + "/api/posts", { method: "POST", headers: headersFor(session), body: form }), env, ctx);
  assert.equal(response.status, 201, await response.clone().text());
  const row = env.__sqlite.prepare("SELECT id FROM attachments ORDER BY rowid DESC LIMIT 1").get() as { id: string };
  return row.id;
}

type Served = { status: number; headers: [string, string][]; body: string };
async function serve(env: TestEnv, path: string, session: ForgedSession | null = null): Promise<Served> {
  const response = await call(env, path, { session });
  const body = Buffer.from(await response.arrayBuffer()).toString("hex");
  const headers = [...response.headers].filter(([name]) => name !== "date").sort();
  return { status: response.status, headers, body };
}
const serveGif = (env: TestEnv, id: string, session: ForgedSession | null = null) => serve(env, "/api/gifs/" + id, session);

function chunkLens(env: TestEnv, id: string): number[] {
  return (env.__sqlite.prepare("SELECT length(data) AS len FROM gif_chunks WHERE gif_id = ? ORDER BY seq").all(id) as { len: number }[])
    .map((row) => row.len);
}
function ledger(env: TestEnv, id: string) {
  const row = env.__sqlite.prepare("SELECT size, sha256 FROM r2_gif_objects WHERE gif_id = ?").get(id) as { size: number; sha256: string } | undefined;
  return row ? { size: row.size, sha256: row.sha256 } : null;
}
function d1Bytes(env: TestEnv, id: string): Uint8Array {
  const rows = env.__sqlite.prepare("SELECT data FROM gif_chunks WHERE gif_id = ? ORDER BY seq").all(id) as { data: Uint8Array }[];
  return concat(...rows.map((row) => new Uint8Array(row.data)));
}
function queued(env: TestEnv): string[] {
  return (env.__sqlite.prepare("SELECT key FROM r2_deletions ORDER BY key").all() as { key: string }[]).map((row) => row.key);
}
// Lets the ten minutes an upload's queue entry waits go by.
function due(env: TestEnv) {
  env.__sqlite.prepare("UPDATE r2_deletions SET queued_at = 1").run();
}
function resetPass(env: TestEnv) {
  env.__sqlite.prepare("UPDATE r2_gif_copy_state SET finished_at = NULL, cursor = ''").run();
}

test("step 0 (and no binding): uploads stay in D1, nothing touches R2, the tick only drains", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 0);
  const pending = await uploadGif(env, author, 1);
  const approved = await uploadGif(env, admin, 2);
  assert.ok((chunkLens(env, pending.id)[0] ?? 0) > 0);
  assert.equal(ledger(env, pending.id), null);
  assert.deepEqual(await runGifMediaTick(env), ZERO_TICK);
  assert.equal((await serveGif(env, approved.id)).status, 200);
  assert.equal((await serveGif(env, pending.id, author)).status, 200);
  assert.equal(bucket.ops.put + bucket.ops.get + bucket.ops.head, 0);
  setStep(env, null, 4);
  assert.deepEqual(await runGifMediaTick(env), ZERO_TICK);
  assert.equal((await serveGif(env, approved.id)).status, 200);
});

test("step 1: the copy job copies old D1 bytes with a verified SHA-256 and keeps D1; reads and writes unchanged", async () => {
  const { env, author, admin } = await world();
  const pending = await uploadGif(env, author, 3);
  const approved = await uploadGif(env, admin, 4);
  const before = await serveGif(env, approved.id);
  const bucket = fakeBucket();
  setStep(env, bucket, 1);
  const tick = await runGifMediaTick(env);
  assert.equal(tick.copied, 2);
  for (const id of [pending.id, approved.id]) {
    const stored = bucket.objects.get("gifs/" + id) ?? assert.fail("object in R2");
    assert.deepEqual(ledger(env, id), { size: stored.length, sha256: sha(d1Bytes(env, id)) });
    assert.equal(sha(stored), sha(d1Bytes(env, id)));
    assert.ok(chunkLens(env, id).every((len) => len > 0), "D1 keeps every byte");
  }
  // gifs.hash is the SHA-256 of the stored (sanitized) bytes.
  const row = env.__sqlite.prepare("SELECT hash FROM gifs WHERE id = ?").get(approved.id) as { hash: string };
  assert.equal(row.hash, ledger(env, approved.id)?.sha256);
  const gets = bucket.ops.get;
  assert.deepEqual(await serveGif(env, approved.id), before);
  assert.equal(bucket.ops.get, gets, "step 1 never reads R2");
  // New uploads at step 1 stay D1-only.
  const fresh = await uploadGif(env, author, 5);
  assert.equal(ledger(env, fresh.id), null);
  // The pass finished: next ticks rest; a fresh pass re-uploads nothing.
  const puts = bucket.ops.put;
  assert.deepEqual(await runGifMediaTick(env), ZERO_TICK);
  resetPass(env);
  assert.equal((await runGifMediaTick(env)).copied, 1);
  assert.equal(bucket.ops.put, puts + 1, "only the fresh upload is copied");
});

test("step 2: new uploads go to D1 and R2 with a ledger row; reads stay on D1", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 2);
  const gif = await uploadGif(env, author, 6);
  const stored = bucket.objects.get("gifs/" + gif.id) ?? assert.fail("object in R2");
  assert.ok(chunkLens(env, gif.id).every((len) => len > 0));
  assert.deepEqual(ledger(env, gif.id), { size: stored.length, sha256: sha(stored) });
  const gets = bucket.ops.get;
  assert.equal((await serveGif(env, gif.id, author)).status, 200);
  assert.equal(bucket.ops.get, gets);

  // R2 down: D1 alone, no ledger row.
  const broken = fakeBucket();
  broken.put = async () => { throw new Error("r2 down"); };
  setStep(env, broken, 2);
  const fallback = await uploadGif(env, author, 7);
  assert.equal(ledger(env, fallback.id), null);
  assert.ok(chunkLens(env, fallback.id).every((len) => len > 0));
});

test("step 3: reads come from R2 only with a ledger row; D1 serves the rest and counts a fallback", async () => {
  const plain = await world();
  const plainGif = await uploadGif(plain.env, plain.admin, 8);
  const reference = await serveGif(plain.env, plainGif.id);

  const { env, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 3);
  const gif = await uploadGif(env, admin, 8);
  assert.ok(ledger(env, gif.id));
  // Prove the read is from R2: blank the D1 bytes.
  env.__sqlite.prepare("UPDATE gif_chunks SET data = X'' WHERE gif_id = ?").run(gif.id);
  assert.deepEqual(await serveGif(env, gif.id), reference, "same bytes and headers as D1");

  // A stale object without a ledger row is never read.
  const old = await (async () => { setStep(env, bucket, 0); const g = await uploadGif(env, admin, 9); setStep(env, bucket, 3); return g; })();
  bucket.objects.set("gifs/" + old.id, png(99));
  const served = await serveGif(env, old.id);
  assert.equal(served.status, 200);
  assert.equal(served.body, Buffer.from(d1Bytes(env, old.id)).toString("hex"));

  // R2 miss with a ledger row: D1 fallback.
  const missing = await uploadGif(env, admin, 10);
  bucket.objects.delete("gifs/" + missing.id);
  assert.equal((await serveGif(env, missing.id)).status, 200);
  // Both D1-served reads at step 3 are counted as fallbacks.
  await flushR2Usage(env);
  const usage = env.__sqlite.prepare("SELECT d1_fallbacks AS n FROM r2_usage").get() as { n: number };
  assert.equal(usage.n, 2);
});

test("step 3: the usage guard saying no means D1, never R2", async () => {
  const { env, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 3);
  setVar(env, "R2_MAX_CLASS_A", "0");
  const gif = await uploadGif(env, admin, 11);
  assert.equal(bucket.ops.put, 0, "guard refused the put");
  assert.equal(ledger(env, gif.id), null);
  assert.ok(chunkLens(env, gif.id).every((len) => len > 0));
  setVar(env, "R2_MAX_CLASS_A", null);
  const inR2 = await uploadGif(env, admin, 12);
  setVar(env, "R2_MAX_CLASS_B", "0");
  resetR2UsageForTests();
  const gets = bucket.ops.get;
  assert.equal((await serveGif(env, inR2.id)).status, 200);
  assert.equal(bucket.ops.get, gets, "guard refused the get; D1 served");
});

test("step 4: uploads go to R2 with a zero-length marker; the move job swaps verified D1 bytes for the marker", async () => {
  const { env, author, admin } = await world();
  const oldGif = await uploadGif(env, admin, 13);
  const before = await serveGif(env, oldGif.id);
  const bucket = fakeBucket();
  setStep(env, bucket, 4);
  const fresh = await uploadGif(env, admin, 14);
  assert.deepEqual(chunkLens(env, fresh.id), [0]);
  assert.ok(ledger(env, fresh.id));
  assert.equal((await serveGif(env, fresh.id)).status, 200);
  // The marker keeps the library list and the mod desk working.
  const list = await (await call(env, "/api/gifs")).json<{ gifs: { id: string }[] }>();
  assert.ok(list.gifs.some((g) => g.id === fresh.id));
  const pending = await uploadGif(env, author, 15);
  assert.deepEqual(chunkLens(env, pending.id), [0]);
  const desk = await (await call(env, "/api/admin/gifs", { session: admin })).json<{ gifs: { id: string }[] }>();
  assert.ok(desk.gifs.some((g) => g.id === pending.id));
  assert.equal((await serveGif(env, pending.id, author)).status, 200);

  const tick = await runGifMediaTick(env);
  assert.equal(tick.moved, 1);
  assert.deepEqual(chunkLens(env, oldGif.id), [0]);
  assert.deepEqual(await serveGif(env, oldGif.id), before);

  // R2 down at step 4: the upload keeps its D1 bytes.
  const broken = fakeBucket();
  broken.put = async () => { throw new Error("r2 down"); };
  setStep(env, broken, 4);
  const fallback = await uploadGif(env, admin, 16);
  assert.ok(chunkLens(env, fallback.id).every((len) => len > 0));
  assert.equal(ledger(env, fallback.id), null);
});

test("step 4 move never drops D1 bytes when head() doesn't check out", async () => {
  const { env, admin } = await world();
  const gif = await uploadGif(env, admin, 17);
  const bucket = fakeBucket({ corruptHead: true });
  setStep(env, bucket, 4);
  const tick = await runGifMediaTick(env);
  assert.equal(tick.moved, 0);
  assert.equal(tick.failed, 1);
  assert.ok(chunkLens(env, gif.id).every((len) => len > 0));
  assert.equal(ledger(env, gif.id), null);
  // The unverified object waits in the queue, and goes once its gif has gone.
  due(env);
  assert.equal((await runGifMediaTick(env, false)).deleted, 0);
  env.__sqlite.prepare("DELETE FROM gifs WHERE id = ?").run(gif.id);
  assert.equal((await runGifMediaTick(env, false)).deleted, 1);
  assert.equal(bucket.objects.size, 0);
});

test("restore (MEDIA_RESTORE=yes at step 3): marker-only gifs get their D1 bytes back, SHA-256 checked; ledger stays", async () => {
  const { env, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 4);
  const gif = await uploadGif(env, admin, 18);
  const tampered = await uploadGif(env, admin, 19);
  const original = bucket.objects.get("gifs/" + gif.id) ?? assert.fail("object");
  assert.deepEqual(chunkLens(env, gif.id), [0]);
  // Same size, different bytes: the restore must refuse it.
  const bad = (bucket.objects.get("gifs/" + tampered.id) ?? assert.fail("object")).slice();
  bad[bad.length - 5] = (bad[bad.length - 5] ?? 0) ^ 0xff;
  bucket.objects.set("gifs/" + tampered.id, bad);

  // Stepping back to 2 without restore still serves (ledger-backed R2 read).
  setStep(env, bucket, 2);
  assert.equal((await serveGif(env, gif.id)).status, 200);

  setStep(env, bucket, 3);
  setVar(env, "MEDIA_RESTORE", "yes");
  const tick = await runGifMediaTick(env);
  assert.equal(tick.restored, 1);
  assert.equal(tick.failed, 1);
  assert.equal(sha(d1Bytes(env, gif.id)), sha(original));
  assert.ok(ledger(env, gif.id));
  assert.ok(bucket.objects.has("gifs/" + gif.id));
  assert.deepEqual(chunkLens(env, tampered.id), [0], "a bad object is never written back");

  setStep(env, bucket, 0);
  assert.equal((await serveGif(env, gif.id)).status, 200, "restored bytes serve with R2 off");

  // MEDIA_RESTORE is ignored at step 4: the job moves instead.
  setStep(env, bucket, 4);
  resetPass(env);
  const atFour = await runGifMediaTick(env);
  assert.equal(atFour.restored, 0);
  assert.equal(atFour.moved, 1);
  setVar(env, "MEDIA_RESTORE", null);
});

test("re-upload of an existing gif id (missing bytes) refreshes R2 and the ledger, or drops a stale ledger row", async () => {
  const { env, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 3);
  const gif = await uploadGif(env, admin, 20);
  // Bytes lost on both sides (the 0027 history case): object gone, D1 empty.
  bucket.objects.delete("gifs/" + gif.id);
  env.__sqlite.prepare("DELETE FROM gif_chunks WHERE gif_id = ?").run(gif.id);
  assert.equal((await serveGif(env, gif.id)).status, 404);
  const again = await uploadGif(env, admin, 20);
  assert.equal(again.id, gif.id);
  assert.equal(again.body.restored, true);
  const stored = bucket.objects.get("gifs/" + gif.id) ?? assert.fail("object refreshed");
  assert.deepEqual(ledger(env, gif.id), { size: stored.length, sha256: sha(stored) });
  assert.equal((await serveGif(env, gif.id)).status, 200);

  // At step 1 the replacement is D1-only, so the old ledger row is dropped
  // and the queued key waits: the gif still exists, so nothing is deleted.
  setStep(env, bucket, 1);
  bucket.objects.delete("gifs/" + gif.id);
  env.__sqlite.prepare("DELETE FROM gif_chunks WHERE gif_id = ?").run(gif.id);
  const third = await uploadGif(env, admin, 20);
  assert.equal(third.body.restored, true);
  assert.equal(ledger(env, gif.id), null);
  assert.deepEqual(queued(env), ["gifs/" + gif.id]);
  const tick = await runGifMediaTick(env);
  assert.equal(tick.deleted, 0);
  assert.equal(tick.copied, 1);
  assert.ok(chunkLens(env, gif.id).every((len) => len > 0));
  // The copy gave it a ledger row again, so the entry goes and the object stays.
  due(env);
  assert.equal((await runGifMediaTick(env)).deleted, 0);
  assert.deepEqual(queued(env), []);
  assert.ok(bucket.objects.has("gifs/" + gif.id));
});

test("overlapping ticks: a failed check in one never costs the only copy the other just made", async () => {
  const { env, admin } = await world();
  const gif = await uploadGif(env, admin, 30);
  const bucket = fakeBucket();
  setStep(env, bucket, 1);
  assert.equal((await runGifMediaTick(env)).copied, 1);
  const before = await serveGif(env, gif.id);

  // The slow tick has read the D1 bytes. Before its check answers, another
  // tick moves the image; then the slow tick's check and upload both fail.
  let overlapped = false;
  const slow: Bucket = {
    ...bucket,
    async head() {
      if (overlapped) return null;
      overlapped = true;
      setStep(env, bucket, 4);
      resetPass(env);
      assert.equal((await runGifMediaTick(env)).moved, 1);
      return null;
    },
    async put() { throw new Error("R2 is having a moment"); },
  };
  setStep(env, slow, 4);
  assert.equal((await runGifMediaTick(env)).failed, 1);
  assert.ok(overlapped);

  setStep(env, bucket, 4);
  assert.deepEqual(chunkLens(env, gif.id), [0], "R2 has the only copy");
  assert.ok(ledger(env, gif.id));
  due(env);
  assert.equal((await runGifMediaTick(env, false)).deleted, 0);
  assert.ok(bucket.objects.has("gifs/" + gif.id));
  assert.deepEqual(await serveGif(env, gif.id), before);
});

test("a tick that dies halfway leaves its place behind, and its pass runs again after ten minutes", async () => {
  const { env, admin } = await world();
  const gif = await uploadGif(env, admin, 31);
  const bucket = fakeBucket();
  // An upload that never answers is what a killed Worker leaves behind.
  const started = Promise.withResolvers<void>();
  const hung: Bucket = { ...bucket, put: () => { started.resolve(); return new Promise<never>(() => {}); } };
  setStep(env, hung, 1);
  void runGifMediaTick(env);
  await started.promise;
  const state = env.__sqlite.prepare("SELECT cursor, failures FROM r2_gif_copy_state").get() as { cursor: string; failures: number };
  assert.deepEqual({ ...state }, { cursor: gif.id, failures: 1 });

  setStep(env, bucket, 1);
  const finishedAgo = (minutes: number) => env.__sqlite.prepare("UPDATE r2_gif_copy_state SET finished_at = ?")
    .run(Math.floor(Date.now() / 1000) - minutes * 60);
  finishedAgo(9);
  assert.deepEqual(await runGifMediaTick(env), ZERO_TICK);
  finishedAgo(11);
  assert.equal((await runGifMediaTick(env)).copied, 1);
  assert.ok(ledger(env, gif.id));
  // Nothing failed this time, so the next pass is a day away.
  await uploadGif(env, admin, 34);
  finishedAgo(11);
  assert.deepEqual(await runGifMediaTick(env), ZERO_TICK);
});

test("one tick moves images of one kind, and the kind that goes first takes turns", async () => {
  const { env, author, admin } = await world();
  await uploadGif(env, admin, 32);
  const form = new FormData();
  form.append("avatar", new File([png(33)], "me.png", { type: "image/png" }));
  const response = await worker.fetch(new Request(ORIGIN + "/api/me/avatar", { method: "POST", headers: headersFor(author), body: form }), env, ctx);
  assert.equal(response.status, 200);
  const bucket = fakeBucket();
  setStep(env, bucket, 1);
  const minute = (value: number) => new Date(Date.UTC(2026, 11, 26, 12, value));
  assert.deepEqual(Object.keys(await runMediaTick(env, minute(1))), ["gifs"]);
  assert.deepEqual(Object.keys(await runMediaTick(env, minute(2))), ["avatars"]);
});

test("reject, revoke and TAKE-IT-DOWN-style deletes queue the gif object, and the tick deletes it", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 4);
  const pending = await uploadGif(env, author, 21);
  const response = await call(env, `/api/admin/gifs/${pending.id}/reject`, { method: "POST", session: admin, body: {} });
  assert.equal(response.status, 200);
  assert.equal((await serveGif(env, pending.id, author)).status, 404);
  assert.deepEqual(queued(env), ["gifs/" + pending.id]);
  // An unrelated attachment key in the queue is left for the attachment drain.
  env.__sqlite.prepare("INSERT INTO r2_deletions (key, queued_at) VALUES ('attachments/x', 1)").run();
  const tick = await runGifMediaTick(env);
  assert.equal(tick.deleted, 1);
  assert.equal(bucket.objects.has("gifs/" + pending.id), false);
  assert.deepEqual(queued(env), ["attachments/x"]);

  const approved = await uploadGif(env, admin, 22);
  const row = env.__sqlite.prepare("SELECT hash FROM gifs WHERE id = ?").get(approved.id) as { hash: string };
  env.__sqlite.prepare("DELETE FROM gifs WHERE hash = ?").run(row.hash);
  assert.equal((await runGifMediaTick(env)).deleted, 1);
  assert.equal(bucket.objects.has("gifs/" + approved.id), false);
});

test("the gif drain never deletes an object whose gif still exists", async () => {
  const { env, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 3);
  const gif = await uploadGif(env, admin, 23);
  // What a table rebuild would do: the ledger row cascades away, the gif stays.
  env.__sqlite.prepare("DELETE FROM r2_gif_objects WHERE gif_id = ?").run(gif.id);
  setStep(env, bucket, 0);
  assert.equal((await runGifMediaTick(env)).deleted, 0, "drains at step 0 too");
  assert.ok(bucket.objects.has("gifs/" + gif.id));
  assert.equal((await serveGif(env, gif.id)).status, 200);
});

test("a gif deleted while the drain is running still has its object deleted", async () => {
  const { env, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 2);
  const gif = await uploadGif(env, admin, 35);
  due(env);
  // The drain has read the queue and seen the gif. The gif goes just before
  // the drain clears the entries it read.
  const db = (env as unknown as { FORUM_DB: { prepare(sql: string): unknown } }).FORUM_DB;
  const prepare = db.prepare.bind(db);
  let removed = false;
  db.prepare = (sql: string) => {
    if (!removed && sql.startsWith("DELETE FROM r2_deletions")) {
      removed = true;
      env.__sqlite.prepare("DELETE FROM gifs WHERE id = ?").run(gif.id);
      due(env); // the same second, or D1's clock a little behind the Worker's
    }
    return prepare(sql);
  };
  await runGifMediaTick(env, false);
  db.prepare = prepare;
  assert.ok(removed);
  assert.deepEqual(queued(env), ["gifs/" + gif.id], "the new entry survives");
  assert.equal((await runGifMediaTick(env, false)).deleted, 1);
  assert.equal(bucket.objects.size, 0);
});

test("library-gif references in posts keep serving at steps 0 to 3", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  const gif = await uploadGif(env, admin, 24);
  const attachmentId = await postWithGif(env, author, gif.id);
  const reference = await serve(env, "/api/attachments/" + attachmentId);
  assert.equal(reference.status, 200, "reference serves from D1 today");
  for (const step of [0, 1, 2, 3]) {
    setStep(env, bucket, step);
    if (step === 1) await runGifMediaTick(env);
    assert.deepEqual(await serve(env, "/api/attachments/" + attachmentId), reference, "step " + step);
  }
  // Step 4 moves the bytes; gifBytes (the env-aware fetch) still has them.
  setStep(env, bucket, 4);
  resetPass(env);
  assert.equal((await runGifMediaTick(env)).moved, 1);
  const bytes = await gifBytes(env, gif.id) ?? assert.fail("bytes from R2");
  assert.equal(Buffer.from(bytes).toString("hex"), reference.body);
});

test("library-gif references serve at step 4", {
}, async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setStep(env, bucket, 4);
  const gif = await uploadGif(env, admin, 25);
  const attachmentId = await postWithGif(env, author, gif.id);
  assert.equal((await serve(env, "/api/attachments/" + attachmentId)).status, 200);
});

test("without MEDIA nothing needs the R2 tables (production before 0142-0145)", async () => {
  const { env, author, admin } = await world();
  for (const trigger of ["r2_attachment_objects_queue_delete", "r2_gif_objects_queue_delete", "r2_avatar_objects_queue_delete", "users_avatar_version_ledger_cleanup"]) {
    env.__sqlite.exec("DROP TRIGGER " + trigger);
  }
  for (const table of ["r2_attachment_objects", "r2_gif_objects", "r2_avatar_objects", "r2_deletions", "r2_usage", "r2_copy_state", "r2_gif_copy_state", "r2_avatar_copy_state"]) {
    env.__sqlite.exec("DROP TABLE " + table);
  }
  const post = new FormData();
  post.append("title", "pics");
  post.append("body", "look at this");
  post.append("images", new File([png(70)], "pic.png", { type: "image/png" }));
  const posted = await worker.fetch(new Request(ORIGIN + "/api/posts", { method: "POST", headers: headersFor(author), body: post }), env, ctx);
  assert.equal(posted.status, 201, await posted.clone().text());
  const desk = await call(env, "/api/admin/attachments", { session: admin });
  assert.equal(desk.status, 200);
  const listed = (await desk.json<{ attachments: { id: string; sizeBytes: number }[] }>()).attachments;
  assert.equal(listed[0]?.sizeBytes, png(70).length);
  assert.equal((await call(env, "/api/attachments/" + listed[0]?.id, { session: author })).status, 200);

  const gif = await uploadGif(env, admin, 71);
  env.__sqlite.prepare("DELETE FROM gif_chunks WHERE gif_id = ?").run(gif.id);
  assert.equal((await uploadGif(env, admin, 71)).body.restored, true);
  assert.equal((await serveGif(env, gif.id)).status, 200);

  const avatar = new FormData();
  avatar.append("avatar", new File([png(72)], "me.png", { type: "image/png" }));
  const saved = await worker.fetch(new Request(ORIGIN + "/api/me/avatar", { method: "POST", headers: headersFor(admin), body: avatar }), env, ctx);
  assert.equal(saved.status, 200, await saved.clone().text());
  const { avatarUrl } = await saved.json<{ avatarUrl: string }>();
  assert.equal((await call(env, avatarUrl)).status, 200);
  // Same with the binding at step 0: a plain avatar view reads D1 only.
  setStep(env, fakeBucket(), 0);
  assert.equal((await call(env, avatarUrl)).status, 200);
});
