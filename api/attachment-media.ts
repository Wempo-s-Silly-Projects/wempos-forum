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

// Attachment bytes in R2 (docs/r2-migration.md, migration 0142), driven by
// the one MEDIA_STEP switch in api/core/media-store.ts:
// - 0: nothing here calls R2 except draining queued deletions;
// - 1: the minute tick copies old D1 chunk sets to R2 ("copy"; D1 keeps
//   every byte) and records each verified object in r2_attachment_objects;
// - 2: new uploads are also written to R2 (storeUploadInR2, from intake);
// - 3: reads use R2 first, but only for rows with a ledger row;
// - 4: new uploads go to R2 only, and the tick swaps D1 bytes it has
//   verified in R2 for a zero-length marker chunk ("move");
// - MEDIA_RESTORE=yes at step 1..3: the tick writes the R2 bytes back into
//   D1 for every attachment that has only its marker left ("restore").
// Every R2 call except deletes goes through the usage-guarded helpers.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { nowSeconds } from "./core/crypto.ts";
import {
  copiesOldImages, dropUnnamedObject, guardedGet, guardedHeadMatches, guardedPutVerified, joinedHexRows, mediaBucket, r2Allows, r2Only,
  restoreRequested, sha256Hex, writesToR2, type MediaBucket,
} from "./core/media-store.ts";
import { MAX_ATTACHMENT_CHUNK_BYTES } from "./attachments.ts";

type Row = Readonly<Record<string, unknown>>;
export type MediaTick = { copied: number; moved: number; restored: number; skipped: number; failed: number; deleted: number };
type JobMode = "copy" | "move" | "restore";

const KEY_PREFIX = "attachments/";
const KEY_RANGE_END = "attachments0";
// Job budget per tick. Free Workers get 10 ms of CPU, and reading bytes
// (decoding D1's hex, or hashing an R2 object on restore) is the costly
// part, so a tick reads about 1 MiB (always at least one attachment). A move
// whose R2 copy is already in the ledger reads no bytes (one head, one batch).
const JOB_MAX_BYTES = 1024 * 1024;
const JOB_MAX_ATTACHMENTS = 4;
// Chunk rows scanned per tick (an attachment has at most 6 chunks).
const COPY_SCAN_ROWS = 24;
// After a full pass the job rests this long before looking again (a change
// of mode starts a new pass at once).
const COPY_REST_SECONDS = 24 * 60 * 60;
const DELETE_BATCH = 100;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const CHUNK_HEX_SQL = "SELECT hex(data) AS h FROM attachment_chunks WHERE attachment_id = ? AND kind = ? ORDER BY seq";

export function attachmentKey(attachmentId: unknown): string {
  return KEY_PREFIX + String(attachmentId);
}

export function ledgerUpsert(db: ForumDb, attachmentId: unknown, size: number, sha256: string): ForumStatement {
  // ON CONFLICT DO UPDATE, never INSERT OR REPLACE: a REPLACE deletes the old
  // row first, and the delete trigger would queue the object for removal.
  return db.prepare(
    "INSERT INTO r2_attachment_objects (attachment_id, size, sha256, stored_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(attachment_id) DO UPDATE SET size = excluded.size, sha256 = excluded.sha256, stored_at = excluded.stored_at",
  ).bind(attachmentId, size, sha256, nowSeconds());
}

// Intake at step 2+: one new file to R2, verified by size and SHA-256. False
// (nothing left in R2) below step 2, over the usage caps, or on any failure;
// the caller then keeps the bytes in D1.
export async function storeUploadInR2(env: Env, attachmentId: unknown, bytes: Uint8Array, sha256: string): Promise<boolean> {
  const bucket = mediaBucket(env);
  if (!bucket || !writesToR2(env)) return false;
  return guardedPutVerified(env, bucket, attachmentKey(attachmentId), bytes, sha256);
}

// The ledger's size for one attachment, or null when R2 holds no verified
// copy (one primary-key lookup).
export async function ledgerSize(db: ForumDb, attachmentId: unknown): Promise<number | null> {
  const row = await db.prepare("SELECT size FROM r2_attachment_objects WHERE attachment_id = ?").bind(attachmentId).first();
  return row ? Number(row.size) : null;
}

// Reads at step 3+, for a row whose ledger says R2 holds `size` bytes. Null
// (the caller falls back to D1) when the guard says no, R2 fails or misses,
// or the object isn't the size the ledger recorded.
export async function readAttachmentFromR2(env: Env, attachmentId: unknown, size: number): Promise<Uint8Array | null> {
  const bucket = mediaBucket(env);
  if (!bucket) return null;
  const bytes = await guardedGet(env, bucket, attachmentKey(attachmentId));
  return bytes && bytes.length === size ? bytes : null;
}

// After a failed D1 batch: deletes the object unless the attachment exists.
export function dropUnusedAttachmentObject(db: ForumDb, bucket: MediaBucket, attachmentId: string): Promise<void> {
  return dropUnnamedObject(db, bucket, attachmentKey(attachmentId), "SELECT 1 AS ok FROM attachments WHERE id = ?", [attachmentId]);
}

// Every-minute cron entry point (worker.ts scheduled).
export async function runAttachmentMediaTick(env: Env): Promise<MediaTick> {
  const tick: MediaTick = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };
  const bucket = mediaBucket(env);
  if (!bucket) return tick;
  const db = forumDb(env);
  tick.deleted = await drainDeletions(db, bucket);
  const mode = jobMode(env);
  if (mode) await jobStep(env, db, bucket, mode, tick);
  return tick;
}

function jobMode(env: Env): JobMode | null {
  if (restoreRequested(env)) return "restore";
  if (r2Only(env)) return "move";
  return copiesOldImages(env) ? "copy" : null;
}

// Deletes queued R2 objects, but only for attachments that are really gone.
async function drainDeletions(db: ForumDb, bucket: MediaBucket): Promise<number> {
  const queued = await db.prepare(
    "SELECT q.key, EXISTS (SELECT 1 FROM attachments a WHERE a.id = substr(q.key, " + (KEY_PREFIX.length + 1) + ")) AS still_there " +
    // Only attachment keys: gifs/ and avatars/ share this queue. A prefix
    // range ('attachments/' up to 'attachments0', '0' follows '/') uses the
    // primary-key index.
    "FROM r2_deletions q WHERE q.key >= ? AND q.key < ? ORDER BY q.queued_at, q.key LIMIT " + DELETE_BATCH,
  ).bind(KEY_PREFIX, KEY_RANGE_END).all();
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

type Candidate = { id: string; kinds: Set<string>; bytes: number; r2Size: number | null; r2Sha: string };
type Action = "copy" | "move" | "copy-move" | "restore";

// Groups scanned chunk rows by attachment, dropping the last group when the
// scan may have cut it short.
function groupCandidates(rows: readonly Row[], full: boolean): Candidate[] {
  const groups: Candidate[] = [];
  for (const row of rows) {
    const id = String(row.attachment_id);
    let group = groups[groups.length - 1];
    if (!group || group.id !== id) {
      group = { id, kinds: new Set(), bytes: 0, r2Size: row.r2_size == null ? null : Number(row.r2_size), r2Sha: String(row.r2_sha ?? "") };
      groups.push(group);
    }
    group.kinds.add(String(row.kind));
    group.bytes += Number(row.len) || 0;
  }
  if (full && groups.length > 1) groups.pop();
  return groups;
}

// What the job does with one attachment in `mode`, or null (nothing to do).
function actionFor(mode: JobMode, group: Candidate): Action | null {
  if (group.kinds.size !== 1) return null;
  if (mode === "restore") return group.bytes === 0 && group.r2Size !== null ? "restore" : null;
  if (group.bytes === 0) return null;
  if (mode === "copy") return group.r2Size === null ? "copy" : null;
  return group.r2Size === group.bytes ? "move" : "copy-move";
}

// Bytes the action reads, for the per-tick budget.
function actionCost(action: Action, group: Candidate): number {
  if (action === "move") return 0;
  return action === "restore" ? group.r2Size ?? 0 : group.bytes;
}

async function jobStep(env: Env, db: ForumDb, bucket: MediaBucket, mode: JobMode, tick: MediaTick): Promise<void> {
  const state = await db.prepare("SELECT cursor, finished_at, mode FROM r2_copy_state WHERE id = 1").bind().first();
  if (!state) return;
  const sameMode = String(state.mode ?? "") === mode;
  if (sameMode && state.finished_at != null && nowSeconds() - Number(state.finished_at) < COPY_REST_SECONDS) return;
  // Over the usage caps: wait (the cursor stays put) instead of skipping rows.
  if (!(await r2Allows(env, mode === "restore" ? "B" : "A"))) return;
  let cursor = sameMode ? String(state.cursor ?? "") : "";
  const scanned = await db.prepare(
    "SELECT c.attachment_id, c.kind, length(c.data) AS len, o.size AS r2_size, o.sha256 AS r2_sha " +
    "FROM attachment_chunks c LEFT JOIN r2_attachment_objects o ON o.attachment_id = c.attachment_id " +
    "WHERE c.attachment_id > ? ORDER BY c.attachment_id, c.kind, c.seq LIMIT " + COPY_SCAN_ROWS,
  ).bind(cursor).all();
  const rows = scanned.results || [];
  const full = rows.length === COPY_SCAN_ROWS;
  const groups = groupCandidates(rows, full);
  let handled = 0;
  let bytes = 0;
  for (const group of groups) {
    const action = actionFor(mode, group);
    const cost = action ? actionCost(action, group) : 0;
    if (action && handled > 0 && (handled >= JOB_MAX_ATTACHMENTS || bytes + cost > JOB_MAX_BYTES)) break;
    cursor = group.id;
    if (!action) continue;
    handled += 1;
    bytes += cost;
    await runAction(env, db, bucket, action, group, tick);
  }
  const finishedPass = !full && cursor === (groups[groups.length - 1]?.id ?? cursor);
  await db.batch([
    db.prepare("UPDATE r2_copy_state SET cursor = ?, finished_at = ?, mode = ? WHERE id = 1")
      .bind(finishedPass ? "" : cursor, finishedPass ? nowSeconds() : null, mode),
  ]);
}

async function runAction(env: Env, db: ForumDb, bucket: MediaBucket, action: Action, group: Candidate, tick: MediaTick): Promise<void> {
  const kind = [...group.kinds][0] ?? "";
  try {
    if (action === "restore") await restoreOne(env, db, bucket, group, kind, tick);
    else if (action === "move" && await guardedHeadMatches(env, bucket, attachmentKey(group.id), group.bytes, group.r2Sha)) {
      await db.batch(markerSwap(db, group.id, kind));
      tick.moved += 1;
    } else await copyOne(env, db, bucket, group.id, kind, action !== "copy", tick);
  } catch (error) {
    tick.failed += 1;
    console.error("r2 attachment job failed; D1 left as it was:", error instanceof Error ? error.message : "unknown");
  }
}

// Replaces the chunk set of `kind` with one zero-length marker. A no-op when
// the set changed kind meanwhile (approval relabels it); the next pass retries.
function markerSwap(db: ForumDb, attachmentId: string, kind: string): ForumStatement[] {
  return [
    db.prepare("DELETE FROM attachment_chunks WHERE attachment_id = ? AND kind = ? AND seq > 0").bind(attachmentId, kind),
    db.prepare("UPDATE attachment_chunks SET data = X'' WHERE attachment_id = ? AND kind = ? AND seq = 0").bind(attachmentId, kind),
  ];
}

// Copies the D1 bytes to R2 (R2 checks the SHA-256 on put, then head checks
// size and hash), records the ledger row and, for a move, swaps the D1 bytes
// for the marker in the same batch.
async function copyOne(env: Env, db: ForumDb, bucket: MediaBucket, id: string, kind: string, alsoMove: boolean, tick: MediaTick): Promise<void> {
  const meta = await db.prepare("SELECT hash FROM attachments WHERE id = ?").bind(id).first();
  const bytes = await joinedHexRows(db, CHUNK_HEX_SQL, [id, kind]);
  if (!meta || !bytes) { tick.skipped += 1; return; }
  const stored = String(meta.hash || "");
  // Legacy rows without a hash: hash here (rare, and small).
  const sha256 = SHA256_HEX.test(stored) ? stored : await sha256Hex(bytes);
  if (!(await guardedPutVerified(env, bucket, attachmentKey(id), bytes, sha256))) { tick.failed += 1; return; }
  const statements = [ledgerUpsert(db, id, bytes.length, sha256), ...(alsoMove ? markerSwap(db, id, kind) : [])];
  try {
    await db.batch(statements);
  } catch (error) {
    // Usually the attachment went away meanwhile (the ledger's foreign key fails).
    await dropUnusedAttachmentObject(db, bucket, id);
    throw error;
  }
  if (alsoMove) tick.moved += 1;
  else tick.copied += 1;
}

// The way back from step 4: R2 bytes whose SHA-256 matches the ledger are
// written back as D1 chunks, as intake would have. Ledger and object stay.
async function restoreOne(env: Env, db: ForumDb, bucket: MediaBucket, group: Candidate, kind: string, tick: MediaTick): Promise<void> {
  const bytes = await guardedGet(env, bucket, attachmentKey(group.id));
  if (!bytes || bytes.length !== group.r2Size || await sha256Hex(bytes) !== group.r2Sha) { tick.failed += 1; return; }
  const statements = [
    db.prepare("DELETE FROM attachment_chunks WHERE attachment_id = ? AND kind = ? AND length(data) = 0").bind(group.id, kind),
  ];
  for (let seq = 0, offset = 0; offset < bytes.length; seq += 1, offset += MAX_ATTACHMENT_CHUNK_BYTES) {
    // Skipped when the marker changed kind meanwhile (approval relabels it).
    statements.push(db.prepare(
      "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) SELECT ?, ?, ?, ? " +
      "WHERE NOT EXISTS (SELECT 1 FROM attachment_chunks WHERE attachment_id = ? AND kind <> ?)",
    ).bind(group.id, kind, seq, bytes.subarray(offset, offset + MAX_ATTACHMENT_CHUNK_BYTES), group.id, kind));
  }
  await db.batch(statements);
  tick.restored += 1;
}
