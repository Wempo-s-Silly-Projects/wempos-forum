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

// Attachment bytes in R2 (docs/r2-migration.md, migration 0133). Everything
// here is a no-op until the MEDIA R2 binding exists, so this ships safely
// before R2 is switched on:
// - reads: R2 first (key attachments/<id>), then the D1 chunks;
// - the every-minute tick: deletes queued R2 objects whose attachment is gone,
//   and, only when MEDIA_COPY_JOB is "copy" or "move", copies a few D1 chunk
//   sets to R2 ("move" then swaps the D1 bytes for a zero-length marker, but
//   only after R2's head() shows the right size and SHA-256).
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { blobToUint8Array } from "./core/images.ts";
import { nowSeconds } from "./core/crypto.ts";

// The R2Bucket calls this file uses (tests hand in an in-memory fake).
export interface MediaBucket {
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  head(key: string): Promise<{ readonly size: number; readonly checksums: { readonly sha256?: ArrayBuffer | undefined } } | null>;
  put(key: string, value: Uint8Array, options: { sha256: string }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

type MediaEnv = { readonly MEDIA?: unknown; readonly MEDIA_COPY_JOB?: unknown };
type Row = Readonly<Record<string, unknown>>;
export type MediaTick = { copied: number; moved: number; skipped: number; failed: number; deleted: number };

const KEY_PREFIX = "attachments/";
// Copy job budget per tick: a few attachments, ~8 MiB of bytes (always at
// least one attachment). Reading and uploading is I/O; the job never hashes
// the bytes itself (R2 checks the stored SHA-256 on put), so the CPU cost is
// one copy of the bytes. Subrequests: ~5 per attachment, far under 1,000.
const COPY_MAX_ATTACHMENTS = 3;
const COPY_MAX_BYTES = 8 * 1024 * 1024;
// Chunk rows scanned per tick (an attachment has at most 6 chunks).
const COPY_SCAN_ROWS = 24;
// After a full pass the job rests this long before looking again.
const COPY_REST_SECONDS = 24 * 60 * 60;
const DELETE_BATCH = 100;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export function mediaBucket(env: MediaEnv | null | undefined): MediaBucket | null {
  const bucket = env?.MEDIA as MediaBucket | undefined;
  return bucket && typeof bucket.get === "function" ? bucket : null;
}

export function attachmentKey(attachmentId: unknown): string {
  return KEY_PREFIX + String(attachmentId);
}

function bufferHex(buffer: ArrayBuffer | undefined): string {
  if (!buffer) return "";
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The attachment's bytes from R2, or null (no binding, no object, or R2
// failed: the caller falls back to the D1 chunks).
export async function readAttachmentObject(bucket: MediaBucket | null, attachmentId: unknown): Promise<Uint8Array | null> {
  if (!bucket) return null;
  try {
    const object = await bucket.get(attachmentKey(attachmentId));
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  } catch (error) {
    console.error("r2 attachment read failed; using D1:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

// Uploads bytes whose SHA-256 is `sha256` (R2 refuses the put on a mismatch),
// then confirms size and hash with head(). True only when both check out.
export async function putVerifiedObject(bucket: MediaBucket, attachmentId: unknown, bytes: Uint8Array, sha256: string): Promise<boolean> {
  await bucket.put(attachmentKey(attachmentId), bytes, { sha256 });
  return verifyObject(bucket, attachmentId, bytes.length, sha256);
}

async function verifyObject(bucket: MediaBucket, attachmentId: unknown, size: number, sha256: string): Promise<boolean> {
  const head = await bucket.head(attachmentKey(attachmentId));
  return Boolean(head) && head?.size === size && bufferHex(head?.checksums.sha256) === sha256;
}

export function ledgerUpsert(db: ForumDb, attachmentId: unknown, size: number, sha256: string) {
  // ON CONFLICT DO UPDATE, never INSERT OR REPLACE: a REPLACE deletes the old
  // row first, and the delete trigger would queue the object for removal.
  return db.prepare(
    "INSERT INTO r2_attachment_objects (attachment_id, size, sha256, stored_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(attachment_id) DO UPDATE SET size = excluded.size, sha256 = excluded.sha256, stored_at = excluded.stored_at",
  ).bind(attachmentId, size, sha256, nowSeconds());
}

// Every-minute cron entry point (worker.ts scheduled).
export async function runAttachmentMediaTick(env: Env): Promise<MediaTick> {
  const tick: MediaTick = { copied: 0, moved: 0, skipped: 0, failed: 0, deleted: 0 };
  const bucket = mediaBucket(env);
  if (!bucket) return tick;
  const db = forumDb(env);
  tick.deleted = await drainDeletions(db, bucket);
  const mode = (env as MediaEnv).MEDIA_COPY_JOB;
  if (mode === "copy" || mode === "move") await copyStep(db, bucket, mode, tick);
  return tick;
}

// Deletes queued R2 objects, but only for attachments that are really gone.
async function drainDeletions(db: ForumDb, bucket: MediaBucket): Promise<number> {
  const queued = await db.prepare(
    "SELECT q.key, EXISTS (SELECT 1 FROM attachments a WHERE a.id = substr(q.key, " + (KEY_PREFIX.length + 1) + ")) AS still_there " +
    "FROM r2_deletions q ORDER BY q.queued_at, q.key LIMIT " + DELETE_BATCH,
  ).bind().all();
  const rows = queued.results || [];
  if (rows.length === 0) return 0;
  const gone = rows.filter((row) => !Number(row.still_there)).map((row) => String(row.key));
  if (gone.length > 0) await bucket.delete(gone);
  const keys = rows.map((row) => String(row.key));
  await db.batch([
    db.prepare("DELETE FROM r2_deletions WHERE key IN (" + keys.map(() => "?").join(", ") + ")").bind(...keys),
  ]);
  return gone.length;
}

type Candidate = { id: string; kinds: Set<string>; bytes: number; r2Size: number | null; r2Sha: string | null };

// Groups scanned chunk rows by attachment, dropping the last group when the
// scan may have cut it short.
function groupCandidates(rows: readonly Row[], full: boolean): Candidate[] {
  const groups: Candidate[] = [];
  for (const row of rows) {
    const id = String(row.attachment_id);
    let group = groups[groups.length - 1];
    if (!group || group.id !== id) {
      group = { id, kinds: new Set(), bytes: 0, r2Size: row.r2_size == null ? null : Number(row.r2_size), r2Sha: row.r2_sha == null ? null : String(row.r2_sha) };
      groups.push(group);
    }
    group.kinds.add(String(row.kind));
    group.bytes += Number(row.len) || 0;
  }
  if (full && groups.length > 1) groups.pop();
  return groups;
}

async function copyStep(db: ForumDb, bucket: MediaBucket, mode: "copy" | "move", tick: MediaTick): Promise<void> {
  const state = await db.prepare("SELECT cursor, finished_at FROM r2_copy_state WHERE id = 1").bind().first();
  if (!state) return;
  if (state.finished_at != null && nowSeconds() - Number(state.finished_at) < COPY_REST_SECONDS) return;
  const scanned = await db.prepare(
    "SELECT c.attachment_id, c.kind, length(c.data) AS len, o.size AS r2_size, o.sha256 AS r2_sha " +
    "FROM attachment_chunks c LEFT JOIN r2_attachment_objects o ON o.attachment_id = c.attachment_id " +
    "WHERE c.attachment_id > ? ORDER BY c.attachment_id, c.kind, c.seq LIMIT " + COPY_SCAN_ROWS,
  ).bind(String(state.cursor ?? "")).all();
  const rows = scanned.results || [];
  const full = rows.length === COPY_SCAN_ROWS;
  const groups = groupCandidates(rows, full);
  let cursor = String(state.cursor ?? "");
  let handled = 0;
  let bytes = 0;
  for (const group of groups) {
    if (handled > 0 && (handled >= COPY_MAX_ATTACHMENTS || bytes + group.bytes > COPY_MAX_BYTES)) break;
    cursor = group.id;
    if (group.bytes === 0 || group.kinds.size !== 1 || (mode === "copy" && group.r2Size !== null)) continue;
    handled += 1;
    bytes += group.bytes;
    await copyOne(db, bucket, mode, group, tick);
  }
  const finishedPass = !full && cursor === (groups[groups.length - 1]?.id ?? cursor);
  await db.batch([
    db.prepare("UPDATE r2_copy_state SET cursor = ?, finished_at = ? WHERE id = 1")
      .bind(finishedPass ? "" : cursor, finishedPass ? nowSeconds() : null),
  ]);
}

async function copyOne(db: ForumDb, bucket: MediaBucket, mode: "copy" | "move", group: Candidate, tick: MediaTick): Promise<void> {
  const kind = [...group.kinds][0] ?? "";
  try {
    const meta = await db.prepare("SELECT hash FROM attachments WHERE id = ?").bind(group.id).first();
    const loaded = await db.prepare(
      "SELECT data FROM attachment_chunks WHERE attachment_id = ? AND kind = ? ORDER BY seq",
    ).bind(group.id, kind).all();
    const parts = (loaded.results || []).map((row) => blobToUint8Array(row.data));
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    if (!meta || total === 0) { tick.skipped += 1; return; }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    const stored = String(meta.hash || "");
    // Legacy rows without a hash: hash here (rare, and small).
    const sha256 = SHA256_HEX.test(stored) ? stored : await sha256HexOf(bytes);
    const alreadyThere = group.r2Size === total && group.r2Sha === sha256 &&
      await verifyObject(bucket, group.id, total, sha256);
    if (!alreadyThere && !(await putVerifiedObject(bucket, group.id, bytes, sha256))) {
      // Reads try R2 first, so an object that didn't verify must not stay.
      await bucket.delete(attachmentKey(group.id));
      tick.failed += 1;
      return;
    }
    const statements = [ledgerUpsert(db, group.id, total, sha256)];
    if (mode === "move") {
      statements.push(
        db.prepare("DELETE FROM attachment_chunks WHERE attachment_id = ? AND kind = ?").bind(group.id, kind),
        db.prepare(
          "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, ?, 0, X'')",
        ).bind(group.id, kind),
      );
    }
    try {
      await db.batch(statements);
    } catch (error) {
      // The attachment went away meanwhile (the ledger's foreign key fails):
      // nothing in D1 points at the upload any more.
      if (!alreadyThere) await bucket.delete(attachmentKey(group.id));
      throw error;
    }
    if (mode === "move") tick.moved += 1;
    else tick.copied += 1;
  } catch (error) {
    tick.failed += 1;
    console.error("r2 attachment copy failed; D1 bytes kept:", error instanceof Error ? error.message : "unknown");
  }
}

async function sha256HexOf(bytes: Uint8Array): Promise<string> {
  return bufferHex(await crypto.subtle.digest("SHA-256", bytes));
}
