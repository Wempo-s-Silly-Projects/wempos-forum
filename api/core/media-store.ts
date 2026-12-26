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

// Shared pieces for moving image bytes from D1 into R2 (docs/r2-migration.md).
// Every image kind (attachments, gallery GIFs, avatars) uses these:
// - mediaStep(): the ONE switch, MEDIA_STEP "0".."4", that says how far the
//   move has gone. Each step is undone by setting the number back (step 4
//   also needs MEDIA_RESTORE, see restoreRequested). Without the MEDIA
//   binding the step is always 0, whatever the variable says.
// - the usage guard: R2 bills overage instead of blocking it, so every R2
//   call asks r2Allows() first and reports itself with noteR2(). Over the
//   caps (80% of the free allowance by default) R2 calls are skipped: uploads
//   stay in D1, reads fall back to D1, the copy job waits for next month.
// - cheap D1 byte reads: D1 hands a BLOB back as an array of numbers (one
//   10 MB image cost 224 ms of CPU in prod), so byte reads select hex(data)
//   and decode the string instead.
import { forumDb } from "./forum-db.ts";
import type { ForumDb } from "./forum-db.ts";
import { nowSeconds } from "./crypto.ts";

// The R2Bucket calls the media code uses (tests hand in an in-memory fake).
export interface MediaObject { arrayBuffer(): Promise<ArrayBuffer> }
export interface MediaHead { readonly size: number; readonly checksums: { readonly sha256?: ArrayBuffer | undefined } }
export interface MediaBucket {
  get(key: string): Promise<MediaObject | null>;
  head(key: string): Promise<MediaHead | null>;
  put(key: string, value: Uint8Array, options: { sha256: string }): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
}

export type MediaStep = 0 | 1 | 2 | 3 | 4;
type MediaVars = {
  readonly MEDIA?: unknown; readonly MEDIA_STEP?: unknown; readonly MEDIA_RESTORE?: unknown;
  readonly R2_MAX_CLASS_A?: unknown; readonly R2_MAX_CLASS_B?: unknown; readonly R2_MAX_BYTES?: unknown;
};

export function mediaBucket(env: unknown): MediaBucket | null {
  const bucket = (env as MediaVars | null | undefined)?.MEDIA as MediaBucket | undefined;
  return bucket && typeof bucket.get === "function" && typeof bucket.put === "function" ? bucket : null;
}

// 0 nothing uses R2 (only queued deletions drain), 1 the copy job copies old
// images (D1 keeps every byte), 2 new uploads are written to BOTH D1 and R2,
// 3 reads come from R2 first (D1 is the fallback), 4 new uploads go to R2
// only and the copy job deletes D1 bytes it has verified in R2.
export function mediaStep(env: unknown): MediaStep {
  if (!mediaBucket(env)) return 0;
  const raw = Number(String((env as MediaVars).MEDIA_STEP ?? "0").trim());
  return raw === 1 || raw === 2 || raw === 3 || raw === 4 ? raw : 0;
}

export function copiesOldImages(env: unknown): boolean { return mediaStep(env) >= 1; }
export function writesToR2(env: unknown): boolean { return mediaStep(env) >= 2; }
export function readsFromR2(env: unknown): boolean { return mediaStep(env) >= 3; }
// Step 4 only: new uploads skip D1, and verified D1 bytes are deleted.
export function r2Only(env: unknown): boolean { return mediaStep(env) >= 4; }
// The way back from step 4: copies R2 bytes back into D1 for every image that
// has only its marker left. Only while the step is 3 or lower, so it never
// fights the step-4 move.
export function restoreRequested(env: unknown): boolean {
  return mediaStep(env) >= 1 && mediaStep(env) <= 3 && String((env as MediaVars).MEDIA_RESTORE ?? "") === "yes";
}

// ---- usage guard ---------------------------------------------------------
// R2 free allowance (https://developers.cloudflare.com/r2/pricing/, checked
// 2026-12-26): 10 GB-month storage, 1,000,000 Class A (put, list) and
// 10,000,000 Class B (get, head) operations a month. Deletes are free.
const DEFAULT_MAX_CLASS_A = 800_000;
const DEFAULT_MAX_CLASS_B = 8_000_000;
const DEFAULT_MAX_BYTES = 8_000_000_000;
const RELOAD_MS = 60_000;
const FLUSH_EVERY = 20;
export type R2Op = "A" | "B";
type Totals = { month: string; classA: number; classB: number; bytes: number; fallbacks: number };
type Pending = { classA: number; classB: number; fallbacks: number };

let cachedTotals: (Totals & { loadedAt: number }) | null = null;
let pending: Pending = { classA: 0, classB: 0, fallbacks: 0 };

export function usageMonth(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 7);
}

function cap(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function usageCaps(env: unknown): { classA: number; classB: number; bytes: number } {
  const vars = env as MediaVars;
  return {
    classA: cap(vars?.R2_MAX_CLASS_A, DEFAULT_MAX_CLASS_A),
    classB: cap(vars?.R2_MAX_CLASS_B, DEFAULT_MAX_CLASS_B),
    bytes: cap(vars?.R2_MAX_BYTES, DEFAULT_MAX_BYTES),
  };
}

async function loadTotals(db: ForumDb): Promise<Totals> {
  const month = usageMonth();
  if (cachedTotals && cachedTotals.month === month && Date.now() - cachedTotals.loadedAt < RELOAD_MS) return cachedTotals;
  const row = await db.prepare(
    "SELECT class_a, class_b, bytes, d1_fallbacks FROM r2_usage WHERE month = ?",
  ).bind(month).first();
  cachedTotals = {
    month, loadedAt: Date.now(),
    classA: Number(row?.class_a ?? 0), classB: Number(row?.class_b ?? 0),
    bytes: Number(row?.bytes ?? 0), fallbacks: Number(row?.d1_fallbacks ?? 0),
  };
  return cachedTotals;
}

// True when one more operation of `op` (and, for puts, `addBytes` more
// stored bytes) stays under the caps. A guard that can't read its counters
// says no: an unknown bill is worse than a D1 fallback.
export async function r2Allows(env: Env, op: R2Op, addBytes = 0): Promise<boolean> {
  try {
    const totals = await loadTotals(forumDb(env));
    const caps = usageCaps(env);
    if (op === "A") {
      if (totals.classA + pending.classA + 1 > caps.classA) return false;
      if (addBytes > 0 && totals.bytes + addBytes > caps.bytes) return false;
      return true;
    }
    return totals.classB + pending.classB + 1 <= caps.classB;
  } catch (error) {
    console.error("r2 usage guard could not read its counters; skipping R2:", error instanceof Error ? error.message : "unknown");
    return false;
  }
}

// Counts R2 operations (and D1 fallbacks at step 3+) in memory, writing them
// to r2_usage every FLUSH_EVERY operations and on every minute tick.
export async function noteR2(env: Env, op: R2Op | "fallback", count = 1): Promise<void> {
  if (op === "A") pending.classA += count;
  else if (op === "B") pending.classB += count;
  else pending.fallbacks += count;
  if (pending.classA + pending.classB + pending.fallbacks >= FLUSH_EVERY) await flushR2Usage(env);
}

export async function flushR2Usage(env: Env, storedBytes: number | null = null): Promise<void> {
  const taken = pending;
  if (taken.classA + taken.classB + taken.fallbacks === 0 && storedBytes === null) return;
  pending = { classA: 0, classB: 0, fallbacks: 0 };
  const month = usageMonth();
  try {
    const db = forumDb(env);
    await db.batch([db.prepare(
      "INSERT INTO r2_usage (month, class_a, class_b, d1_fallbacks, bytes, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(month) DO UPDATE SET class_a = class_a + excluded.class_a, class_b = class_b + excluded.class_b, " +
      "d1_fallbacks = d1_fallbacks + excluded.d1_fallbacks, " +
      "bytes = CASE WHEN ? IS NULL THEN bytes ELSE excluded.bytes END, updated_at = excluded.updated_at",
    ).bind(month, taken.classA, taken.classB, taken.fallbacks, storedBytes ?? 0, Math.floor(Date.now() / 1000), storedBytes)]);
    if (cachedTotals && cachedTotals.month === month) {
      cachedTotals = {
        ...cachedTotals, classA: cachedTotals.classA + taken.classA, classB: cachedTotals.classB + taken.classB,
        fallbacks: cachedTotals.fallbacks + taken.fallbacks, bytes: storedBytes ?? cachedTotals.bytes,
      };
    }
  } catch (error) {
    // Put the counts back so the next flush tries again.
    pending = {
      classA: pending.classA + taken.classA, classB: pending.classB + taken.classB,
      fallbacks: pending.fallbacks + taken.fallbacks,
    };
    console.error("r2 usage flush failed:", error instanceof Error ? error.message : "unknown");
  }
}

// Tests only: forget the per-isolate counters.
export function resetR2UsageForTests(): void {
  cachedTotals = null;
  pending = { classA: 0, classB: 0, fallbacks: 0 };
}

// ---- guarded R2 calls ----------------------------------------------------
// Each returns null/false when the guard says no or R2 fails, so callers fall
// back to D1. None of them throws.

export async function guardedGet(env: Env, bucket: MediaBucket, key: string): Promise<Uint8Array | null> {
  if (!(await r2Allows(env, "B"))) return null;
  try {
    const object = await bucket.get(key);
    await noteR2(env, "B");
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  } catch (error) {
    console.error("r2 read failed; using D1:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

// put with R2's own SHA-256 check, then head: true only when the stored
// object has exactly this size and hash. The key goes into r2_deletions
// first, so an upload that never gets a ledger row (a failed check, a failed
// D1 write, a killed Worker) is cleaned up by drainDeletions. Nothing here
// deletes: another run may have just made this object the only copy.
export async function guardedPutVerified(env: Env, bucket: MediaBucket, key: string, bytes: Uint8Array, sha256: string): Promise<boolean> {
  if (!(await r2Allows(env, "A", bytes.length)) || !(await r2Allows(env, "B"))) return false;
  try {
    await forumDb(env).prepare(
      "INSERT INTO r2_deletions (key, queued_at) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET queued_at = excluded.queued_at",
    ).bind(key, nowSeconds() + UPLOAD_GRACE_SECONDS).run();
    await bucket.put(key, bytes, { sha256 });
    await noteR2(env, "A");
    return await guardedHeadMatches(env, bucket, key, bytes.length, sha256);
  } catch (error) {
    console.error("r2 upload failed; keeping D1:", error instanceof Error ? error.message : "unknown");
    return false;
  }
}

// ---- cleaning up ---------------------------------------------------------
// The ONLY place objects are deleted. A queued key is due once queued_at has
// passed. Then: nothing in D1 names the image any more, delete the object; a
// ledger row vouches for it, just drop the queue entry; the image exists but
// has no ledger row, leave the entry until one of those becomes true.
const UPLOAD_GRACE_SECONDS = 10 * 60;
const DELETE_BATCH = 90;
export type DrainRules = {
  readonly from: string; readonly until: string;
  // SQL conditions over r2_deletions q.
  readonly imageExists: string; readonly ledgerExists: string; readonly only?: string;
};

export async function drainDeletions(db: ForumDb, bucket: MediaBucket, rules: DrainRules): Promise<number> {
  const now = nowSeconds();
  const queued = await db.prepare(
    "SELECT q.key, " + rules.imageExists + " AS still_there FROM r2_deletions q " +
    "WHERE q.key >= ? AND q.key < ? AND q.queued_at <= ? " + (rules.only ?? "") +
    " AND (NOT " + rules.imageExists + " OR " + rules.ledgerExists + ") ORDER BY q.queued_at, q.key LIMIT " + DELETE_BATCH,
  ).bind(rules.from, rules.until, now).all();
  const rows = queued.results || [];
  if (rows.length === 0) return 0;
  const gone = rows.filter((row) => !Number(row.still_there)).map((row) => String(row.key));
  if (gone.length > 0) await bucket.delete(gone);
  // Clears only what is still true: not an entry that a new upload of the same
  // key pushed back meanwhile, nor one queued by an image deleted since the read.
  const clear = (keys: readonly string[], still: string) => db.prepare(
    "DELETE FROM r2_deletions AS q WHERE q.queued_at <= ? AND q.key IN (" + keys.map(() => "?").join(", ") + ")" + still,
  ).bind(now, ...keys).run();
  if (gone.length > 0) await clear(gone, "");
  const kept = rows.filter((row) => Number(row.still_there)).map((row) => String(row.key));
  if (kept.length > 0) await clear(kept, " AND " + rules.ledgerExists);
  return gone.length;
}

// ---- the jobs' place -----------------------------------------------------
// Work is written down BEFORE it starts: the cursor moves past it and it
// counts as failed until it is done. A tick killed over its CPU limit then
// can't repeat the same image forever, and a pass with anything left undone
// runs again after RETRY_REST_SECONDS instead of resting a day.
const PASS_REST_SECONDS = 24 * 60 * 60;
const RETRY_REST_SECONDS = 10 * 60;
export type JobMode = "copy" | "move" | "restore";
export type StateTable = "r2_copy_state" | "r2_gif_copy_state" | "r2_avatar_copy_state";

// Where to go on in `mode`, or null while resting. A new mode starts over.
export async function resumePass(db: ForumDb, table: StateTable, mode: JobMode): Promise<string | null> {
  const state = await db.prepare("SELECT cursor, mode, finished_at, failures FROM " + table + " WHERE id = 1").bind().first();
  if (!state) return null;
  if (state.mode !== mode) return "";
  const rest = Number(state.failures) > 0 ? RETRY_REST_SECONDS : PASS_REST_SECONDS;
  if (state.finished_at != null) return nowSeconds() - Number(state.finished_at) < rest ? null : "";
  return String(state.cursor ?? "");
}

export async function recordPlan(
  db: ForumDb, table: StateTable, mode: JobMode, plan: { from: string; cursor: string; finished: boolean; planned: number },
): Promise<void> {
  await db.prepare(
    "UPDATE " + table + " SET cursor = ?, mode = ?, finished_at = ?, failures = CASE WHEN ? = '' THEN 0 ELSE failures END + ? WHERE id = 1",
  ).bind(plan.cursor, mode, plan.finished ? nowSeconds() : null, plan.from, plan.planned).run();
}

export async function recordDone(db: ForumDb, table: StateTable, done: number): Promise<void> {
  if (done > 0) await db.prepare("UPDATE " + table + " SET failures = MAX(0, failures - ?) WHERE id = 1").bind(done).run();
}

export async function guardedHeadMatches(env: Env, bucket: MediaBucket, key: string, size: number, sha256: string): Promise<boolean> {
  if (!(await r2Allows(env, "B"))) return false;
  try {
    const head = await bucket.head(key);
    await noteR2(env, "B");
    return Boolean(head) && head?.size === size && bufferHex(head?.checksums.sha256) === sha256;
  } catch (error) {
    console.error("r2 head failed:", error instanceof Error ? error.message : "unknown");
    return false;
  }
}

// ---- bytes and hashes ----------------------------------------------------

export function bufferHex(buffer: ArrayBuffer | ArrayBufferView | undefined | null): string {
  if (!buffer) return "";
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let out = "";
  for (const byte of bytes) out += HEX_PAIRS[byte];
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return bufferHex(await crypto.subtle.digest("SHA-256", bytes));
}

const HEX_PAIRS: readonly string[] = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));
const HEX_VALUE = new Int16Array(128).fill(-1);
for (let index = 0; index < 16; index += 1) {
  const digit = index.toString(16);
  HEX_VALUE[digit.charCodeAt(0)] = index;
  HEX_VALUE[digit.toUpperCase().charCodeAt(0)] = index;
}
type FromHex = (hex: string) => Uint8Array;

// Decodes SQLite's hex() output. Uses the built-in Uint8Array.fromHex where
// the runtime has it (native, near-free); otherwise a table loop.
export function hexToBytes(hex: unknown): Uint8Array {
  const text = typeof hex === "string" ? hex : "";
  if (text.length % 2 !== 0) throw new Error("odd-length hex");
  const native = (Uint8Array as unknown as { fromHex?: FromHex }).fromHex;
  if (typeof native === "function") return native(text);
  const out = new Uint8Array(text.length / 2);
  for (let index = 0; index < out.length; index += 1) {
    const high = HEX_VALUE[text.charCodeAt(index * 2)] ?? -1;
    const low = HEX_VALUE[text.charCodeAt(index * 2 + 1)] ?? -1;
    if (high < 0 || low < 0) throw new Error("bad hex digit");
    out[index] = (high << 4) | low;
  }
  return out;
}

// Runs `sql`, which must select one column named h holding hex(<blob>), and
// joins the rows in order. Null when there are no rows or only empty ones
// (an R2 marker): the caller's 404, never half an image.
export async function joinedHexRows(db: ForumDb, sql: string, binds: readonly unknown[]): Promise<Uint8Array | null> {
  const result = await db.prepare(sql).bind(...binds).all();
  const parts = (result.results || []).map((row) => hexToBytes(row.h));
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  if (total === 0) return null;
  if (parts.length === 1) return parts[0] ?? null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
