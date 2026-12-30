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
// the one MEDIA_STEP switch in api/core/media-store.js:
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
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { imageChunks } from "./core/images.js";
import {
  copiesOldImages, drainDeletions, guardedGet, guardedHeadMatches, guardedPutVerified, hexPieces, joinedHexRows, mediaBucket,
  r2Allows, r2Only, recordDone, recordPlan, restoreRequested, resumePass, storedBytes, writesToR2,
} from "./core/media-store.js";

const KEY_PREFIX = "attachments/";
// 'attachments/' up to 'attachments0' ('0' follows '/') uses the primary key.
const DRAIN = {
  from: KEY_PREFIX, until: "attachments0",
  imageExists: "EXISTS (SELECT 1 FROM attachments a WHERE a.id = substr(q.key, 13))",
  ledgerExists: "EXISTS (SELECT 1 FROM r2_attachment_objects o WHERE o.attachment_id = substr(q.key, 13))",
};
// Job budget per tick. Free Workers get 10 ms of CPU, and reading bytes
// (decoding D1's hex, or hashing an R2 object on restore) is the costly
// part, so a tick reads about 1 MiB (always at least one attachment). A move
// whose R2 copy is already in the ledger reads no bytes (one head, one batch).
const JOB_MAX_BYTES = 1024 * 1024;
const JOB_MAX_ATTACHMENTS = 2;
// Chunk rows scanned per tick (an attachment has at most 6 chunks).
const COPY_SCAN_ROWS = 24;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const CHUNK_HEX_SQL = hexPieces("SELECT seq, data FROM attachment_chunks WHERE attachment_id = ? AND kind = ?");

export function attachmentKey(attachmentId) {
  return KEY_PREFIX + String(attachmentId);
}

export function ledgerUpsert(database, attachmentId, size, sha256) {
  // ON CONFLICT DO UPDATE, never INSERT OR REPLACE: a REPLACE deletes the old
  // row first, and the delete trigger would queue the object for removal.
  return database.prepare(
    "INSERT INTO r2_attachment_objects (attachment_id, size, sha256, stored_at) SELECT id, ?, ?, ? FROM attachments WHERE id = ? " +
    "ON CONFLICT(attachment_id) DO UPDATE SET size = excluded.size, sha256 = excluded.sha256, stored_at = excluded.stored_at",
  ).bind(size, sha256, nowSeconds(), attachmentId);
}

// Intake at step 2+: one new file to R2, verified by size and SHA-256. False
// (nothing left in R2) below step 2, over the usage caps, or on any failure;
// the caller then keeps the bytes in D1.
export async function storeUploadInR2(env, attachmentId, bytes, sha256) {
  const bucket = mediaBucket(env);
  if (!bucket || !writesToR2(env)) return false;
  return guardedPutVerified(env, bucket, attachmentKey(attachmentId), bytes, sha256);
}

// The ONE byte fetch for attachments (step 3+: R2 first, core/media-store.js).
// `kind` is 'pending' or 'approved'. The caller has decided who may see it.
export function attachmentBytes(env, attachmentId, kind) {
  const database = db(env);
  return storedBytes(env, attachmentKey(attachmentId), {
    fromD1: () => joinedHexRows(database, CHUNK_HEX_SQL, [attachmentId, kind]),
    ledger: () => database.prepare(
      "SELECT o.size FROM r2_attachment_objects o WHERE o.attachment_id = ? AND EXISTS " +
      "(SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = o.attachment_id AND c.kind = ?)",
    ).bind(attachmentId, kind).first(),
  });
}

// Every-minute cron entry point (api/scheduled.js).
export async function runAttachmentMediaTick(env, withJob = true) {
  const tick = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };
  const bucket = mediaBucket(env);
  if (!bucket) return tick;
  const database = db(env);
  tick.deleted = await drainDeletions(database, bucket, DRAIN);
  const mode = jobMode(env);
  if (withJob && mode) await jobStep(env, database, bucket, mode, tick);
  return tick;
}

function jobMode(env) {
  if (restoreRequested(env)) return "restore";
  if (r2Only(env)) return "move";
  return copiesOldImages(env) ? "copy" : null;
}

// Groups scanned chunk rows by attachment, dropping the last group when the
// scan may have cut it short.
function groupCandidates(rows, full) {
  const groups = [];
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
function actionFor(mode, group) {
  if (group.kinds.size !== 1) return null;
  if (mode === "restore") return group.bytes === 0 && group.r2Size !== null ? "restore" : null;
  if (group.bytes === 0) return null;
  if (mode === "copy") return group.r2Size === null ? "copy" : null;
  return group.r2Size === group.bytes ? "move" : "copy-move";
}

// Bytes the action reads, for the per-tick budget.
function actionCost(action, group) {
  if (action === "move") return 0;
  return action === "restore" ? group.r2Size ?? 0 : group.bytes;
}

async function jobStep(env, database, bucket, mode, tick) {
  const from = await resumePass(database, "r2_copy_state", mode);
  if (from === null) return;
  // Over the usage caps: wait (the cursor stays put) instead of skipping rows.
  if (!(await r2Allows(env, mode === "restore" ? "B" : "A"))) return;
  const scanned = await database.prepare(
    "SELECT c.attachment_id, c.kind, length(c.data) AS len, o.size AS r2_size, o.sha256 AS r2_sha " +
    "FROM attachment_chunks c LEFT JOIN r2_attachment_objects o ON o.attachment_id = c.attachment_id " +
    "WHERE c.attachment_id > ? ORDER BY c.attachment_id, c.kind, c.seq LIMIT " + COPY_SCAN_ROWS,
  ).bind(from).all();
  const rows = scanned.results || [];
  const full = rows.length === COPY_SCAN_ROWS;
  const groups = groupCandidates(rows, full);
  const plan = [];
  let cursor = from;
  let bytes = 0;
  for (const group of groups) {
    const action = actionFor(mode, group);
    const cost = action ? actionCost(action, group) : 0;
    if (action && plan.length > 0 && (plan.length >= JOB_MAX_ATTACHMENTS || bytes + cost > JOB_MAX_BYTES)) break;
    cursor = group.id;
    if (!action) continue;
    plan.push({ action, group });
    bytes += cost;
  }
  const finished = !full && cursor === (groups[groups.length - 1]?.id ?? cursor);
  await recordPlan(database, "r2_copy_state", mode, { from, cursor, finished, planned: plan.length });
  for (const { action, group } of plan) await runAction(env, database, bucket, action, group, tick);
  await recordDone(database, "r2_copy_state", tick.copied + tick.moved + tick.restored);
}

async function runAction(env, database, bucket, action, group, tick) {
  const kind = [...group.kinds][0] ?? "";
  try {
    if (action === "restore") await restoreOne(env, database, bucket, group, kind, tick);
    else if (action === "move" && await guardedHeadMatches(env, bucket, attachmentKey(group.id), group.bytes, group.r2Sha)) {
      await database.batch(markerSwap(database, group.id, kind));
      tick.moved += 1;
    } else await copyOne(env, database, bucket, group.id, kind, action !== "copy", tick);
  } catch (error) {
    tick.failed += 1;
    console.error("r2 attachment job failed; D1 left as it was:", error instanceof Error ? error.message : "unknown");
  }
}

// Replaces the chunk set of `kind` with one zero-length marker. A no-op when
// the set changed kind meanwhile (approval relabels it); the next pass retries.
function markerSwap(database, attachmentId, kind) {
  return [
    database.prepare("DELETE FROM attachment_chunks WHERE attachment_id = ? AND kind = ? AND seq > 0").bind(attachmentId, kind),
    database.prepare("UPDATE attachment_chunks SET data = X'' WHERE attachment_id = ? AND kind = ? AND seq = 0").bind(attachmentId, kind),
  ];
}

// Copies the D1 bytes to R2 (R2 checks the SHA-256 on put, then head checks
// size and hash), records the ledger row and, for a move, swaps the D1 bytes
// for the marker in the same batch.
async function copyOne(env, database, bucket, id, kind, alsoMove, tick) {
  const meta = await database.prepare("SELECT hash FROM attachments WHERE id = ?").bind(id).first();
  const bytes = await joinedHexRows(database, CHUNK_HEX_SQL, [id, kind]);
  if (!meta || !bytes) { tick.skipped += 1; return; }
  const stored = String(meta.hash || "");
  // Legacy rows without a hash: hash here (rare, and small).
  const sha256 = SHA256_HEX.test(stored) ? stored : await sha256Hex(bytes);
  if (!(await guardedPutVerified(env, bucket, attachmentKey(id), bytes, sha256))) { tick.failed += 1; return; }
  const statements = [ledgerUpsert(database, id, bytes.length, sha256), ...(alsoMove ? markerSwap(database, id, kind) : [])];
  const [vouched] = await database.batch(statements);
  // The attachment went away meanwhile; the drain deletes the object.
  if (!wroteRow(vouched)) tick.skipped += 1;
  else if (alsoMove) tick.moved += 1;
  else tick.copied += 1;
}

// The way back from step 4: R2 bytes whose SHA-256 matches the ledger are
// written back as D1 chunks, as intake would have. Ledger and object stay.
async function restoreOne(env, database, bucket, group, kind, tick) {
  const bytes = await guardedGet(env, bucket, attachmentKey(group.id));
  if (!bytes || bytes.length !== group.r2Size || await sha256Hex(bytes) !== group.r2Sha) { tick.failed += 1; return; }
  const statements = [
    database.prepare("DELETE FROM attachment_chunks WHERE attachment_id = ? AND kind = ? AND length(data) = 0").bind(group.id, kind),
    // Skipped when the marker changed kind meanwhile (approval relabels it).
    ...imageChunks(bytes).map((chunk, seq) => database.prepare(
      "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) SELECT ?, ?, ?, ? " +
      "WHERE NOT EXISTS (SELECT 1 FROM attachment_chunks WHERE attachment_id = ? AND kind <> ?)",
    ).bind(group.id, kind, seq, chunk, group.id, kind)),
  ];
  await database.batch(statements);
  tick.restored += 1;
}
