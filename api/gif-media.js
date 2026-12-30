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
// Follows the one MEDIA_STEP switch in core/media-store.js:
// - gifBytes() is the ONE place a gallery image's bytes are fetched (the
//   serve route, upload dedup and attachments.js library-GIF references);
// - gifStoreStatements() is how intake writes bytes (D1, D1 + R2, or R2 with
//   a zero-length marker chunk, by step);
// - runGifMediaTick() is the minute cron: drains queued 'gifs/' deletions,
//   then copies (steps 1-3), moves (step 4) or restores (MEDIA_RESTORE).
// Moderation keeps deciding everything from the gifs row; nothing here looks
// at status or visibility.
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { imageChunks } from "./core/images.js";
import {
  drainDeletions, guardedGet, guardedHeadMatches, guardedPutVerified, hexPieces, joinedHexRows, mediaBucket, mediaStep, r2Allows,
  r2Only, recordDone, recordPlan, restoreRequested, resumePass, storedBytes, writesToR2,
} from "./core/media-store.js";

const KEY_PREFIX = "gifs/";
// Copy/move/restore budget per tick: a few images, ~1 MiB (always at least
// one; free Workers get 10 ms of CPU). One SHA-256 per image (native digest) plus a hex decode.
const JOB_MAX_GIFS = 2;
const JOB_MAX_BYTES = 1024 * 1024;
const JOB_SCAN_ROWS = 12;
const DRAIN = {
  from: KEY_PREFIX, until: "gifs0",
  imageExists: "EXISTS (SELECT 1 FROM gifs g WHERE g.id = substr(q.key, 6))",
  ledgerExists: "EXISTS (SELECT 1 FROM r2_gif_objects o WHERE o.gif_id = substr(q.key, 6))",
};
const D1_BYTES_SQL = hexPieces("SELECT seq, data FROM gif_chunks WHERE gif_id = ?");

export function gifKey(gifId) {
  return KEY_PREFIX + String(gifId);
}

// D1 chunks only (hex read, never raw BLOBs). Null for no rows or only the
// zero-length marker.
function d1GifBytes(database, gifId) {
  return joinedHexRows(database, D1_BYTES_SQL, [gifId]);
}

// The ONE byte fetch for a gallery image (step 3+: R2 first,
// core/media-store.js). The caller has decided who may see it.
export function gifBytes(env, gifId) {
  const database = db(env);
  return storedBytes(env, gifKey(gifId), {
    fromD1: () => d1GifBytes(database, gifId),
    ledger: () => database.prepare("SELECT size FROM r2_gif_objects WHERE gif_id = ?").bind(gifId).first(),
  });
}

// Nothing to add to when the picture itself wasn't stored.
const gifChunkStatements = (database, gifId, bytes) => imageChunks(bytes).map((chunk, seq) =>
  database.prepare("INSERT INTO gif_chunks (gif_id, seq, data) SELECT id, ?, ? FROM gifs WHERE id = ?").bind(seq, chunk, gifId));

function markerStatement(database, gifId) {
  return database.prepare("INSERT INTO gif_chunks (gif_id, seq, data) SELECT id, 0, X'' FROM gifs WHERE id = ?").bind(gifId);
}

function ledgerUpsert(database, gifId, size, sha256) {
  // ON CONFLICT DO UPDATE, never INSERT OR REPLACE: a REPLACE deletes the old
  // row first, and the delete trigger would queue the object for removal.
  return database.prepare(
    "INSERT INTO r2_gif_objects (gif_id, size, sha256, stored_at) SELECT id, ?, ?, ? FROM gifs WHERE id = ? " +
    "ON CONFLICT(gif_id) DO UPDATE SET size = excluded.size, sha256 = excluded.sha256, stored_at = excluded.stored_at",
  ).bind(size, sha256, nowSeconds(), gifId);
}

function ledgerDelete(database, gifId) {
  return database.prepare("DELETE FROM r2_gif_objects WHERE gif_id = ?").bind(gifId);
}

/**
 * The statements that store `bytes` (whose SHA-256 is `sha256`) for a gif, for
 * the batch that makes its row, after it. D1 at steps 0-1 and whenever R2
 * says no; both at 2-3; R2 and an empty chunk at 4. `replacing` is for new
 * bytes on an old row, whose chunks go in the same batch: it also drops an R2
 * row that would vouch for the old bytes.
 */
export async function gifStoreStatements(env, gifId, bytes, sha256, replacing = false) {
  const database = db(env);
  const bucket = mediaBucket(env);
  const inR2 = Boolean(bucket) && writesToR2(env) && await guardedPutVerified(env, bucket, gifKey(gifId), bytes, sha256);
  if (!inR2) return [...gifChunkStatements(database, gifId, bytes), ...(replacing && bucket ? [ledgerDelete(database, gifId)] : [])];
  const chunks = r2Only(env) ? [markerStatement(database, gifId)] : gifChunkStatements(database, gifId, bytes);
  return [...chunks, ledgerUpsert(database, gifId, bytes.length, sha256)];
}

// ---- minute cron -----------------------------------------------------------

export async function runGifMediaTick(env, withJob = true) {
  const tick = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };
  const bucket = mediaBucket(env);
  if (!bucket) return tick;
  const database = db(env);
  tick.deleted = await drainDeletions(database, bucket, DRAIN);
  if (!withJob) return tick;
  const step = mediaStep(env);
  if (restoreRequested(env)) await runJob(env, database, bucket, "restore", tick);
  else if (step >= 1) await runJob(env, database, bucket, step >= 4 ? "move" : "copy", tick);
  return tick;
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

function toCandidate(row) {
  return {
    id: String(row.id), len: Number(row.len) || 0,
    r2Size: row.r2_size == null ? null : Number(row.r2_size), r2Sha: row.r2_sha == null ? null : String(row.r2_sha),
  };
}

function wanted(mode, item) {
  if (mode === "restore") return true;
  if (item.len === 0) return false;
  return mode === "move" || item.r2Size === null;
}

async function runJob(env, database, bucket, mode, tick) {
  const from = await resumePass(database, "r2_gif_copy_state", mode);
  if (from === null || !(await r2Allows(env, mode === "restore" ? "B" : "A"))) return;
  const scanned = await database.prepare(mode === "restore" ? RESTORE_SCAN_SQL : COPY_SCAN_SQL).bind(from).all();
  const rows = (scanned.results || []).map(toCandidate);
  const plan = [];
  let cursor = from;
  let bytes = 0;
  let stoppedEarly = false;
  for (const item of rows) {
    const size = mode === "restore" ? item.r2Size ?? 0 : item.len;
    if (wanted(mode, item) && plan.length > 0 && (plan.length >= JOB_MAX_GIFS || bytes + size > JOB_MAX_BYTES)) {
      stoppedEarly = true;
      break;
    }
    cursor = item.id;
    if (!wanted(mode, item)) continue;
    plan.push(item);
    bytes += size;
  }
  const finished = !stoppedEarly && rows.length < JOB_SCAN_ROWS;
  await recordPlan(database, "r2_gif_copy_state", mode, { from, cursor, finished, planned: plan.length });
  for (const item of plan) {
    if (mode === "restore") await restoreOne(env, database, bucket, item, tick);
    else await copyOne(env, database, bucket, mode, item, tick);
  }
  await recordDone(database, "r2_gif_copy_state", tick.copied + tick.moved + tick.restored);
}

// Copy (steps 1-3) or move (step 4) one image. The SHA-256 is computed from
// the D1 bytes themselves (gifs.hash is the hash of the sanitized bytes
// intake stores, but legacy recovered rows are not guaranteed to match), so
// the ledger always describes exactly what D1 held.
async function copyOne(env, database, bucket, mode, item, tick) {
  try {
    const bytes = await d1GifBytes(database, item.id);
    if (!bytes) { tick.skipped += 1; return; }
    const sha256 = await sha256Hex(bytes);
    const key = gifKey(item.id);
    const alreadyThere = item.r2Size === bytes.length && item.r2Sha === sha256 &&
      await guardedHeadMatches(env, bucket, key, bytes.length, sha256);
    if (!alreadyThere && !(await guardedPutVerified(env, bucket, key, bytes, sha256))) {
      // A ledger row for an object that no longer checks out must go, but
      // only while D1 still has the bytes: another run may have moved them.
      if (item.r2Size !== null) {
        await database.prepare(
          "DELETE FROM r2_gif_objects WHERE gif_id = ? AND EXISTS " +
          "(SELECT 1 FROM gif_chunks c WHERE c.gif_id = ? AND length(c.data) > 0)",
        ).bind(item.id, item.id).run();
      }
      tick.failed += 1;
      return;
    }
    const statements = [ledgerUpsert(database, item.id, bytes.length, sha256)];
    if (mode === "move") {
      statements.push(
        database.prepare("DELETE FROM gif_chunks WHERE gif_id = ?").bind(item.id),
        markerStatement(database, item.id),
      );
    }
    const [vouched] = await database.batch(statements);
    // The gif went away meanwhile; the drain deletes the object.
    if (!wroteRow(vouched)) tick.skipped += 1;
    else if (mode === "move") tick.moved += 1;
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
async function restoreOne(env, database, bucket, item, tick) {
  try {
    const bytes = await guardedGet(env, bucket, gifKey(item.id));
    if (!bytes || bytes.length !== item.r2Size || (await sha256Hex(bytes)) !== item.r2Sha) { tick.failed += 1; return; }
    await database.batch([
      database.prepare(
        "DELETE FROM gif_chunks WHERE gif_id = ? AND NOT EXISTS " +
        "(SELECT 1 FROM gif_chunks c WHERE c.gif_id = ? AND length(c.data) > 0)",
      ).bind(item.id, item.id),
      ...gifChunkStatements(database, item.id, bytes),
    ]);
    tick.restored += 1;
  } catch (error) {
    tick.failed += 1;
    console.error("r2 gif restore failed:", error instanceof Error ? error.message : "unknown");
  }
}
