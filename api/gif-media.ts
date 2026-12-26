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

// Gallery image (gifs) bytes in R2 (docs/r2-migration.md, migration 0144).
// Follows the one MEDIA_STEP switch in core/media-store.ts:
// - gifBytes() is the ONE place a gallery image's bytes are fetched (the
//   serve route, upload dedup and attachments.ts library-GIF references);
// - gifStoreStatements() is how intake writes bytes (D1, D1 + R2, or R2 with
//   a zero-length marker chunk, by step);
// - runGifMediaTick() is the minute cron: drains queued 'gifs/' deletions,
//   then copies (steps 1-3), moves (step 4) or restores (MEDIA_RESTORE).
// Moderation keeps deciding everything from the gifs row; nothing here looks
// at status or visibility.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { nowSeconds } from "./core/crypto.ts";
import {
  dropUnnamedObject, guardedGet, guardedHeadMatches, guardedPutVerified, joinedHexRows, mediaBucket, mediaStep,
  noteR2, readsFromR2, restoreRequested, r2Only, sha256Hex, writesToR2,
  type MediaBucket,
} from "./core/media-store.ts";

const KEY_PREFIX = "gifs/";
// D1 caps a BLOB at 2,000,000 bytes; intake has always chunked at this size.
export const GIF_CHUNK_BYTES = 2_000_000 - 100_000;
// Copy/move/restore budget per tick: a few images, ~8 MiB (always at least
// one). One SHA-256 per image (native digest) plus a hex decode.
const JOB_MAX_GIFS = 3;
const JOB_MAX_BYTES = 8 * 1024 * 1024;
const JOB_SCAN_ROWS = 12;
const JOB_REST_SECONDS = 24 * 60 * 60;
const DELETE_BATCH = 100;
const D1_BYTES_SQL = "SELECT hex(data) AS h FROM gif_chunks WHERE gif_id = ? ORDER BY seq";

export type GifMediaTick = { copied: number; moved: number; restored: number; skipped: number; failed: number; deleted: number };
type JobMode = "copy" | "move" | "restore";
type Row = Readonly<Record<string, unknown>>;

export function gifKey(gifId: unknown): string {
  return KEY_PREFIX + String(gifId);
}

// D1 chunks only (hex read, never raw BLOBs). Null for no rows or only the
// zero-length marker.
export function d1GifBytes(db: ForumDb, gifId: unknown): Promise<Uint8Array | null> {
  return joinedHexRows(db, D1_BYTES_SQL, [gifId]);
}

async function ledgerRow(db: ForumDb, gifId: unknown): Promise<{ size: number; sha256: string } | null> {
  const row = await db.prepare("SELECT size, sha256 FROM r2_gif_objects WHERE gif_id = ?").bind(gifId).first();
  return row ? { size: Number(row.size), sha256: String(row.sha256) } : null;
}

async function r2Copy(env: Env, bucket: MediaBucket, gifId: unknown, size: number): Promise<Uint8Array | null> {
  const bytes = await guardedGet(env, bucket, gifKey(gifId));
  return bytes && bytes.length === size ? bytes : null;
}

// THE byte fetch for a gallery image. Null is the caller's shared 404.
// Step 3+: R2 first, but only when the ledger says the object is there
// (never blind: an old bucket may hold stale objects under the same key);
// every step-3+ read that still comes from D1 is counted as a fallback.
// Steps 1-2: D1, and R2 (ledger rows only) when D1 holds just the marker,
// so stepping back from 4 serves while the restore job runs.
export async function gifBytes(env: Env, gifId: unknown): Promise<Uint8Array | null> {
  const db = forumDb(env);
  const bucket = mediaBucket(env);
  const step = mediaStep(env);
  if (!bucket || step === 0) return d1GifBytes(db, gifId);
  if (readsFromR2(env)) {
    const ledger = await ledgerRow(db, gifId);
    const fromR2 = ledger ? await r2Copy(env, bucket, gifId, ledger.size) : null;
    if (fromR2) return fromR2;
    const fromD1 = await d1GifBytes(db, gifId);
    if (fromD1) await noteR2(env, "fallback");
    return fromD1;
  }
  const fromD1 = await d1GifBytes(db, gifId);
  if (fromD1) return fromD1;
  const ledger = await ledgerRow(db, gifId);
  return ledger ? r2Copy(env, bucket, gifId, ledger.size) : null;
}

export function gifChunkStatements(db: ForumDb, gifId: unknown, bytes: Uint8Array): ForumStatement[] {
  const statements: ForumStatement[] = [];
  for (let seq = 0, offset = 0; offset < bytes.length; seq += 1, offset += GIF_CHUNK_BYTES) {
    statements.push(
      db.prepare("INSERT INTO gif_chunks (gif_id, seq, data) VALUES (?, ?, ?)")
        .bind(gifId, seq, bytes.subarray(offset, offset + GIF_CHUNK_BYTES)),
    );
  }
  return statements;
}

function markerStatement(db: ForumDb, gifId: unknown): ForumStatement {
  return db.prepare("INSERT INTO gif_chunks (gif_id, seq, data) VALUES (?, 0, X'')").bind(gifId);
}

function ledgerUpsert(db: ForumDb, gifId: unknown, size: number, sha256: string): ForumStatement {
  // ON CONFLICT DO UPDATE, never INSERT OR REPLACE: a REPLACE deletes the old
  // row first, and the delete trigger would queue the object for removal.
  return db.prepare(
    "INSERT INTO r2_gif_objects (gif_id, size, sha256, stored_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(gif_id) DO UPDATE SET size = excluded.size, sha256 = excluded.sha256, stored_at = excluded.stored_at",
  ).bind(gifId, size, sha256, nowSeconds());
}

function ledgerDelete(db: ForumDb, gifId: unknown): ForumStatement {
  return db.prepare("DELETE FROM r2_gif_objects WHERE gif_id = ?").bind(gifId);
}

export type GifStore = { statements: ForumStatement[]; inR2: boolean };

// The chunk (and ledger) statements that store `bytes` (whose SHA-256 is
// `sha256`) for gif `gifId`. They go in the same batch as, and after, the
// gifs insert. Steps 0-1: D1 only. 2-3: D1 + R2 + ledger. 4: R2 + marker +
// ledger. R2 refused or failed: D1 alone. `replacing` (new bytes for an
// existing id, after its chunks are deleted in the same batch) drops a ledger
// row the new bytes didn't refresh, so an old object can never serve.
export async function gifStoreStatements(
  env: Env, db: ForumDb, gifId: unknown, bytes: Uint8Array, sha256: string, replacing: boolean,
): Promise<GifStore> {
  const bucket = mediaBucket(env);
  const inR2 = Boolean(bucket) && writesToR2(env) && bytes.length > 0 &&
    await guardedPutVerified(env, bucket as MediaBucket, gifKey(gifId), bytes, sha256);
  if (inR2) {
    const chunks = r2Only(env) ? [markerStatement(db, gifId)] : gifChunkStatements(db, gifId, bytes);
    return { statements: [...chunks, ledgerUpsert(db, gifId, bytes.length, sha256)], inR2 };
  }
  const chunks = gifChunkStatements(db, gifId, bytes);
  return { statements: replacing ? [...chunks, ledgerDelete(db, gifId)] : chunks, inR2: false };
}

// For intake: the batch that would have pointed at a fresh upload failed.
// Deletes the object unless a gifs row with this id exists after all.
export async function discardNewGifObject(env: Env, gifId: unknown): Promise<void> {
  const bucket = mediaBucket(env);
  if (bucket) await dropUnnamedObject(forumDb(env), bucket, gifKey(gifId), "SELECT 1 AS ok FROM gifs WHERE id = ?", [gifId]);
}

// ---- minute cron -----------------------------------------------------------

export async function runGifMediaTick(env: Env): Promise<GifMediaTick> {
  const tick: GifMediaTick = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };
  const bucket = mediaBucket(env);
  if (!bucket) return tick;
  const db = forumDb(env);
  tick.deleted = await drainGifDeletions(db, bucket);
  const step = mediaStep(env);
  if (restoreRequested(env)) await runJob(env, db, bucket, "restore", tick);
  else if (step >= 1) await runJob(env, db, bucket, step >= 4 ? "move" : "copy", tick);
  return tick;
}

// Only 'gifs/' keys (the range form uses the primary-key index), and only
// for gifs whose row is really gone.
async function drainGifDeletions(db: ForumDb, bucket: MediaBucket): Promise<number> {
  const queued = await db.prepare(
    "SELECT q.key, EXISTS (SELECT 1 FROM gifs g WHERE g.id = substr(q.key, " + (KEY_PREFIX.length + 1) + ")) AS still_there " +
    "FROM r2_deletions q WHERE q.key >= 'gifs/' AND q.key < 'gifs0' ORDER BY q.queued_at, q.key LIMIT " + DELETE_BATCH,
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

// Copy and move scan every gif with its D1 byte length and ledger row;
// restore scans only rows that have the marker left and a ledger row.
const COPY_SCAN_SQL =
  "SELECT g.id, o.size AS r2_size, o.sha256 AS r2_sha, " +
  "(SELECT COALESCE(SUM(length(c.data)), 0) FROM gif_chunks c WHERE c.gif_id = g.id) AS len " +
  "FROM gifs g LEFT JOIN r2_gif_objects o ON o.gif_id = g.id WHERE g.id > ? ORDER BY g.id LIMIT " + JOB_SCAN_ROWS;
const RESTORE_SCAN_SQL =
  "SELECT g.id, o.size AS r2_size, o.sha256 AS r2_sha, 0 AS len " +
  "FROM gifs g JOIN r2_gif_objects o ON o.gif_id = g.id WHERE g.id > ? " +
  "AND EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = g.id) " +
  "AND NOT EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = g.id AND length(c.data) > 0) " +
  "ORDER BY g.id LIMIT " + JOB_SCAN_ROWS;

type Candidate = { id: string; len: number; r2Size: number | null; r2Sha: string | null };

function toCandidate(row: Row): Candidate {
  return {
    id: String(row.id), len: Number(row.len) || 0,
    r2Size: row.r2_size == null ? null : Number(row.r2_size), r2Sha: row.r2_sha == null ? null : String(row.r2_sha),
  };
}

function wanted(mode: JobMode, item: Candidate): boolean {
  if (mode === "restore") return true;
  if (item.len === 0) return false;
  return mode === "move" || item.r2Size === null;
}

async function runJob(env: Env, db: ForumDb, bucket: MediaBucket, mode: JobMode, tick: GifMediaTick): Promise<void> {
  const state = await db.prepare("SELECT cursor, mode, finished_at FROM r2_gif_copy_state WHERE id = 1").bind().first();
  if (!state) return;
  const sameMode = String(state.mode ?? "") === mode;
  if (sameMode && state.finished_at != null && nowSeconds() - Number(state.finished_at) < JOB_REST_SECONDS) return;
  const start = sameMode ? String(state.cursor ?? "") : "";
  const scanned = await db.prepare(mode === "restore" ? RESTORE_SCAN_SQL : COPY_SCAN_SQL).bind(start).all();
  const rows = (scanned.results || []).map(toCandidate);
  let cursor = start;
  let handled = 0;
  let bytes = 0;
  let stoppedEarly = false;
  for (const item of rows) {
    const size = mode === "restore" ? item.r2Size ?? 0 : item.len;
    if (wanted(mode, item) && handled > 0 && (handled >= JOB_MAX_GIFS || bytes + size > JOB_MAX_BYTES)) {
      stoppedEarly = true;
      break;
    }
    cursor = item.id;
    if (!wanted(mode, item)) continue;
    handled += 1;
    bytes += size;
    if (mode === "restore") await restoreOne(env, db, bucket, item, tick);
    else await copyOne(env, db, bucket, mode, item, tick);
  }
  const finishedPass = !stoppedEarly && rows.length < JOB_SCAN_ROWS;
  await db.batch([
    db.prepare("UPDATE r2_gif_copy_state SET cursor = ?, mode = ?, finished_at = ? WHERE id = 1")
      .bind(finishedPass ? "" : cursor, mode, finishedPass ? nowSeconds() : null),
  ]);
}

async function gifStillThere(db: ForumDb, gifId: string): Promise<boolean> {
  return Boolean(await db.prepare("SELECT 1 AS ok FROM gifs WHERE id = ?").bind(gifId).first());
}

// Copy (steps 1-3) or move (step 4) one image. The SHA-256 is computed from
// the D1 bytes themselves (gifs.hash is the hash of the sanitized bytes
// intake stores, but legacy recovered rows are not guaranteed to match), so
// the ledger always describes exactly what D1 held.
async function copyOne(env: Env, db: ForumDb, bucket: MediaBucket, mode: "copy" | "move", item: Candidate, tick: GifMediaTick): Promise<void> {
  try {
    const bytes = await d1GifBytes(db, item.id);
    if (!bytes) { tick.skipped += 1; return; }
    const sha256 = await sha256Hex(bytes);
    const key = gifKey(item.id);
    const alreadyThere = item.r2Size === bytes.length && item.r2Sha === sha256 &&
      await guardedHeadMatches(env, bucket, key, bytes.length, sha256);
    if (!alreadyThere && !(await guardedPutVerified(env, bucket, key, bytes, sha256))) {
      // A ledger row for an object that no longer checks out must go
      // (guardedPutVerified already deleted the object); D1 keeps the bytes.
      if (item.r2Size !== null) await db.batch([ledgerDelete(db, item.id)]);
      tick.failed += 1;
      return;
    }
    const statements = [ledgerUpsert(db, item.id, bytes.length, sha256)];
    if (mode === "move") {
      statements.push(
        db.prepare("DELETE FROM gif_chunks WHERE gif_id = ?").bind(item.id),
        markerStatement(db, item.id),
      );
    }
    try {
      await db.batch(statements);
    } catch (error) {
      // The gif went away meanwhile (the ledger's foreign key fails): nothing
      // in D1 points at the upload any more.
      if (!alreadyThere && !(await gifStillThere(db, item.id))) await bucket.delete(key);
      throw error;
    }
    if (mode === "move") tick.moved += 1;
    else tick.copied += 1;
  } catch (error) {
    tick.failed += 1;
    console.error("r2 gif copy failed; D1 bytes kept:", error instanceof Error ? error.message : "unknown");
  }
}

// The way back from step 4: R2 bytes (SHA-256 checked against the ledger)
// written back into D1, chunked like intake. Ledger and object stay. The
// chunk delete only fires while the set is still marker-only; anything
// written since makes the inserts collide and the whole batch roll back.
async function restoreOne(env: Env, db: ForumDb, bucket: MediaBucket, item: Candidate, tick: GifMediaTick): Promise<void> {
  try {
    const bytes = item.r2Size === null ? null : await r2Copy(env, bucket, item.id, item.r2Size);
    if (!bytes || (await sha256Hex(bytes)) !== item.r2Sha) { tick.failed += 1; return; }
    await db.batch([
      db.prepare(
        "DELETE FROM gif_chunks WHERE gif_id = ? AND NOT EXISTS " +
        "(SELECT 1 FROM gif_chunks c WHERE c.gif_id = ? AND length(c.data) > 0)",
      ).bind(item.id, item.id),
      ...gifChunkStatements(db, item.id, bytes),
    ]);
    tick.restored += 1;
  } catch (error) {
    tick.failed += 1;
    console.error("r2 gif restore failed:", error instanceof Error ? error.message : "unknown");
  }
}
