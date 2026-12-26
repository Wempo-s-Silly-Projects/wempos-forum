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

// Attachment bytes in R2 (docs/r2-migration.md), step by step (MEDIA_STEP
// 0..4 plus MEDIA_RESTORE). The MEDIA bucket is an in-memory fake with the
// R2Bucket calls the code uses (get/put/head/delete); put checks the sha256
// option like R2 does.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.ts";
import { runMediaTick } from "../api/media-tick.ts";
import { runAttachmentMediaTick, type MediaTick } from "../api/attachment-media.ts";
import { flushR2Usage, resetR2UsageForTests } from "../api/core/media-store.ts";
import { ROLE_ADMIN_DB } from "../api/core/roles.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, ORIGIN, seedUser, type ForgedSession } from "./helpers/seed.ts";

beforeEach(() => resetR2UsageForTests());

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
const hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ZERO: MediaTick = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };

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
      if (putOptions?.sha256 && putOptions.sha256 !== hex(bytes)) {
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
  if (value === null || value === undefined) delete bag[name];
  else bag[name] = value;
}
const setBucket = (env: TestEnv, bucket: Bucket | null) => setVar(env, "MEDIA", bucket);
const setStep = (env: TestEnv, step: number | null) => setVar(env, "MEDIA_STEP", step === null ? null : String(step));
const setRestore = (env: TestEnv, on: boolean) => setVar(env, "MEDIA_RESTORE", on ? "yes" : null);
// A new pass at once (the job rests a day after a finished pass).
const wake = (env: TestEnv) => env.__sqlite.prepare("UPDATE r2_copy_state SET finished_at = NULL").run();

async function upload(env: TestEnv, session: ForgedSession, seed: number): Promise<string> {
  const form = new FormData();
  form.append("title", "pics " + seed);
  form.append("body", "look at this");
  form.append("images", new File([png(seed)], "pic.png", { type: "image/png" }));
  const headers = new Headers({ Cookie: session.cookie, Origin: ORIGIN, "X-CSRF-Token": session.csrf });
  const response = await worker.fetch(new Request(ORIGIN + "/api/posts", { method: "POST", headers, body: form }), env, ctx);
  assert.equal(response.status, 201, await response.clone().text());
  const row = env.__sqlite.prepare("SELECT id FROM attachments ORDER BY rowid DESC LIMIT 1").get() as { id: string };
  return row.id;
}

type Served = { status: number; headers: [string, string][]; body: string };
async function serve(env: TestEnv, id: string, session: ForgedSession | null = null): Promise<Served> {
  const response = await call(env, "/api/attachments/" + id, { session });
  const body = Buffer.from(await response.arrayBuffer()).toString("hex");
  const headers = [...response.headers].filter(([name]) => name !== "date").sort();
  return { status: response.status, headers, body };
}
// SHA-256 of the served body.
const servedSha = (served: Served) => hex(Buffer.from(served.body, "hex"));
const storedHash = (env: TestEnv, id: string) =>
  (env.__sqlite.prepare("SELECT hash FROM attachments WHERE id = ?").get(id) as { hash: string }).hash;

function chunks(env: TestEnv, id: string) {
  return env.__sqlite.prepare(
    "SELECT kind, seq, length(data) AS len FROM attachment_chunks WHERE attachment_id = ? ORDER BY kind, seq",
  ).all(id).map((row) => ({ ...row })) as { kind: string; seq: number; len: number }[];
}
const hasD1Bytes = (env: TestEnv, id: string) => chunks(env, id).reduce((n, c) => n + c.len, 0) > 0;
function d1Sha(env: TestEnv, id: string): string {
  const rows = env.__sqlite.prepare("SELECT data FROM attachment_chunks WHERE attachment_id = ? ORDER BY kind, seq").all(id) as { data: Uint8Array }[];
  return hex(concat(...rows.map((row) => new Uint8Array(row.data))));
}
function ledger(env: TestEnv, id: string) {
  const row = env.__sqlite.prepare("SELECT size, sha256 FROM r2_attachment_objects WHERE attachment_id = ?").get(id) as
    { size: number; sha256: string } | undefined;
  return row ? { size: row.size, sha256: row.sha256 } : undefined;
}
const count = (env: TestEnv, sql: string) => (env.__sqlite.prepare(sql).get() as { n: number }).n;
async function fallbacks(env: TestEnv): Promise<number> {
  await flushR2Usage(env);
  const row = env.__sqlite.prepare("SELECT d1_fallbacks AS n FROM r2_usage").get() as { n: number } | undefined;
  return row?.n ?? 0;
}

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

async function approve(env: TestEnv, admin: ForgedSession, id: string) {
  const response = await call(env, `/api/admin/attachments/${id}/approve`, { method: "POST", session: admin, body: {} });
  assert.equal(response.status, 200, await response.clone().text());
}

test("no binding: step is 0 whatever MEDIA_STEP says; D1 only and the tick does nothing", async () => {
  const { env, author } = await world();
  setStep(env, 4);
  const id = await upload(env, author, 1);
  assert.deepEqual(chunks(env, id).map((c) => c.len > 0), [true]);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM r2_attachment_objects"), 0);
  assert.deepEqual(await runAttachmentMediaTick(env), ZERO);
  assert.equal((await serve(env, id, author)).status, 200);
});

test("step 0 with the binding: no R2 call for uploads, reads or the tick", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  const id = await upload(env, author, 2);
  await approve(env, admin, id);
  assert.ok(hasD1Bytes(env, id));
  assert.equal(ledger(env, id), undefined);
  assert.equal((await serve(env, id, null)).status, 200);
  assert.deepEqual(await runAttachmentMediaTick(env), ZERO);
  assert.deepEqual(bucket.ops, { get: 0, put: 0, head: 0, delete: 0 });
});

test("served bytes equal the uploaded bytes at every step, for pending and approved", async () => {
  for (const step of [0, 1, 2, 3, 4]) {
    resetR2UsageForTests();
    const { env, author, admin } = await world();
    setBucket(env, fakeBucket());
    setStep(env, step);
    const id = await upload(env, author, 20 + step);
    const hash = storedHash(env, id);
    assert.equal(servedSha(await serve(env, id, author)), hash, "pending at step " + step);
    await approve(env, admin, id);
    const approved = await serve(env, id, null);
    assert.equal(approved.status, 200, "approved at step " + step);
    assert.equal(servedSha(approved), hash, "approved at step " + step);
  }
});

test("step 1: uploads stay D1-only; the tick copies old bytes with a verified ledger row and D1 keeps them", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 1);
  const pending = await upload(env, author, 4);
  const approved = await upload(env, author, 5);
  await approve(env, admin, approved);
  assert.equal(bucket.ops.put, 0, "uploads don't touch R2 at step 1");
  const before = { pending: await serve(env, pending, author), approved: await serve(env, approved, null) };
  assert.equal(bucket.ops.get, 0, "reads don't touch R2 at step 1");

  const first = await runAttachmentMediaTick(env);
  assert.equal(first.copied, 2);
  for (const id of [pending, approved]) {
    const object = bucket.objects.get("attachments/" + id) ?? assert.fail("object in R2");
    assert.deepEqual(ledger(env, id), { size: object.length, sha256: hex(object) });
    assert.equal(hex(object), d1Sha(env, id), "R2 copy matches the D1 bytes");
    assert.ok(hasD1Bytes(env, id), "copy keeps the D1 bytes");
  }
  assert.deepEqual(await serve(env, pending, author), before.pending);
  assert.deepEqual(await serve(env, approved, null), before.approved);
  assert.equal(bucket.ops.get, 0);

  // The pass finished: next ticks rest; a fresh pass skips rows already copied.
  const puts = bucket.ops.put;
  assert.deepEqual(await runAttachmentMediaTick(env), ZERO);
  wake(env);
  assert.deepEqual(await runAttachmentMediaTick(env), ZERO);
  assert.equal(bucket.ops.put, puts, "already copied: no second upload");
});

test("step 2: new uploads go to D1 AND R2 with a ledger row; reads stay on D1", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 2);
  const id = await upload(env, author, 6);
  assert.ok(hasD1Bytes(env, id));
  const object = bucket.objects.get("attachments/" + id) ?? assert.fail("object in R2");
  assert.deepEqual(ledger(env, id), { size: object.length, sha256: hex(object) });
  assert.equal(hex(object), d1Sha(env, id));
  assert.equal((await serve(env, id, author)).status, 200);
  assert.equal(bucket.ops.get, 0);
});

test("step 2: a failed R2 put leaves D1 bytes and no ledger row", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  bucket.put = async () => { throw new Error("r2 down"); };
  setBucket(env, bucket);
  setStep(env, 2);
  const id = await upload(env, author, 7);
  assert.ok(hasD1Bytes(env, id));
  assert.equal(ledger(env, id), undefined);
  assert.equal(bucket.objects.size, 0);
});

test("step 3: rows with a ledger row read R2; rows without read D1; a lost object falls back and is counted", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  const old = await upload(env, author, 8);
  await approve(env, admin, old);
  setStep(env, 3);
  const fresh = await upload(env, author, 9);
  await approve(env, admin, fresh);
  assert.ok(hasD1Bytes(env, fresh) && ledger(env, fresh), "step 3 writes like step 2");

  const oldServed = await serve(env, old, null);
  assert.equal(servedSha(oldServed), storedHash(env, old));
  assert.equal(bucket.ops.get, 0, "never read R2 blind for a row without a ledger row");
  assert.equal(await fallbacks(env), 0, "a row without a ledger row isn't a fallback");

  const freshServed = await serve(env, fresh, null);
  assert.equal(servedSha(freshServed), storedHash(env, fresh));
  assert.equal(bucket.ops.get, 1);

  // A stale object under the same key for a row without a ledger row is never served.
  bucket.objects.set("attachments/" + old, png(99));
  assert.deepEqual(await serve(env, old, null), oldServed);

  bucket.objects.delete("attachments/" + fresh);
  assert.deepEqual(await serve(env, fresh, null), freshServed, "D1 still has the bytes");
  assert.equal(await fallbacks(env), 1);
});

test("step 4: new uploads go to R2 only (marker + ledger), served and listed like D1 bytes", async () => {
  const plain = await world();
  const plainId = await upload(plain.env, plain.author, 10);

  const { env, author, other, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  const id = await upload(env, author, 10);
  const stored = bucket.objects.get("attachments/" + id) ?? assert.fail("object in R2");
  assert.deepEqual(chunks(env, id), [{ kind: "pending", seq: 0, len: 0 }]);
  assert.deepEqual(ledger(env, id), { size: stored.length, sha256: hex(stored) });

  assert.deepEqual(await serve(env, id, author), await serve(plain.env, plainId, plain.author));
  assert.equal((await serve(env, id, admin)).status, 200);
  assert.equal((await serve(env, id, other)).status, 404);
  assert.equal((await serve(env, id, null)).status, 404);

  const desk = await call(env, "/api/admin/attachments", { session: admin });
  const deskPlain = await call(plain.env, "/api/admin/attachments", { session: plain.admin });
  const item = (await desk.json<{ attachments: { sizeBytes: number; chunkCount: number }[] }>()).attachments[0];
  const itemPlain = (await deskPlain.json<{ attachments: { sizeBytes: number; chunkCount: number }[] }>()).attachments[0];
  assert.deepEqual({ size: item?.sizeBytes, count: item?.chunkCount }, { size: itemPlain?.sizeBytes, count: itemPlain?.chunkCount });

  // The desk keeps reading the ledger size even with the step set back.
  setStep(env, 0);
  const deskBack = await call(env, "/api/admin/attachments", { session: admin });
  assert.equal((await deskBack.json<{ attachments: { sizeBytes: number }[] }>()).attachments[0]?.sizeBytes, itemPlain?.sizeBytes);
  setStep(env, 4);

  await approve(env, admin, id);
  await approve(plain.env, plain.admin, plainId);
  assert.deepEqual(chunks(env, id), [{ kind: "approved", seq: 0, len: 0 }]);
  assert.deepEqual(await serve(env, id, null), await serve(plain.env, plainId, null));
  const posts = await call(env, "/api/posts?limit=5");
  assert.ok((await posts.text()).includes(id));
});

// Lets the ten minutes an upload's queue entry waits go by.
function due(env: TestEnv) {
  env.__sqlite.prepare("UPDATE r2_deletions SET queued_at = 1").run();
}

test("step 4: a failed R2 upload falls back to D1 bytes with no ledger row", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket({ corruptHead: true });
  setBucket(env, bucket);
  setStep(env, 4);
  const id = await upload(env, author, 11);
  assert.ok(hasD1Bytes(env, id));
  assert.equal(ledger(env, id), undefined);
  assert.equal((await serve(env, id, author)).status, 200);
  // The unverified object waits in the queue, and goes once its image has gone.
  due(env);
  assert.equal((await runAttachmentMediaTick(env, false)).deleted, 0);
  env.__sqlite.prepare("DELETE FROM attachments WHERE id = ?").run(id);
  assert.equal((await runAttachmentMediaTick(env, false)).deleted, 1);
  assert.equal(bucket.objects.size, 0);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM r2_deletions"), 0);
});

test("step 4 move: ledger rows move without a new upload, others copy-then-move, served bytes unchanged", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 1);
  const copied = await upload(env, author, 12);
  await approve(env, admin, copied);
  await runAttachmentMediaTick(env);
  assert.ok(ledger(env, copied));
  setStep(env, 0);
  const uncopied = await upload(env, author, 13);
  const before = { copied: await serve(env, copied, null), uncopied: await serve(env, uncopied, author) };
  const puts = bucket.ops.put;

  setStep(env, 4);
  const moved = await runAttachmentMediaTick(env);
  assert.equal(moved.moved, 2);
  assert.equal(bucket.ops.put, puts + 1, "only the row without a ledger row is uploaded");
  assert.deepEqual(chunks(env, copied), [{ kind: "approved", seq: 0, len: 0 }]);
  assert.deepEqual(chunks(env, uncopied), [{ kind: "pending", seq: 0, len: 0 }]);
  for (const id of [copied, uncopied]) {
    const object = bucket.objects.get("attachments/" + id) ?? assert.fail("object in R2");
    assert.equal(ledger(env, id)?.sha256, hex(object));
    assert.equal(hex(object), storedHash(env, id));
  }
  assert.deepEqual(await serve(env, copied, null), before.copied);
  assert.deepEqual(await serve(env, uncopied, author), before.uncopied);

  wake(env);
  assert.deepEqual(await runAttachmentMediaTick(env), ZERO, "nothing left to move");
});

test("step 4 move: a head that doesn't check out or a wrong stored hash never deletes D1 bytes", async () => {
  const { env, author } = await world();
  const id = await upload(env, author, 14);
  const bucket = fakeBucket({ corruptHead: true });
  setBucket(env, bucket);
  setStep(env, 4);
  const tick = await runAttachmentMediaTick(env);
  assert.equal(tick.moved, 0);
  assert.equal(tick.failed, 1);
  assert.ok(hasD1Bytes(env, id));
  assert.equal(ledger(env, id), undefined);

  // A ledger row whose object went stale: re-uploaded first, then moved.
  const other = await world();
  const otherId = await upload(other.env, other.author, 15);
  const strict = fakeBucket();
  setBucket(other.env, strict);
  setStep(other.env, 1);
  await runAttachmentMediaTick(other.env);
  strict.objects.set("attachments/" + otherId, png(77));
  setStep(other.env, 4);
  const healed = await runAttachmentMediaTick(other.env);
  assert.equal(healed.moved, 1);
  assert.equal(hex(strict.objects.get("attachments/" + otherId) ?? new Uint8Array()), storedHash(other.env, otherId));

  // A stored hash that doesn't match the bytes: R2 refuses the upload.
  const third = await world();
  const thirdId = await upload(third.env, third.author, 16);
  third.env.__sqlite.prepare("UPDATE attachments SET hash = ? WHERE id = ?").run("0".repeat(64), thirdId);
  const refusing = fakeBucket();
  setBucket(third.env, refusing);
  setStep(third.env, 4);
  const refused = await runAttachmentMediaTick(third.env);
  assert.equal(refused.failed, 1);
  assert.equal(refusing.objects.size, 0);
  assert.ok(hasD1Bytes(third.env, thirdId));
});

test("restore: MEDIA_RESTORE=yes at step 3 writes verified R2 bytes back to D1 and keeps ledger + object", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  const approved = await upload(env, author, 17);
  await approve(env, admin, approved);
  const pending = await upload(env, author, 18);
  const tampered = await upload(env, author, 19);
  const before = { approved: await serve(env, approved, null), pending: await serve(env, pending, author) };
  // Same size, different bytes: the restore must refuse it.
  const good = bucket.objects.get("attachments/" + tampered) ?? assert.fail("object");
  const bad = good.slice();
  bad[bad.length - 1] = (bad[bad.length - 1] ?? 0) ^ 0xff;
  bucket.objects.set("attachments/" + tampered, bad);

  // MEDIA_RESTORE does nothing at step 4.
  setRestore(env, true);
  assert.equal((await runAttachmentMediaTick(env)).restored, 0);

  setStep(env, 3);
  const tick = await runAttachmentMediaTick(env);
  assert.equal(tick.restored, 2);
  assert.equal(tick.failed, 1);
  for (const id of [approved, pending]) {
    assert.ok(chunks(env, id).every((c) => c.len > 0), "D1 bytes are back");
    assert.equal(d1Sha(env, id), storedHash(env, id));
    assert.ok(ledger(env, id), "ledger kept");
    assert.ok(bucket.objects.has("attachments/" + id), "object kept");
  }
  assert.deepEqual(chunks(env, approved).map((c) => c.kind), ["approved"]);
  assert.deepEqual(chunks(env, tampered), [{ kind: "pending", seq: 0, len: 0 }], "tampered object: marker kept");

  // Back at step 0 the restored rows serve from D1, identically.
  setRestore(env, false);
  setStep(env, 0);
  assert.deepEqual(await serve(env, approved, null), before.approved);
  assert.deepEqual(await serve(env, pending, author), before.pending);
});

test("guard: over the Class A cap uploads stay in D1 and the job waits; over Class B reads fall back", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  setVar(env, "R2_MAX_CLASS_A", "0");
  const id = await upload(env, author, 30);
  assert.ok(hasD1Bytes(env, id));
  assert.equal(ledger(env, id), undefined);
  assert.equal(bucket.ops.put, 0);
  const cursorBefore = env.__sqlite.prepare("SELECT cursor, mode FROM r2_copy_state").get();
  assert.deepEqual(await runAttachmentMediaTick(env), ZERO);
  assert.deepEqual(env.__sqlite.prepare("SELECT cursor, mode FROM r2_copy_state").get(), cursorBefore, "the job waits in place");
  assert.equal(bucket.ops.put + bucket.ops.head, 0);

  setVar(env, "R2_MAX_CLASS_A", null);
  resetR2UsageForTests();
  setStep(env, 3);
  const both = await upload(env, author, 31);
  await approve(env, admin, both);
  assert.ok(ledger(env, both));
  setVar(env, "R2_MAX_CLASS_B", "0");
  resetR2UsageForTests();
  const gets = bucket.ops.get;
  const served = await serve(env, both, null);
  assert.equal(served.status, 200);
  assert.equal(servedSha(served), storedHash(env, both));
  assert.equal(bucket.ops.get, gets, "no R2 read over the cap");
  assert.equal(await fallbacks(env), 1);
});

test("rejecting an R2 attachment queues its object, and the cron tick deletes it", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  const id = await upload(env, author, 32);
  assert.ok(bucket.objects.has("attachments/" + id));
  const response = await call(env, `/api/admin/attachments/${id}/reject`, { method: "POST", session: admin, body: {} });
  assert.equal(response.status, 200);
  assert.equal((await serve(env, id, author)).status, 404);
  assert.deepEqual(env.__sqlite.prepare("SELECT key FROM r2_deletions").all().map((r) => (r as { key: string }).key), ["attachments/" + id]);
  // Queued deletions drain even at step 0.
  setStep(env, 0);
  await worker.scheduled({ cron: "* * * * *" } as ScheduledController, env);
  assert.equal(bucket.objects.has("attachments/" + id), false);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM r2_deletions"), 0);
});

test("the deletion queue only deletes objects whose attachment is gone, and leaves other kinds' keys alone", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  const id = await upload(env, author, 33);
  // What a table rebuild would do: the ledger row cascades away, the attachment stays.
  env.__sqlite.prepare("DELETE FROM r2_attachment_objects WHERE attachment_id = ?").run(id);
  const gifKey = "gifs/" + crypto.randomUUID();
  bucket.objects.set(gifKey, png(1));
  env.__sqlite.prepare("INSERT INTO r2_deletions (key, queued_at) VALUES (?, 1)").run(gifKey);
  setStep(env, 0);
  const tick = await runAttachmentMediaTick(env);
  assert.equal(tick.deleted, 0);
  assert.ok(bucket.objects.has("attachments/" + id));
  assert.ok(bucket.objects.has(gifKey), "a queued gif object is left alone");
  assert.deepEqual(env.__sqlite.prepare("SELECT key FROM r2_deletions ORDER BY key").all().map((r) => (r as { key: string }).key),
    ["attachments/" + id, gifKey], "the attachment's entry waits until a ledger row vouches for it or it is gone");
});

// D1 can commit a batch and still report an error (a dropped connection).
function commitThenThrow(env: TestEnv, when: RegExp) {
  const db = (env as unknown as { FORUM_DB: { batch(statements: unknown[]): Promise<unknown>; prepare(sql: string): unknown } }).FORUM_DB;
  const seen: string[] = [];
  const prepare = db.prepare.bind(db);
  const batch = db.batch.bind(db);
  db.prepare = (sql: string) => { seen.push(sql); return prepare(sql); };
  db.batch = async (statements: unknown[]) => {
    const result = await batch(statements);
    if (seen.splice(0).some((sql) => when.test(sql))) throw new Error("Network connection lost.");
    return result;
  };
  return () => { db.prepare = prepare; db.batch = batch; };
}

test("step 4 move: a batch that commits but reports an error never costs the R2 copy", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  const id = await upload(env, author, 90);
  await approve(env, admin, id);
  setStep(env, 4);
  const restore = commitThenThrow(env, /UPDATE attachment_chunks SET data = X''/);
  const tick = await runAttachmentMediaTick(env);
  restore();
  assert.equal(tick.failed, 1);
  assert.equal(hasD1Bytes(env, id), false, "the swap did commit");
  assert.ok(bucket.objects.has("attachments/" + id), "R2 holds the only copy");
  assert.equal(servedSha(await serve(env, id)), storedHash(env, id));
});

test("step 4 upload: a batch that commits but reports an error keeps the R2 object", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  const restore = commitThenThrow(env, /INSERT INTO r2_attachment_objects/);
  await assert.rejects(upload(env, author, 91));
  restore();
  const kept = env.__sqlite.prepare("SELECT id FROM attachments").all() as { id: string }[];
  for (const { id } of kept) assert.ok(bucket.objects.has("attachments/" + id), "an attachment row lost its only copy");
});

test("stepping back from 4 to 1 or 2 without a restore still serves marker-only attachments", async () => {
  const { env, author, admin } = await world();
  setBucket(env, fakeBucket());
  setStep(env, 4);
  const id = await upload(env, author, 92);
  assert.equal(servedSha(await serve(env, id, author)), storedHash(env, id), "pending");
  await approve(env, admin, id);
  for (const step of [2, 1]) {
    setStep(env, step);
    assert.equal(servedSha(await serve(env, id)), storedHash(env, id), "step " + step);
  }
});

test("deleting the attachments row directly (the removal clock's path) queues and deletes the R2 object", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  setStep(env, 4);
  const id = await upload(env, author, 93);
  env.__sqlite.prepare("DELETE FROM attachment_chunks WHERE attachment_id = ?").run(id);
  env.__sqlite.prepare("DELETE FROM attachments WHERE id = ?").run(id);
  assert.equal((await runAttachmentMediaTick(env)).deleted, 1);
  assert.equal(bucket.objects.size, 0);
});

test("the media tick adds up stored bytes after work and hourly, not every minute", async () => {
  const { env, author } = await world();
  setBucket(env, fakeBucket());
  await upload(env, author, 94);
  setStep(env, 1);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 12, minute));
  const stored = () => count(env, "SELECT COALESCE(MAX(bytes), 0) AS n FROM r2_usage");
  await runMediaTick(env, at(5));
  const total = count(env, "SELECT SUM(size) AS n FROM r2_attachment_objects");
  assert.equal(stored(), total);
  env.__sqlite.prepare("UPDATE r2_usage SET bytes = 1").run();
  await runMediaTick(env, at(6));
  assert.equal(stored(), 1, "an idle minute leaves the total alone");
  await runMediaTick(env, at(0));
  assert.equal(stored(), total);
});

test("step 2: an image on a reply goes to R2 too", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  await approve(env, admin, await upload(env, author, 95));
  const post = env.__sqlite.prepare("SELECT id FROM posts ORDER BY rowid DESC LIMIT 1").get() as { id: string };
  setStep(env, 2);
  const form = new FormData();
  form.append("body", "me too");
  form.append("images", new File([png(96)], "pic.png", { type: "image/png" }));
  const headers = new Headers({ Cookie: author.cookie, Origin: ORIGIN, "X-CSRF-Token": author.csrf });
  const response = await worker.fetch(
    new Request(ORIGIN + "/api/posts/" + post.id + "/replies", { method: "POST", headers, body: form }), env, ctx);
  assert.equal(response.status, 201, await response.clone().text());
  assert.equal(bucket.objects.size, 1);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM r2_attachment_objects"), 1);
});
