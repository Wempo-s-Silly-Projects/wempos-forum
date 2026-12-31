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
// (api/core/image-print.js) that survives those edits. This file reads a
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
import { attachmentBytes } from "./attachment-media.js";
import { fetchAvatarBytes } from "./avatar-media.js";
import { db as forumDb, nowSeconds } from "./core/db.js";
import { fromHex, sha256Hex } from "./core/crypto.js";
import { HttpError } from "./core/errors.js";
import { imageDimensions } from "./core/images.js";
import { makePrint, printMatcher, PRINT_SIZE, sealPrint } from "./core/image-print.js";
import { mediaBucket } from "./core/media-store.js";
import { worldSql } from "./core/poly-world.js";
import { gifBytes } from "./gif-media.js";

// A key is a SHA-256 hex, or avatar:<user id>:<avatar version>.
const AVATAR_KEY = /^avatar:([0-9]{1,15}):(.+)$/;
export const isHashKey = (key) => !key.startsWith("avatar:");

const PIECE_BYTES = 750_000; // hex doubles it; D1 caps one value at 2 MB
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
export const MAX_PRINT_TRIES = 3;
const RETRY_SECONDS = 10 * 60;
// A picture service that never answers mustn't hold up a removal.
export const SCALE_TIMEOUT_MS = 5000;
const QUOTA_RETRY_SECONDS = 6 * 60 * 60;
// About 0.5 ms each to compare (hidden exam, 2026-12-26), so half the budget.
export const SCAN_BATCH = 10;
export const MAX_TARGETS = 100;

// Uint8Array.fromHex is native (fast) in Workers; Node 22 tests use ours.
function decodeHex(hex) {
  const text = String(hex ?? "");
  const native = Uint8Array.fromHex;
  return native ? native(text) : fromHex(text.toLowerCase());
}

// ---- reading a stored picture ----------------------------------------------

// Where a picture is in D1. `moved` reads it from R2 when D1 only has the
// empty marker left (docs/r2-migration.md); emoji and message pictures never move.
async function findSource(db, key) {
  const avatar = AVATAR_KEY.exec(key);
  if (avatar) return { table: "users", where: "id = ? AND avatar_version = ? AND avatar_data IS NOT NULL", binds: [Number(avatar[1]), avatar[2]], column: "avatar_data", moved: (env) => fetchAvatarBytes(env, Number(avatar[1]), "approved", avatar[2]) };
  const found = await db.prepare(
    "SELECT * FROM (SELECT 'attachment' AS kind, a.id AS id, (SELECT kind FROM attachment_chunks c WHERE c.attachment_id = a.id LIMIT 1) AS set_name " +
      // A Polytoria world is a file, not a picture: nothing to fingerprint or show.
      `FROM attachments a WHERE a.hash = ?1 AND ${worldSql("a")} = 0 ` +
      "AND EXISTS (SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = a.id) LIMIT 1) " +
      "UNION ALL SELECT * FROM (SELECT 'gif', g.id, NULL FROM gifs g WHERE g.hash = ?1 AND EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = g.id) LIMIT 1) " +
      "UNION ALL SELECT * FROM (SELECT 'emoji', e.id, NULL FROM community_emoji e WHERE e.hash = ?1 LIMIT 1) " +
      "UNION ALL SELECT * FROM (SELECT 'dm', i.id, NULL FROM dm_images i WHERE i.hash = ?1 LIMIT 1) LIMIT 1",
  ).bind(key).first();
  if (!found) return null;
  if (found.kind === "attachment") return { table: "attachment_chunks", where: "attachment_id = ? AND kind = ?", binds: [found.id, found.set_name], column: "data", moved: (env) => attachmentBytes(env, found.id, found.set_name) };
  if (found.kind === "gif") return { table: "gif_chunks", where: "gif_id = ?", binds: [found.id], column: "data", moved: (env) => gifBytes(env, found.id) };
  if (found.kind === "emoji") return { table: "community_emoji", where: "id = ?", binds: [found.id], column: "data" };
  return { table: "dm_image_chunks", where: "image_id = ?", binds: [found.id], column: "data" };
}

// The picture is stored, but its bytes couldn't be read this time.
class UnreadablePicture extends HttpError {}

async function movedPicture(env, source) {
  const bytes = source.moved ? await source.moved(env) : null;
  if (!bytes) throw new UnreadablePicture(503, "couldn't load that picture just now. try again in a minute.");
  return bytes.length > MAX_PICTURE_BYTES ? null : bytes;
}

// The stored bytes, or null when the picture is gone or too big. Read as hex:
// D1 hands a BLOB over as an array of numbers, which costs far more CPU.
export async function readPicture(env, key) {
  const db = forumDb(env);
  const source = await findSource(db, key);
  if (!source) return null;
  const chunked = source.table.endsWith("_chunks");
  const sizes = ((await db.prepare(
    `SELECT ${chunked ? "seq" : "0 AS seq"}, length(${source.column}) AS size FROM ${source.table} WHERE ${source.where} ORDER BY seq LIMIT 12`,
  ).bind(...source.binds).all()).results ?? []).map((row) => ({ seq: Number(row.seq), size: Number(row.size) }));
  const total = sizes.reduce((sum, chunk) => sum + chunk.size, 0);
  if (!sizes.length || total > MAX_PICTURE_BYTES) return null;
  if (!total) return movedPicture(env, source);
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const { seq, size } of sizes) {
    for (let from = 0; from < size; from += PIECE_BYTES) {
      const piece = await db.prepare(
        `SELECT hex(substr(${source.column}, ?, ?)) AS piece FROM ${source.table} WHERE ${source.where}${chunked ? " AND seq = ?" : ""} LIMIT 1`,
      ).bind(from + 1, PIECE_BYTES, ...source.binds, ...(chunked ? [seq] : [])).first();
      const part = decodeHex(piece?.piece);
      if (at + part.length > total) return null;
      bytes.set(part, at);
      at += part.length;
    }
  }
  return at === total ? bytes : null;
}

// A profile picture's SHA-256, or null. When R2 is away, the one written down
// at the move is as good: a removal mustn't wait for storage.
export async function avatarHash(env, key) {
  try {
    const bytes = await readPicture(env, key);
    return bytes && await sha256Hex(bytes);
  } catch (error) {
    if (!(error instanceof UnreadablePicture) || !mediaBucket(env)) throw error;
    const [, userId, version] = AVATAR_KEY.exec(key);
    const kept = await forumDb(env).prepare("SELECT sha256 FROM r2_avatar_objects WHERE user_id = ? AND version = ?").bind(Number(userId), version).first();
    return kept?.sha256 ?? null;
  }
}

// ---- fingerprints ----------------------------------------------------------

// The output is raw pixels with no header, so the size comes from the
// original's shape: the width whose rows divide the pixel count and whose
// shape is closest.
export function scaledShape(pixels, width, height) {
  const scale = Math.min(1, PRINT_SIZE / width, PRINT_SIZE / height);
  const near = Math.round(width * scale);
  for (const step of [0, 1, -1, 2, -2]) {
    const guess = near + step;
    if (guess < 1 || guess > PRINT_SIZE || pixels % guess !== 0) continue;
    if (Math.abs(pixels / guess - height * scale) <= 2) return { width: guess, height: pixels / guess };
  }
  return null;
}

async function askImages(images, bytes) {
  const result = await images.input(new Blob([bytes]).stream())
    .transform({ width: PRINT_SIZE, height: PRINT_SIZE, fit: "scale-down" })
    .output({ format: "rgba", anim: false });
  return result.response().arrayBuffer();
}

async function inTime(work, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("the picture service didn't answer in time")), ms); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function scaledPixels(images, bytes) {
  const size = imageDimensions(bytes);
  if (!size) throw new Error("couldn't read the picture's size");
  const rgba = new Uint8Array(await inTime(askImages(images, bytes), SCALE_TIMEOUT_MS));
  const shape = scaledShape(rgba.length / 4, size.width, size.height);
  if (!shape) throw new Error("unexpected scaled size");
  return { rgba, ...shape };
}

export const canFingerprint = (env) => typeof env.IMAGES?.input === "function";

function savePrintStatements(db, key, state, print, now) {
  const sealed = print ? sealPrint(print) : null;
  return [
    db.prepare("INSERT OR REPLACE INTO image_prints (image_key, state, print, sealed, created_at) VALUES (?, ?, ?, ?, ?)").bind(key, state, print, sealed, now),
    ...(sealed ? [db.prepare("UPDATE removal_targets SET print = ? WHERE image_key = ? AND print IS NULL").bind(sealed, key)] : []),
    db.prepare("DELETE FROM print_queue WHERE image_key = ?").bind(key),
  ];
}

export async function fingerprint(env, key, now = nowSeconds()) {
  const db = forumDb(env);
  const bytes = await readPicture(env, key);
  if (!bytes) {
    await db.prepare("DELETE FROM print_queue WHERE image_key = ?").bind(key).run();
    return "gone";
  }
  const { rgba, width, height } = await scaledPixels(env.IMAGES, bytes);
  const print = makePrint(rgba, width, height);
  await db.batch(savePrintStatements(db, key, print ? "done" : "blank", print, now));
  return print ? "done" : "blank";
}

// The next picture to do: ones a request names first, then the oldest.
async function nextQueued(db, now) {
  return await db.prepare(
    "SELECT q.* FROM removal_targets t JOIN print_queue q ON q.image_key = t.image_key WHERE t.print IS NULL AND q.not_before <= ? LIMIT 1",
  ).bind(now).first() ?? await db.prepare(
    "SELECT * FROM print_queue WHERE not_before <= ? ORDER BY not_before LIMIT 1",
  ).bind(now).first();
}

const isQuotaError = (error) => /9422|quota|limit/i.test(error instanceof Error ? error.message : String(error));

// One queued picture. The try is written down before the work, so a tick
// that runs out of CPU can't pick the same picture for ever.
export async function fingerprintNext(env, now = nowSeconds()) {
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

// Compares one target with the next batch of fingerprints. A target keeps
// its place, so new uploads are compared as they arrive.
export async function scanNext(env, now = nowSeconds()) {
  const db = forumDb(env);
  const target = await db.prepare(
    "SELECT t.request_id, t.image_key, hex(COALESCE(p.print, t.print)) AS print, t.scan_cursor, t.blocked, r.held_at, r.status FROM removal_targets t " +
      "JOIN ncii_requests r ON r.id = t.request_id LEFT JOIN image_prints p ON p.image_key = t.image_key WHERE t.scan_cursor < (SELECT MAX(id) FROM image_prints) AND t.print IS NOT NULL " +
      "ORDER BY t.blocked, t.scan_cursor LIMIT 1",
  ).first();
  if (!target) return null;
  const { results = [] } = await db.prepare(
    "SELECT id, image_key, hex(print) AS print FROM image_prints WHERE id > ? ORDER BY id LIMIT ?",
  ).bind(target.scan_cursor, SCAN_BATCH).all();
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
export async function pictureWork(env, now = nowSeconds()) {
  const scan = await scanNext(env, now);
  if (scan) return `compared ${scan.compared}, found ${scan.found}`;
  return fingerprintNext(env, now);
}

// ---- targets, taking down, putting back ------------------------------------
//
// Every statement here works on a whole list at once (a JSON array read with
// json_each): the free plan allows 50 database queries per invocation.

const LISTED = "(SELECT value FROM json_each(?2))";

export function targetStatements(db, requestId, keys, now) {
  if (!keys.length) return [];
  const list = JSON.stringify(keys.slice(0, MAX_TARGETS));
  return [
    db.prepare(
      "INSERT OR IGNORE INTO removal_targets (request_id, image_key, print, created_at) " +
        "SELECT ?1, value, (SELECT p.sealed FROM image_prints p WHERE p.image_key = value), ?3 FROM json_each(?2)",
    ).bind(requestId, list, now),
    // Library GIFs and old pictures may never have been queued, and one that
    // failed while the picture service was down gets new tries.
    db.prepare(
      "INSERT OR IGNORE INTO print_queue (image_key) SELECT value FROM json_each(?) " +
        "WHERE NOT EXISTS (SELECT 1 FROM image_prints p WHERE p.image_key = value AND p.state <> 'failed')",
    ).bind(list),
  ];
}

// Stop serving pictures without deleting them. `revoked` marks only the ones
// this request stopped, so putting back never lifts somebody else's block.
export function revokeStatements(db, table, requestId, keys, now) {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  // A copy somebody just kept or removed stays as they left it.
  const undecided = table === "removal_suspects" ? "AND state = 'open' " : "";
  return [
    db.prepare(
      `UPDATE ${table} SET revoked = 1 WHERE request_id = ?1 AND image_key IN ${LISTED} ${undecided}` +
        "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = image_key)",
    ).bind(requestId, list),
    db.prepare(
      "INSERT OR IGNORE INTO revoked_attachment_hashes (hash, revoked_at) " +
        `SELECT image_key, ?3 FROM ${table} WHERE request_id = ?1 AND revoked = 1 AND image_key IN ${LISTED}`,
    ).bind(requestId, list, now),
  ];
}

// Put back the pictures this request's clock stopped. If another request's
// clock still wants one down, the block is handed to that request instead.
export function unrevokeStatements(db, table, requestId, keys) {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  const ours = `(SELECT o.image_key FROM ${table} o WHERE o.request_id = ?1 AND o.revoked = 1 AND o.image_key IN ${LISTED})`;
  const waiting = "request_id <> ?1 AND request_id IN (SELECT id FROM ncii_requests WHERE status = 'open' AND held_at IS NOT NULL)";
  const elsewhere = (other) => `NOT EXISTS (SELECT 1 FROM ${other} x WHERE x.image_key = hash AND x.request_id <> ?1 AND x.revoked = 1)`;
  return [
    db.prepare(`UPDATE removal_targets SET revoked = 1 WHERE image_key IN ${ours} AND ${waiting}`),
    db.prepare(`UPDATE removal_suspects SET revoked = 1 WHERE image_key IN ${ours} AND verdict = 'copy' AND state = 'open' AND ${waiting}`),
    db.prepare(
      `DELETE FROM revoked_attachment_hashes WHERE hash IN ${ours} AND revoked_by IS NULL AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = revoked_attachment_hashes.hash) ` +
        `AND ${elsewhere("removal_targets")} AND ${elsewhere("removal_suspects")}`,
    ),
    db.prepare(`UPDATE ${table} SET revoked = 0 WHERE request_id = ?1 AND image_key IN ${LISTED}`),
  ].map((statement) => statement.bind(requestId, list));
}

const notHeldUser = (column) =>
  `NOT EXISTS (SELECT 1 FROM legal_holds h WHERE h.target_kind = 'user' AND h.target_id = ${column})`;

// Delete pictures everywhere and keep them from coming back. Rows under a
// legal hold stay in the database but are never served again.
export function deletePictureStatements(db, keys, requestId, actorId, now) {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  const listed = "(SELECT value FROM json_each(?))";
  const avatarOwners = keys.flatMap((key) => AVATAR_KEY.exec(key)?.[1] ?? []).map(Number);
  return [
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
export async function pruneOrphanPrints(env) {
  await forumDb(env).prepare(
    "DELETE FROM image_prints WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.hash = image_key) " +
      "AND NOT EXISTS (SELECT 1 FROM gifs g WHERE g.hash = image_key) AND NOT EXISTS (SELECT 1 FROM community_emoji e WHERE e.hash = image_key) " +
      "AND NOT EXISTS (SELECT 1 FROM dm_images i WHERE i.hash = image_key) " +
      "AND NOT (image_key LIKE 'avatar:%' AND EXISTS (SELECT 1 FROM users u WHERE u.id = CAST(substr(image_key, 8) AS INTEGER) " +
      "AND image_key = 'avatar:' || u.id || ':' || u.avatar_version))",
  ).run();
}
