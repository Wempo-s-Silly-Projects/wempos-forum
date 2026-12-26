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

// Avatar bytes in R2 (docs/r2-migration.md, migration 0145), on the shared
// MEDIA_STEP switch in api/core/media-store.ts:
// - key avatars/<user id>/v/<version>. A pending upload's version becomes
//   avatar_version on approve, so one object serves before and after
//   approval (no copy). Keys without the /v/ segment (old objects named
//   avatars/<user id>) are never read, written or deleted here.
// - ledger r2_avatar_objects(user_id, version, size, sha256): written only
//   after R2's head() confirmed size and SHA-256. A users UPDATE that stops
//   naming a version drops its ledger row (trigger), which queues the key in
//   r2_deletions; the tick deletes it once no users row names it any more.
// - marker: avatar_data / pending_avatar_data = X'' when the bytes live only
//   in R2 (step 4). Still NOT NULL, so "has an avatar" and the mirror-set
//   CHECKs hold.
// fetchAvatarBytes() is the ONE place avatar bytes are fetched.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { nowSeconds } from "./core/crypto.ts";
import { wroteRow } from "./core/write-result.ts";
import {
  copiesOldImages, dropUnnamedObject, guardedGet, guardedHeadMatches, guardedPutVerified, joinedHexRows, mediaBucket, noteR2,
  r2Only, readsFromR2, restoreRequested, sha256Hex, writesToR2, type MediaBucket,
} from "./core/media-store.ts";

export type AvatarSet = "approved" | "pending";
export type AvatarLedger = { readonly size: number; readonly sha256: string };
export type AvatarMediaTick = { copied: number; moved: number; restored: number; skipped: number; failed: number; deleted: number };
type Row = Readonly<Record<string, unknown>>;
type CopyMode = "copy" | "move" | "restore";

const KEY_PREFIX = "avatars/";
const VERSIONED_KEY = /^avatars\/[1-9][0-9]*\/v\/.+$/;
const COLUMNS: Readonly<Record<AvatarSet, { readonly data: string; readonly version: string }>> = {
  approved: { data: "avatar_data", version: "avatar_version" },
  pending: { data: "pending_avatar_data", version: "pending_avatar_version" },
};
// Copy job budget per tick: avatars are at most 1 MiB, so a few sets and
// ~4 MiB; users scanned per tick (keyset cursor, never the whole table).
const COPY_MAX_SETS = 4;
const COPY_MAX_BYTES = 4 * 1024 * 1024;
const COPY_SCAN_USERS = 16;
const COPY_REST_SECONDS = 24 * 60 * 60;
const DELETE_BATCH = 100;

export function avatarKey(userId: unknown, version: unknown): string {
  return KEY_PREFIX + String(userId) + "/v/" + String(version);
}

async function ledgerRow(db: ForumDb, userId: number, version: string): Promise<AvatarLedger | null> {
  const row = await db.prepare(
    "SELECT size, sha256 FROM r2_avatar_objects WHERE user_id = ? AND version = ? LIMIT 1",
  ).bind(userId, version).first();
  return row ? { size: Number(row.size), sha256: String(row.sha256) } : null;
}

// D1 bytes of one set, bound to its version; null for no row, a NULL column
// or the zero-length marker. The inner select names the column, so a blob
// read stays easy to spot in SQL logs; hex() keeps D1 from building a
// number array.
function readD1Avatar(db: ForumDb, userId: number, set: AvatarSet, version: string): Promise<Uint8Array | null> {
  const { data, version: versionColumn } = COLUMNS[set];
  return joinedHexRows(
    db,
    `SELECT hex(${data}) AS h FROM (SELECT ${data} FROM users WHERE id = ? AND ${versionColumn} = ? LIMIT 1)`,
    [userId, version],
  );
}

// The ONE byte fetch for avatars. The caller has already decided the viewer
// may see this set; a missing or refused fetch is null (the caller's 404).
// Step 3+: R2 first, but only for a version with a ledger row (never blind:
// an old bucket may hold stale objects); a miss reads D1 and counts a
// fallback. Below step 3: D1, and R2 only when D1 holds just the marker and
// the ledger vouches for the object (the way back from step 4).
export async function fetchAvatarBytes(env: Env, userId: number, set: AvatarSet, version: unknown): Promise<Uint8Array | null> {
  if (typeof version !== "string" || version === "") return null;
  const db = forumDb(env);
  const bucket = mediaBucket(env);
  const ledger = bucket ? await ledgerRow(db, userId, version) : null;
  if (bucket && ledger && readsFromR2(env)) {
    const fromR2 = await guardedGet(env, bucket, avatarKey(userId, version));
    if (fromR2 && fromR2.length === ledger.size) return fromR2;
    await noteR2(env, "fallback");
    return readD1Avatar(db, userId, set, version);
  }
  const fromD1 = await readD1Avatar(db, userId, set, version);
  if (fromD1 || !bucket || !ledger) return fromD1;
  const rescued = await guardedGet(env, bucket, avatarKey(userId, version));
  return rescued && rescued.length === ledger.size ? rescued : null;
}

// ---- uploads ---------------------------------------------------------------

export type AvatarUploadPlan = {
  // The bytes D1 keeps; null means write the zero-length marker X''.
  readonly d1Bytes: Uint8Array | null;
  readonly ledger: AvatarLedger | null;
};

// Step 2+: puts the upload in R2 (verified) before the D1 write. Step 4 keeps
// only the marker in D1. R2 failing or the guard saying no: D1 alone, as at
// step 0.
export async function placeAvatarUpload(env: Env, userId: number, version: string, bytes: Uint8Array): Promise<AvatarUploadPlan> {
  const bucket = mediaBucket(env);
  if (!bucket || !writesToR2(env)) return { d1Bytes: bytes, ledger: null };
  const sha256 = await sha256Hex(bytes);
  if (!(await guardedPutVerified(env, bucket, avatarKey(userId, version), bytes, sha256))) {
    return { d1Bytes: bytes, ledger: null };
  }
  return { d1Bytes: r2Only(env) ? null : bytes, ledger: { size: bytes.length, sha256 } };
}

// The ledger row, written only while the users row still names the version
// (in the same batch, right after the users UPDATE). ON CONFLICT DO UPDATE,
// never INSERT OR REPLACE: a REPLACE deletes first, and the delete trigger
// would queue the object for removal.
export function avatarLedgerStatement(db: ForumDb, userId: number, version: string, ledger: AvatarLedger): ForumStatement {
  return db.prepare(
    "INSERT INTO r2_avatar_objects (user_id, version, size, sha256, stored_at) " +
    "SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM users WHERE id = ? AND (avatar_version = ? OR pending_avatar_version = ?)) " +
    "ON CONFLICT(user_id, version) DO UPDATE SET size = excluded.size, sha256 = excluded.sha256, stored_at = excluded.stored_at",
  ).bind(userId, version, ledger.size, ledger.sha256, nowSeconds(), userId, version, version);
}

// After an avatar write that threw or changed no row: deletes the object
// unless the users row names this version after all.
export async function dropUnrecordedAvatarObject(env: Env, userId: number, version: string): Promise<void> {
  const bucket = mediaBucket(env);
  if (!bucket) return;
  await dropUnnamedObject(
    forumDb(env), bucket, avatarKey(userId, version),
    "SELECT 1 AS ok FROM users WHERE id = ? AND (avatar_version = ? OR pending_avatar_version = ?)", [userId, version, version],
  );
}

// ---- minute tick -----------------------------------------------------------

export async function runAvatarMediaTick(env: Env): Promise<AvatarMediaTick> {
  const tick: AvatarMediaTick = { copied: 0, moved: 0, restored: 0, skipped: 0, failed: 0, deleted: 0 };
  const bucket = mediaBucket(env);
  if (!bucket) return tick;
  const db = forumDb(env);
  tick.deleted = await drainAvatarDeletions(db, bucket);
  const mode: CopyMode | null = restoreRequested(env) ? "restore" : r2Only(env) ? "move" : copiesOldImages(env) ? "copy" : null;
  if (mode) await copyPass(env, db, bucket, mode, tick);
  return tick;
}

// Deletes queued avatars/<id>/v/<version> objects that no users row names.
// Other keys in r2_deletions (attachments, GIFs, old avatars/<id>) are left
// alone for their own drains.
async function drainAvatarDeletions(db: ForumDb, bucket: MediaBucket): Promise<number> {
  const queued = await db.prepare(
    "SELECT q.key, EXISTS (SELECT 1 FROM users u " +
    "WHERE u.id = CAST(substr(q.key, 9, instr(substr(q.key, 9), '/') - 1) AS INTEGER) " +
    "AND (q.key = 'avatars/' || u.id || '/v/' || u.avatar_version OR q.key = 'avatars/' || u.id || '/v/' || u.pending_avatar_version)" +
    ") AS still_used FROM r2_deletions q WHERE q.key LIKE 'avatars/%/v/%' ORDER BY q.queued_at, q.key LIMIT " + DELETE_BATCH,
  ).bind().all();
  const rows = queued.results || [];
  if (rows.length === 0) return 0;
  const gone = rows
    .filter((row) => !Number(row.still_used) && VERSIONED_KEY.test(String(row.key)))
    .map((row) => String(row.key));
  if (gone.length > 0) await bucket.delete(gone);
  const keys = rows.map((row) => String(row.key));
  await db.batch([
    db.prepare("DELETE FROM r2_deletions WHERE key IN (" + keys.map(() => "?").join(", ") + ")").bind(...keys),
  ]);
  return gone.length;
}

type AvatarSetRow = { userId: number; set: AvatarSet; version: string; length: number; ledger: AvatarLedger | null };

function setsOf(row: Row): AvatarSetRow[] {
  const userId = Number(row.id);
  const sets: AvatarSetRow[] = [];
  for (const [set, prefix] of [["approved", "a"], ["pending", "p"]] as const) {
    const length = row[prefix + "_len"];
    const version = row[prefix + "_version"];
    if (length == null || typeof version !== "string") continue;
    const size = row[prefix + "_size"];
    sets.push({
      userId, set, version, length: Number(length),
      ledger: size == null ? null : { size: Number(size), sha256: String(row[prefix + "_sha"]) },
    });
  }
  return sets;
}

async function copyPass(env: Env, db: ForumDb, bucket: MediaBucket, mode: CopyMode, tick: AvatarMediaTick): Promise<void> {
  const state = await db.prepare("SELECT cursor, finished_at, mode FROM r2_avatar_copy_state WHERE id = 1").bind().first();
  if (!state) return;
  const sameMode = state.mode === mode;
  if (sameMode && state.finished_at != null && nowSeconds() - Number(state.finished_at) < COPY_REST_SECONDS) return;
  const start = sameMode ? Number(state.cursor) || 0 : 0;
  const scanned = await db.prepare(
    "SELECT u.id, u.avatar_version AS a_version, length(u.avatar_data) AS a_len, " +
    "u.pending_avatar_version AS p_version, length(u.pending_avatar_data) AS p_len, " +
    "a.size AS a_size, a.sha256 AS a_sha, p.size AS p_size, p.sha256 AS p_sha FROM users u " +
    "LEFT JOIN r2_avatar_objects a ON a.user_id = u.id AND a.version = u.avatar_version " +
    "LEFT JOIN r2_avatar_objects p ON p.user_id = u.id AND p.version = u.pending_avatar_version " +
    "WHERE u.id > ? AND (u.avatar_data IS NOT NULL OR u.pending_avatar_data IS NOT NULL) ORDER BY u.id LIMIT " + COPY_SCAN_USERS,
  ).bind(start).all();
  const rows = scanned.results || [];
  let cursor = start;
  let handled = 0;
  let bytes = 0;
  let stoppedEarly = false;
  for (const row of rows) {
    const work = setsOf(row).filter((item) => needsWork(mode, item));
    const cost = work.reduce((sum, item) => sum + Math.max(item.length, item.ledger?.size ?? 0), 0);
    if (handled > 0 && (handled + work.length > COPY_MAX_SETS || bytes + cost > COPY_MAX_BYTES)) { stoppedEarly = true; break; }
    for (const item of work) await handleSet(env, db, bucket, mode, item, tick);
    handled += work.length;
    bytes += cost;
    cursor = Number(row.id);
  }
  const finishedPass = !stoppedEarly && rows.length < COPY_SCAN_USERS;
  await db.batch([
    db.prepare("UPDATE r2_avatar_copy_state SET cursor = ?, finished_at = ?, mode = ? WHERE id = 1")
      .bind(finishedPass ? 0 : cursor, finishedPass ? nowSeconds() : null, mode),
  ]);
}

function needsWork(mode: CopyMode, item: AvatarSetRow): boolean {
  if (mode === "restore") return item.length === 0;
  if (item.length === 0) return false;
  return mode === "move" || item.ledger === null;
}

async function handleSet(env: Env, db: ForumDb, bucket: MediaBucket, mode: CopyMode, item: AvatarSetRow, tick: AvatarMediaTick): Promise<void> {
  try {
    if (mode === "restore") await restoreSet(env, db, bucket, item, tick);
    else await copySet(env, db, bucket, mode, item, tick);
  } catch (error) {
    tick.failed += 1;
    console.error("r2 avatar copy job failed; D1 bytes kept:", error instanceof Error ? error.message : "unknown");
  }
}

// Copy (steps 1-3) or move (step 4) one set. Move swaps the D1 bytes for the
// marker only when a fresh head() matches the ledger, and only if the row
// still names the same version with bytes of the ledger's size.
async function copySet(env: Env, db: ForumDb, bucket: MediaBucket, mode: "copy" | "move", item: AvatarSetRow, tick: AvatarMediaTick): Promise<void> {
  const key = avatarKey(item.userId, item.version);
  let ledger = item.ledger;
  const verified = ledger !== null && await guardedHeadMatches(env, bucket, key, ledger.size, ledger.sha256);
  if (!verified) {
    const bytes = await readD1Avatar(db, item.userId, item.set, item.version);
    if (!bytes) { tick.skipped += 1; return; }
    const sha256 = await sha256Hex(bytes);
    if (!(await guardedPutVerified(env, bucket, key, bytes, sha256))) { tick.failed += 1; return; }
    ledger = { size: bytes.length, sha256 };
  }
  if (!ledger) { tick.skipped += 1; return; }
  const statements = [avatarLedgerStatement(db, item.userId, item.version, ledger)];
  const { data, version } = COLUMNS[item.set];
  if (mode === "move") {
    statements.push(db.prepare(
      `UPDATE users SET ${data} = X'' WHERE id = ? AND ${version} = ? AND length(${data}) = ? ` +
      "AND EXISTS (SELECT 1 FROM r2_avatar_objects WHERE user_id = ? AND version = ? AND size = ? AND sha256 = ?)",
    ).bind(item.userId, item.version, ledger.size, item.userId, item.version, ledger.size, ledger.sha256));
  }
  const results = await db.batch(statements);
  if (!wroteRow(results[0])) {
    // The version went away meanwhile: nothing names the object.
    if (!verified) await bucket.delete(key);
    tick.skipped += 1;
    return;
  }
  if (mode === "move" && wroteRow(results[1])) tick.moved += 1;
  else if (mode === "move") tick.skipped += 1;
  else tick.copied += 1;
}

// The way back from step 4: R2 bytes whose SHA-256 matches the ledger go
// back into D1 in place of the marker. Ledger row and object stay.
async function restoreSet(env: Env, db: ForumDb, bucket: MediaBucket, item: AvatarSetRow, tick: AvatarMediaTick): Promise<void> {
  if (!item.ledger) { tick.skipped += 1; return; }
  const bytes = await guardedGet(env, bucket, avatarKey(item.userId, item.version));
  if (!bytes || bytes.length !== item.ledger.size || (await sha256Hex(bytes)) !== item.ledger.sha256) {
    tick.failed += 1;
    return;
  }
  const { data, version } = COLUMNS[item.set];
  const result = await db.prepare(
    `UPDATE users SET ${data} = ? WHERE id = ? AND ${version} = ? AND length(${data}) = 0`,
  ).bind(bytes, item.userId, item.version).run();
  if (wroteRow(result)) tick.restored += 1;
  else tick.skipped += 1;
}
