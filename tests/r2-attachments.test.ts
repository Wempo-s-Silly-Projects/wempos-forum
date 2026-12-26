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

// Attachment bytes in R2 (docs/r2-migration.md). The MEDIA bucket is an
// in-memory fake with the R2Bucket calls the code uses (get/put/head/delete);
// put checks the sha256 option like R2 does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.ts";
import { runAttachmentMediaTick } from "../api/attachment-media.ts";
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
const hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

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

function setBucket(env: TestEnv, bucket: Bucket | null) {
  const bag = env as unknown as Record<string, unknown>;
  if (bucket) bag.MEDIA = bucket;
  else delete bag.MEDIA;
}
function setJob(env: TestEnv, mode: string | null) {
  const bag = env as unknown as Record<string, unknown>;
  if (mode) bag.MEDIA_COPY_JOB = mode;
  else delete bag.MEDIA_COPY_JOB;
}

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

function chunks(env: TestEnv, id: string) {
  return env.__sqlite.prepare(
    "SELECT kind, seq, length(data) AS len FROM attachment_chunks WHERE attachment_id = ? ORDER BY kind, seq",
  ).all(id).map((row) => ({ ...row })) as { kind: string; seq: number; len: number }[];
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

test("no binding: uploads stay in D1 chunks exactly as before and the tick does nothing", async () => {
  const { env, author } = await world();
  const id = await upload(env, author, 1);
  assert.deepEqual(chunks(env, id).map((c) => c.len > 0), [true]);
  assert.equal((env.__sqlite.prepare("SELECT COUNT(*) AS n FROM r2_attachment_objects").get() as { n: number }).n, 0);
  setJob(env, "move");
  const tick = await runAttachmentMediaTick(env);
  assert.deepEqual(tick, { copied: 0, moved: 0, skipped: 0, failed: 0, deleted: 0 });
  assert.equal((await serve(env, id, author)).status, 200);
});

test("binding present: a new upload goes to R2 with a zero-length marker in D1, served identically", async () => {
  const plain = await world();
  const plainId = await upload(plain.env, plain.author, 2);

  const { env, author, other, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  const id = await upload(env, author, 2);
  const stored = bucket.objects.get("attachments/" + id) ?? assert.fail("object in R2");
  assert.deepEqual(chunks(env, id), [{ kind: "pending", seq: 0, len: 0 }]);
  const ledger = env.__sqlite.prepare("SELECT size, sha256 FROM r2_attachment_objects WHERE attachment_id = ?").get(id) as { size: number; sha256: string };
  assert.equal(ledger.size, stored.length);
  assert.equal(ledger.sha256, hex(stored));

  // Pending: only the author and staff see it; same bytes and headers as D1.
  const pendingD1 = await serve(plain.env, plainId, plain.author);
  const pendingR2 = await serve(env, id, author);
  assert.deepEqual(pendingR2, pendingD1);
  assert.equal((await serve(env, id, admin)).status, 200);
  assert.equal((await serve(env, id, other)).status, 404);
  assert.equal((await serve(env, id, null)).status, 404);

  // The desk shows the same size and chunk count it would for D1 bytes.
  const desk = await call(env, "/api/admin/attachments", { session: admin });
  const deskPlain = await call(plain.env, "/api/admin/attachments", { session: plain.admin });
  const item = (await desk.json<{ attachments: { sizeBytes: number; chunkCount: number }[] }>()).attachments[0];
  const itemPlain = (await deskPlain.json<{ attachments: { sizeBytes: number; chunkCount: number }[] }>()).attachments[0];
  assert.deepEqual({ size: item?.sizeBytes, count: item?.chunkCount }, { size: itemPlain?.sizeBytes, count: itemPlain?.chunkCount });

  // Approved: public, same response as the D1 copy.
  await approve(env, admin, id);
  await approve(plain.env, plain.admin, plainId);
  assert.deepEqual(chunks(env, id), [{ kind: "approved", seq: 0, len: 0 }]);
  assert.deepEqual(await serve(env, id, null), await serve(plain.env, plainId, null));
  assert.equal((await serve(env, id, null)).status, 200);

  // The post's metadata still lists it (the marker counts as bytes).
  const posts = await call(env, "/api/posts?limit=5");
  assert.match(await posts.text(), new RegExp(id));
});

test("binding present: an old D1-only attachment still serves (R2 miss falls back to the chunks)", async () => {
  const { env, author, admin } = await world();
  const id = await upload(env, author, 3);
  await approve(env, admin, id);
  const before = await serve(env, id, null);
  const bucket = fakeBucket();
  setBucket(env, bucket);
  assert.deepEqual(await serve(env, id, null), before);
  assert.equal(bucket.ops.get, 1);
});

test("binding present but R2 put fails: the upload falls back to D1 chunks", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  bucket.put = async () => { throw new Error("r2 down"); };
  setBucket(env, bucket);
  const id = await upload(env, author, 9);
  assert.deepEqual(chunks(env, id).map((c) => c.len > 0), [true]);
  assert.equal((await serve(env, id, author)).status, 200);
});

test("copy job: off by default, 'copy' keeps D1, 'move' deletes D1 only after verifying, and reruns are no-ops", async () => {
  const { env, author, admin } = await world();
  const pending = await upload(env, author, 4);
  const approved = await upload(env, author, 5);
  await approve(env, admin, approved);
  const before = { pending: await serve(env, pending, author), approved: await serve(env, approved, null) };
  const bucket = fakeBucket();
  setBucket(env, bucket);

  assert.deepEqual(await runAttachmentMediaTick(env), { copied: 0, moved: 0, skipped: 0, failed: 0, deleted: 0 });
  assert.equal(bucket.ops.put, 0);

  setJob(env, "copy");
  const first = await runAttachmentMediaTick(env);
  assert.equal(first.copied, 2);
  assert.equal(bucket.objects.size, 2);
  assert.ok(chunks(env, pending).every((c) => c.len > 0), "copy mode keeps the D1 bytes");
  const puts = bucket.ops.put;
  // The pass finished, so the next ticks rest (and would skip copied rows anyway).
  assert.deepEqual(await runAttachmentMediaTick(env), { copied: 0, moved: 0, skipped: 0, failed: 0, deleted: 0 });
  env.__sqlite.prepare("UPDATE r2_copy_state SET finished_at = NULL").run();
  await runAttachmentMediaTick(env);
  assert.equal(bucket.ops.put, puts, "already copied: no second upload");

  setJob(env, "move");
  env.__sqlite.prepare("UPDATE r2_copy_state SET finished_at = NULL").run();
  const moved = await runAttachmentMediaTick(env);
  assert.equal(moved.moved, 2);
  assert.equal(bucket.ops.put, puts, "verified copies are not uploaded again");
  assert.deepEqual(chunks(env, pending), [{ kind: "pending", seq: 0, len: 0 }]);
  assert.deepEqual(chunks(env, approved), [{ kind: "approved", seq: 0, len: 0 }]);
  assert.deepEqual(await serve(env, pending, author), before.pending);
  assert.deepEqual(await serve(env, approved, null), before.approved);

  env.__sqlite.prepare("UPDATE r2_copy_state SET finished_at = NULL").run();
  const again = await runAttachmentMediaTick(env);
  assert.deepEqual(again, { copied: 0, moved: 0, skipped: 0, failed: 0, deleted: 0 });
});

test("copy job: a size/hash that doesn't check out never deletes the D1 bytes", async () => {
  const { env, author } = await world();
  const id = await upload(env, author, 6);
  const bucket = fakeBucket({ corruptHead: true });
  setBucket(env, bucket);
  setJob(env, "move");
  const tick = await runAttachmentMediaTick(env);
  assert.equal(tick.moved, 0);
  assert.equal(tick.failed, 1);
  assert.ok(chunks(env, id).every((c) => c.len > 0));

  // A stored hash that doesn't match the bytes: R2 refuses the upload.
  const other = await world();
  const otherId = await upload(other.env, other.author, 7);
  other.env.__sqlite.prepare("UPDATE attachments SET hash = ? WHERE id = ?").run("0".repeat(64), otherId);
  const strict = fakeBucket();
  setBucket(other.env, strict);
  setJob(other.env, "move");
  const refused = await runAttachmentMediaTick(other.env);
  assert.equal(refused.failed, 1);
  assert.equal(strict.objects.size, 0);
  assert.ok(chunks(other.env, otherId).every((c) => c.len > 0));
});

test("rejecting an R2 attachment queues its object, and the cron tick deletes it", async () => {
  const { env, author, admin } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  const id = await upload(env, author, 8);
  assert.ok(bucket.objects.has("attachments/" + id));
  const response = await call(env, `/api/admin/attachments/${id}/reject`, { method: "POST", session: admin, body: {} });
  assert.equal(response.status, 200);
  assert.equal((await serve(env, id, author)).status, 404);
  assert.deepEqual(env.__sqlite.prepare("SELECT key FROM r2_deletions").all().map((r) => (r as { key: string }).key), ["attachments/" + id]);
  await worker.scheduled({ cron: "* * * * *" } as ScheduledController, env);
  assert.equal(bucket.objects.has("attachments/" + id), false);
  assert.equal((env.__sqlite.prepare("SELECT COUNT(*) AS n FROM r2_deletions").get() as { n: number }).n, 0);
});

test("the deletion queue never deletes an object whose attachment still exists", async () => {
  const { env, author } = await world();
  const bucket = fakeBucket();
  setBucket(env, bucket);
  const id = await upload(env, author, 10);
  // What a table rebuild would do: the ledger row cascades away, the attachment stays.
  env.__sqlite.prepare("DELETE FROM r2_attachment_objects WHERE attachment_id = ?").run(id);
  const tick = await runAttachmentMediaTick(env);
  assert.equal(tick.deleted, 0);
  assert.ok(bucket.objects.has("attachments/" + id));
  assert.equal((await serve(env, id, author)).status, 200);
});
