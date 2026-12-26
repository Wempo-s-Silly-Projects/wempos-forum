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

// Finding every copy of a reported picture, altered ones included.
//
// Exact copies share a SHA-256. A resized, cropped, re-saved or screenshotted
// copy doesn't, so every picture on the forum also gets a fingerprint
// (api/core/image-print.ts) that survives those edits. This file reads a
// stored picture, has it scaled down, stores its fingerprint, compares
// fingerprints with the pictures a removal request is about, and takes
// pictures down or puts them back.
//
// Free plan: decoding a photo would blow the 10 ms CPU budget, so the Images
// binding does it (5,000 different transformations a month are free, and
// past that it answers with an error, never a bill:
// https://developers.cloudflare.com/images/pricing/, read 2026-12-26). Each
// picture is done once, one per minute tick, after everything urgent.
// Without the binding, pictures stay queued and the panel says so.
import { pictureStatements, settleClockPictures, TAKE_IT_DOWN_LAW } from "./core/statements.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { fromHex, nowSeconds } from "./core/crypto.ts";
import { imageDimensions } from "./core/images.ts";
import { makePrint, printMatcher, PRINT_SIZE, sealPrint } from "./core/image-print.ts";

type Row = Readonly<Record<string, unknown>>;

// A key is a SHA-256 hex, or avatar:<user id>:<avatar version>.
const AVATAR_KEY = /^avatar:([0-9]{1,15}):(.+)$/;
export const isHashKey = (key: string): boolean => !key.startsWith("avatar:");

const PIECE_BYTES = 750_000; // hex doubles it; D1 caps one value at 2 MB
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
export const MAX_PRINT_TRIES = 3;
const RETRY_SECONDS = 10 * 60;
const QUOTA_RETRY_SECONDS = 6 * 60 * 60;
// About 0.5 ms each to compare (hidden exam, 2026-12-26), so half the budget.
export const SCAN_BATCH = 10;
export const MAX_TARGETS = 100;

type HexDecoder = { fromHex?: (hex: string) => Uint8Array };
// Uint8Array.fromHex is native (fast) in Workers; Node 22 tests use ours.
function decodeHex(hex: unknown): Uint8Array {
  const text = String(hex ?? "");
  const native = (Uint8Array as unknown as HexDecoder).fromHex;
  return native ? native(text) : fromHex(text.toLowerCase());
}

// ---- reading a stored picture ----------------------------------------------

interface ByteSource { readonly table: string; readonly where: string; readonly binds: readonly unknown[]; readonly column: string }

async function findSource(db: ForumDb, key: string): Promise<ByteSource | null> {
  const avatar = AVATAR_KEY.exec(key);
  if (avatar) return { table: "users", where: "id = ? AND avatar_version = ? AND avatar_data IS NOT NULL", binds: [Number(avatar[1]), avatar[2]], column: "avatar_data" };
  const found = await db.prepare(
    "SELECT * FROM (SELECT 'attachment' AS kind, a.id AS id, (SELECT kind FROM attachment_chunks c WHERE c.attachment_id = a.id LIMIT 1) AS set_name " +
      "FROM attachments a WHERE a.hash = ?1 AND EXISTS (SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = a.id) LIMIT 1) " +
      "UNION ALL SELECT * FROM (SELECT 'gif', g.id, NULL FROM gifs g WHERE g.hash = ?1 AND EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = g.id) LIMIT 1) " +
      "UNION ALL SELECT * FROM (SELECT 'emoji', e.id, NULL FROM community_emoji e WHERE e.hash = ?1 LIMIT 1) " +
      "UNION ALL SELECT * FROM (SELECT 'dm', i.id, NULL FROM dm_images i WHERE i.hash = ?1 LIMIT 1) LIMIT 1",
  ).bind(key).first<Row>();
  if (!found) return null;
  if (found.kind === "attachment") return { table: "attachment_chunks", where: "attachment_id = ? AND kind = ?", binds: [found.id, found.set_name], column: "data" };
  if (found.kind === "gif") return { table: "gif_chunks", where: "gif_id = ?", binds: [found.id], column: "data" };
  if (found.kind === "emoji") return { table: "community_emoji", where: "id = ?", binds: [found.id], column: "data" };
  return { table: "dm_image_chunks", where: "image_id = ?", binds: [found.id], column: "data" };
}

// The stored bytes, or null when the picture is gone or too big. Read as hex:
// D1 hands a BLOB over as an array of numbers, which costs far more CPU.
export async function readPicture(env: Env, key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const db = forumDb(env);
  const source = await findSource(db, key);
  if (!source) return null;
  const chunked = source.table.endsWith("_chunks");
  const sizes = ((await db.prepare(
    `SELECT ${chunked ? "seq" : "0 AS seq"}, length(${source.column}) AS size FROM ${source.table} WHERE ${source.where} ORDER BY seq LIMIT 12`,
  ).bind(...source.binds).all<Row>()).results ?? []).map((row) => ({ seq: Number(row.seq), size: Number(row.size) }));
  const total = sizes.reduce((sum, chunk) => sum + chunk.size, 0);
  if (!total || total > MAX_PICTURE_BYTES) return null;
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const { seq, size } of sizes) {
    for (let from = 0; from < size; from += PIECE_BYTES) {
      const piece = await db.prepare(
        `SELECT hex(substr(${source.column}, ?, ?)) AS piece FROM ${source.table} WHERE ${source.where}${chunked ? " AND seq = ?" : ""} LIMIT 1`,
      ).bind(from + 1, PIECE_BYTES, ...source.binds, ...(chunked ? [seq] : [])).first<Row>();
      const part = decodeHex(piece?.piece);
      if (at + part.length > total) return null;
      bytes.set(part, at);
      at += part.length;
    }
  }
  return at === total ? bytes : null;
}

// ---- fingerprints ----------------------------------------------------------

interface Pixels { readonly rgba: Uint8Array; readonly width: number; readonly height: number }

// The output is raw pixels with no header, so the size comes from the
// original's shape: the width whose rows divide the pixel count and whose
// shape is closest.
export function scaledShape(pixels: number, width: number, height: number): { width: number; height: number } | null {
  const scale = Math.min(1, PRINT_SIZE / width, PRINT_SIZE / height);
  const near = Math.round(width * scale);
  for (const step of [0, 1, -1, 2, -2]) {
    const guess = near + step;
    if (guess < 1 || guess > PRINT_SIZE || pixels % guess !== 0) continue;
    if (Math.abs(pixels / guess - height * scale) <= 2) return { width: guess, height: pixels / guess };
  }
  return null;
}

async function scaledPixels(images: ImagesBinding, bytes: Uint8Array<ArrayBuffer>): Promise<Pixels> {
  const size = imageDimensions(bytes);
  if (!size) throw new Error("couldn't read the picture's size");
  const result = await images.input(new Blob([bytes]).stream())
    .transform({ width: PRINT_SIZE, height: PRINT_SIZE, fit: "scale-down" })
    .output({ format: "rgba", anim: false });
  const rgba = new Uint8Array(await result.response().arrayBuffer());
  const shape = scaledShape(rgba.length / 4, size.width, size.height);
  if (!shape) throw new Error("unexpected scaled size");
  return { rgba, ...shape };
}

export const canFingerprint = (env: Env): boolean => typeof env.IMAGES?.input === "function";

function savePrintStatements(db: ForumDb, key: string, state: string, print: Uint8Array | null, now: number): ForumStatement[] {
  const sealed = print ? sealPrint(print) : null;
  return [
    db.prepare("INSERT OR REPLACE INTO image_prints (image_key, state, print, sealed, created_at) VALUES (?, ?, ?, ?, ?)").bind(key, state, print, sealed, now),
    ...(sealed ? [db.prepare("UPDATE removal_targets SET print = ? WHERE image_key = ? AND print IS NULL").bind(sealed, key)] : []),
    db.prepare("DELETE FROM print_queue WHERE image_key = ?").bind(key),
  ];
}

export async function fingerprint(env: Env, key: string, now: number = nowSeconds()): Promise<"done" | "blank" | "gone"> {
  const db = forumDb(env);
  const bytes = await readPicture(env, key);
  if (!bytes || !env.IMAGES) {
    await db.prepare("DELETE FROM print_queue WHERE image_key = ?").bind(key).run();
    return "gone";
  }
  const { rgba, width, height } = await scaledPixels(env.IMAGES, bytes);
  const print = makePrint(rgba, width, height);
  await db.batch(savePrintStatements(db, key, print ? "done" : "blank", print, now));
  return print ? "done" : "blank";
}

// The next picture to do: ones a request names first, then the oldest.
async function nextQueued(db: ForumDb, now: number): Promise<Row | null> {
  return await db.prepare(
    "SELECT q.* FROM removal_targets t JOIN print_queue q ON q.image_key = t.image_key WHERE t.print IS NULL AND q.not_before <= ? LIMIT 1",
  ).bind(now).first<Row>() ?? await db.prepare(
    "SELECT * FROM print_queue WHERE not_before <= ? ORDER BY not_before LIMIT 1",
  ).bind(now).first<Row>();
}

const isQuotaError = (error: unknown): boolean => /9422|quota|limit/i.test(error instanceof Error ? error.message : String(error));

// One queued picture. The try is written down before the work, so a tick
// that runs out of CPU can't pick the same picture for ever.
export async function fingerprintNext(env: Env, now: number = nowSeconds()): Promise<string | null> {
  if (!canFingerprint(env)) return null;
  const db = forumDb(env);
  const row = await nextQueued(db, now);
  if (!row) return null;
  const key = String(row.image_key);
  const tries = Number(row.tries) + 1;
  if (tries > MAX_PRINT_TRIES) {
    await db.batch(savePrintStatements(db, key, "failed", null, now));
    return "failed";
  }
  await db.prepare("UPDATE print_queue SET tries = ?, not_before = ? WHERE image_key = ?").bind(tries, now + RETRY_SECONDS, key).run();
  try {
    return await fingerprint(env, key, now);
  } catch (error) {
    console.warn("picture fingerprint failed", error instanceof Error ? error.message : "unknown");
    if (isQuotaError(error)) {
      await db.prepare("UPDATE print_queue SET tries = ?, not_before = ? WHERE image_key = ?").bind(tries - 1, now + QUOTA_RETRY_SECONDS, key).run();
    }
    return "retry";
  }
}

// ---- searching -------------------------------------------------------------

export interface ScanResult { readonly compared: number; readonly found: number }

// Compares one target with the next batch of fingerprints. A target keeps
// its place, so new uploads are compared as they arrive.
export async function scanNext(env: Env, now: number = nowSeconds()): Promise<ScanResult | null> {
  const db = forumDb(env);
  const target = await db.prepare(
    "SELECT t.request_id, t.image_key, hex(COALESCE(p.print, t.print)) AS print, t.scan_cursor, t.blocked, r.held_at, r.status FROM removal_targets t " +
      "JOIN ncii_requests r ON r.id = t.request_id LEFT JOIN image_prints p ON p.image_key = t.image_key WHERE t.scan_cursor < (SELECT MAX(id) FROM image_prints) AND t.print IS NOT NULL " +
      "ORDER BY t.blocked, t.scan_cursor LIMIT 1",
  ).first<Row>();
  if (!target) return null;
  const { results = [] } = await db.prepare(
    "SELECT id, image_key, hex(print) AS print FROM image_prints WHERE id > ? ORDER BY id LIMIT ?",
  ).bind(target.scan_cursor, SCAN_BATCH).all<Row>();
  const last = results.at(-1);
  if (!last) return null;
  const match = printMatcher(decodeHex(target.print));
  const found = results.filter((row) => row.print && row.image_key !== target.image_key)
    .map((row) => ({ key: String(row.image_key), ...match(decodeHex(row.print)) }))
    .filter((hit) => hit.verdict !== "none");
  const requestId = Number(target.request_id);
  // Already hidden or removed: a near-certain copy goes down at once, and a
  // removed request wakes its people again (they decided before it showed up).
  const hideNow = Boolean(target.blocked) || Boolean(target.held_at);
  const down = hideNow ? found.filter((hit) => hit.verdict === "copy").map((hit) => hit.key) : [];
  await db.batch([
    db.prepare("UPDATE removal_targets SET scan_cursor = ? WHERE request_id = ? AND image_key = ?").bind(last.id, requestId, target.image_key),
    ...found.flatMap((hit) => [
      db.prepare(
        "INSERT OR IGNORE INTO removal_suspects (request_id, image_key, verdict, score, created_at) " +
          "SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM removal_targets WHERE request_id = ?1 AND image_key = ?2) " +
          // Declined while this ran: nothing to look for any more.
          "AND EXISTS (SELECT 1 FROM removal_targets WHERE request_id = ?1 AND image_key = ?6)",
      ).bind(requestId, hit.key, hit.verdict, hit.score, now, target.image_key),
      ...(target.status === "open" ? [] : [db.prepare(
        "UPDATE ncii_requests SET next_alert_at = ? WHERE id = ? AND changes() = 1",
      ).bind(now, requestId)]),
    ]),
    ...revokeStatements(db, "removal_suspects", requestId, down, now),
  ]);
  return { compared: results.length, found: found.length };
}

// One slice of background work per tick, so it stays inside the CPU budget.
export async function pictureWork(env: Env, now: number = nowSeconds()): Promise<string | null> {
  const scan = await scanNext(env, now);
  if (scan) return `compared ${scan.compared}, found ${scan.found}`;
  return fingerprintNext(env, now);
}

// ---- targets, taking down, putting back ------------------------------------
//
// Every statement here works on a whole list at once (a JSON array read with
// json_each): the free plan allows 50 database queries per invocation.

export type FoundTable = "removal_targets" | "removal_suspects";
const LISTED = "(SELECT value FROM json_each(?2))";

export function targetStatements(db: ForumDb, requestId: number, keys: readonly string[], now: number): ForumStatement[] {
  if (!keys.length) return [];
  const list = JSON.stringify(keys.slice(0, MAX_TARGETS));
  return [
    db.prepare(
      "INSERT OR IGNORE INTO removal_targets (request_id, image_key, print, created_at) " +
        "SELECT ?1, value, (SELECT p.sealed FROM image_prints p WHERE p.image_key = value), ?3 FROM json_each(?2)",
    ).bind(requestId, list, now),
    // Library GIFs and old pictures may never have been queued.
    db.prepare(
      "INSERT OR IGNORE INTO print_queue (image_key) SELECT value FROM json_each(?) " +
        "WHERE NOT EXISTS (SELECT 1 FROM image_prints p WHERE p.image_key = value)",
    ).bind(list),
  ];
}

// Stop serving pictures without deleting them. `revoked` marks only the ones
// this request stopped, so putting back never lifts somebody else's block.
export function revokeStatements(db: ForumDb, table: FoundTable, requestId: number, keys: readonly string[], now: number): ForumStatement[] {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  return [
    db.prepare(
      `UPDATE ${table} SET revoked = 1 WHERE request_id = ?1 AND image_key IN ${LISTED} ` +
        "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = image_key)",
    ).bind(requestId, list),
    // Everybody whose picture this stops is told, unless it was blocked already.
    ...pictureStatements(db, "removal_clock_hide", keys, { law: TAKE_IT_DOWN_LAW, now, automatedDetection: table === "removal_suspects" }, {
      sql: `EXISTS (SELECT 1 FROM ${table} f WHERE f.request_id = ? AND f.image_key = r.key AND f.revoked = 1) ` +
        "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes b WHERE b.hash = r.key)",
      binds: [requestId],
    }),
    db.prepare(
      "INSERT OR IGNORE INTO revoked_attachment_hashes (hash, revoked_at) " +
        `SELECT image_key, ?3 FROM ${table} WHERE request_id = ?1 AND revoked = 1 AND image_key IN ${LISTED}`,
    ).bind(requestId, list, now),
  ];
}

// Put back the pictures this request's clock stopped. If another request's
// clock still wants one down, the block is handed to that request instead.
export function unrevokeStatements(db: ForumDb, table: FoundTable, requestId: number, keys: readonly string[], now: number): ForumStatement[] {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  const ours = `(SELECT o.image_key FROM ${table} o WHERE o.request_id = ?1 AND o.revoked = 1 AND o.image_key IN ${LISTED})`;
  const waiting = "request_id <> ?1 AND request_id IN (SELECT id FROM ncii_requests WHERE status = 'open' AND held_at IS NOT NULL)";
  const elsewhere = (other: FoundTable) => `NOT EXISTS (SELECT 1 FROM ${other} x WHERE x.image_key = hash AND x.request_id <> ?1 AND x.revoked = 1)`;
  return [...[
    db.prepare(`UPDATE removal_targets SET revoked = 1 WHERE image_key IN ${ours} AND ${waiting}`),
    db.prepare(`UPDATE removal_suspects SET revoked = 1 WHERE image_key IN ${ours} AND verdict = 'copy' AND state = 'open' AND ${waiting}`),
    db.prepare(
      `DELETE FROM revoked_attachment_hashes WHERE hash IN ${ours} AND revoked_by IS NULL AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = revoked_attachment_hashes.hash) ` +
        `AND ${elsewhere("removal_targets")} AND ${elsewhere("removal_suspects")}`,
    ),
    db.prepare(`UPDATE ${table} SET revoked = 0 WHERE request_id = ?1 AND image_key IN ${LISTED}`),
  ].map((statement) => statement.bind(requestId, list)), settleClockPictures(db, keys, "restored", now)];
}

const notHeldUser = (column: string): string =>
  `NOT EXISTS (SELECT 1 FROM legal_holds h WHERE h.target_kind = 'user' AND h.target_id = ${column})`;

// Delete pictures everywhere and keep them from coming back. Rows under a
// legal hold stay in the database but are never served again.
export function deletePictureStatements(db: ForumDb, keys: readonly string[], requestId: number, actorId: number, now: number): ForumStatement[] {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  const listed = "(SELECT value FROM json_each(?))";
  const avatarOwners = keys.flatMap((key) => AVATAR_KEY.exec(key)?.[1] ?? []).map(Number);
  return [
    // Every uploader gets a statement naming the law, never the request or who
    // made it. Written first: the uploads are deleted below.
    settleClockPictures(db, keys, "replaced", now),
    ...pictureStatements(db, "take_it_down", keys, { law: TAKE_IT_DOWN_LAW, decidedBy: actorId, now }),
    db.prepare(
      "INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) SELECT value, ?, ? FROM json_each(?) WHERE true " +
        "ON CONFLICT(hash) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by",
    ).bind(now, actorId, list),
    db.prepare("INSERT OR IGNORE INTO ncii_hashes (hash, request_id, created_at) SELECT value, ?, ? FROM json_each(?)").bind(requestId, now, list),
    db.prepare(
      `DELETE FROM attachments WHERE hash IN ${listed} AND NOT EXISTS (SELECT 1 FROM legal_holds h WHERE (h.target_kind = 'post' AND h.target_id = attachments.post_id) ` +
        "OR (h.target_kind = 'user' AND h.target_id = attachments.created_by))",
    ).bind(list),
    db.prepare(`DELETE FROM gifs WHERE hash IN ${listed} AND ${notHeldUser("gifs.uploader_id")}`).bind(list),
    db.prepare(`DELETE FROM community_emoji WHERE hash IN ${listed} AND ${notHeldUser("community_emoji.uploader_id")}`).bind(list),
    db.prepare(`DELETE FROM dm_images WHERE hash IN ${listed} AND ${notHeldUser("dm_images.uploader_id")}`).bind(list),
    ...(avatarOwners.length ? [db.prepare(
      "UPDATE users SET avatar_mime = NULL, avatar_data = NULL, avatar_updated_at = NULL, avatar_version = NULL, " +
        "avatar_status = CASE WHEN pending_avatar_mime IS NOT NULL THEN 'pending' ELSE NULL END " +
        `WHERE id IN ${listed} AND 'avatar:' || id || ':' || avatar_version IN ${listed} AND ${notHeldUser("users.id")}`,
    ).bind(JSON.stringify(avatarOwners), list)] : []),
  ];
}

// Daily: fingerprints of pictures that no longer exist go. Targets keep a
// sealed copy (no thumbnail; still private, outlines could be guessed from it), so a removed picture's altered copies are still caught.
export async function pruneOrphanPrints(env: Env): Promise<void> {
  await forumDb(env).prepare(
    "DELETE FROM image_prints WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.hash = image_key) " +
      "AND NOT EXISTS (SELECT 1 FROM gifs g WHERE g.hash = image_key) AND NOT EXISTS (SELECT 1 FROM community_emoji e WHERE e.hash = image_key) " +
      "AND NOT EXISTS (SELECT 1 FROM dm_images i WHERE i.hash = image_key) " +
      "AND NOT (image_key LIKE 'avatar:%' AND EXISTS (SELECT 1 FROM users u WHERE u.id = CAST(substr(image_key, 8) AS INTEGER) " +
      "AND image_key = 'avatar:' || u.id || ':' || u.avatar_version))",
  ).run();
}
