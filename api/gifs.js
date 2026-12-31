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

// The GIF library (GIF, JPEG, PNG and WebP): members add a picture once, and
// everyone can put it on their posts.
//   GET  /api/gifs                       the newest approved ones
//   POST /api/gifs                       a form with a `gif` file, or the bare bytes
//   GET  /api/gifs/:id                   the picture itself; a still one until the flash check lets it move
//                                        (flash-checks.js). &raw=1: the untouched bytes, for staff
//   GET  /api/admin/gifs                 waiting pictures, oldest first
//   POST /api/admin/gifs/:id/approve | reject
//
// The same picture is kept once: adding one the library already has answers
// with that one. Staff uploads skip the queue. Where the bytes sit (D1 or R2)
// is up to gif-media.js.
import { isTakenDownHash } from "./attachments.js";
import { assertCanPublish, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.js";
import { sha256Hex } from "./core/crypto.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, isMultipartRequest, json, rateLimit, readLimitedBody, readUploadForm } from "./core/http.js";
import { assertPictureAllowed } from "./core/image-scan.js";
import {
  PRIVATE_PICTURE, cachedImageResponse, createAvatarVersion, imageDimensionsStatement, inspectImageUpload, sniffImageMime,
} from "./core/images.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { mediaBucket } from "./core/media-store.js";
import { isAdminOrOwner, isStaffViewer } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { flashNote, flashSql, mayMove, rawPicture, shownPicture, shownVersion } from "./flash-checks.js";
import { gifBytes, gifStoreStatements } from "./gif-media.js";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_BYTES + 512 * 1024;
const PAGE = 100;
const NOT_REVOKED = "NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = g.hash)";
const HAS_BYTES = "EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = g.id)";

// ---- looking ------------------------------------------------------------------

async function library(request, env) {
  const found = await rows(db(env).prepare(
    `SELECT g.id, g.mime, g.version, g.use_count, ${await flashSql(env, "g.hash")} AS flash FROM gifs g WHERE g.status = 'approved' AND ${HAS_BYTES} AND ${NOT_REVOKED} ` +
      `ORDER BY g.created_at DESC LIMIT ${PAGE}`,
  ));
  return json({ gifs: found.map((row) => ({
    id: row.id, url: `/api/gifs/${row.id}?v=${shownVersion(row.version, row.flash)}`, useCount: Number(row.use_count), flash: flashNote(row.flash, row.mime),
  })) });
}

async function picture(env, row, moves, cacheControl) {
  const bytes = await gifBytes(env, row.id);
  return bytes && shownPicture(bytes, row.mime, moves, cacheControl);
}

async function untouched(request, env, row) {
  const viewer = (await readSession(request, env))?.user;
  const bytes = row && viewer && isStaffViewer(viewer) ? await gifBytes(env, row.id) : null;
  return bytes && rawPicture(bytes);
}

// A waiting picture shows only to whoever added it, and to staff.
async function waitingPicture(request, env, row, moves) {
  const viewer = (await readSession(request, env))?.user;
  if (!viewer || (viewer.id !== Number(row.uploader_id) && !isStaffViewer(viewer))) return null;
  return picture(env, row, moves, PRIVATE_PICTURE);
}

async function serve(request, env, ctx, id) {
  const row = await db(env).prepare(
    `SELECT g.id, g.status, g.uploader_id, g.mime, g.version, ${await flashSql(env, "g.hash")} AS flash FROM gifs g WHERE g.id = ? AND (g.status <> 'approved' OR ${NOT_REVOKED})`,
  ).bind(id).first();
  let answer = null;
  // The row is checked on every request; only the bytes come from the cache.
  const url = new URL(request.url);
  const moves = mayMove(row?.flash, url);
  if (url.searchParams.get("raw") === "1") {
    answer = await untouched(request, env, row);
  } else if (row?.status === "approved") {
    answer = await cachedImageResponse(request, `/__edge-cache/gifs/${id}/${encodeURIComponent(row.version)}${moves ? "" : "/still"}`,
      () => picture(env, row, moves, "public, max-age=31536000, immutable"));
  } else if (row?.status === "pending") {
    answer = await waitingPicture(request, env, row, moves);
  }
  return answer ?? fail(404, "gif_not_found");
}

// ---- adding -------------------------------------------------------------------

async function readPicture(request) {
  let raw;
  if (isMultipartRequest(request)) {
    const file = (await readUploadForm(request, MAX_REQUEST_BYTES)).get("gif");
    if (!file || typeof file === "string") throw new HttpError(400, "attach an image file in the gif field.");
    raw = new Uint8Array(await file.arrayBuffer());
  } else {
    raw = await readLimitedBody(request, MAX_REQUEST_BYTES);
  }
  if (raw.length > MAX_BYTES) fail(413, "images_too_large");
  if (!sniffImageMime(raw)) throw new HttpError(400, "the gallery takes GIF, JPEG, PNG or WebP images.");
  // Hashed without its metadata, so two copies of one picture match.
  return (await inspectImageUpload(raw)) ?? fail(400, "image_unreadable");
}

// Bytes that live in R2 leave an empty chunk here. Without MEDIA the R2 table
// may not exist yet, so it isn't named.
const SIZE_IN_D1 = "(SELECT SUM(length(c.data)) FROM gif_chunks c WHERE c.gif_id = g.id)";
const storedSize = (env) => (mediaBucket(env)
  ? `CASE ${SIZE_IN_D1} WHEN 0 THEN (SELECT o.size FROM r2_gif_objects o WHERE o.gif_id = g.id) ELSE ${SIZE_IN_D1} END`
  : SIZE_IN_D1);

/** The library's copy of these exact bytes, or null. Old ones can miss their bytes: this upload brings them back. */
async function reuse(env, hash, bytes) {
  const known = await db(env).prepare(
    `SELECT g.id, ${storedSize(env)} AS size FROM gifs g ` +
      `WHERE g.hash = ? AND g.status = 'approved' AND ${NOT_REVOKED} LIMIT 1`,
  ).bind(hash).first();
  if (!known) return null;
  if (Number(known.size) === bytes.length) return json({ id: known.id, reuse: true });
  await db(env).batch([
    db(env).prepare("DELETE FROM gif_chunks WHERE gif_id = ?").bind(known.id),
    ...await gifStoreStatements(env, known.id, bytes, hash, true),
  ]);
  return json({ id: known.id, reuse: true, restored: true });
}

async function add(request, env) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await assertNotKidAccount(env, user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "image-upload", String(user.id));
  const image = await readPicture(request);
  const hash = await sha256Hex(image.bytes);
  await assertPictureAllowed(env, image, hash, { source: "gif", uploaderId: user.id });
  const known = await reuse(env, hash, image.bytes);
  if (known) return known;

  const id = crypto.randomUUID();
  // Staff skip the queue, except for a picture staff took down before. Nothing
  // is stored when the same picture was approved a moment ago.
  await db(env).batch([
    db(env).prepare(
      "INSERT INTO gifs (id, hash, uploader_id, mime, status, version, created_at) SELECT ?1, ?2, ?3, ?4, " +
        "CASE WHEN ?5 = 1 AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?2) THEN 'approved' ELSE 'pending' END, ?6, ?7 " +
        "WHERE NOT EXISTS (SELECT 1 FROM gifs WHERE hash = ?2 AND status = 'approved')",
    ).bind(id, hash, user.id, image.mime, isAdminOrOwner(user.role) ? 1 : 0, createAvatarVersion(), nowSeconds()),
    ...await gifStoreStatements(env, id, image.bytes, hash),
    imageDimensionsStatement(db(env), hash, image),
  ].filter(Boolean));
  const kept = await db(env).prepare("SELECT id, status FROM gifs WHERE id = ?1 OR (hash = ?2 AND status = 'approved') ORDER BY id = ?1 DESC LIMIT 1")
    .bind(id, hash).first();
  if (!kept) throw new Error("a library upload was not stored");
  if (kept.id !== id) return json({ id: kept.id, reuse: true });
  return json({ id, reuse: false, ...(kept.status === "approved" ? { approved: true } : {}) }, 201);
}

// ---- the staff queue -------------------------------------------------------------

async function queue(request, env) {
  await requireStaff(request, env, false);
  const waiting = await rows(db(env).prepare(
    `SELECT g.id, g.created_at, u.username, ${await flashSql(env, "g.hash")} AS flash FROM gifs g LEFT JOIN users u ON u.id = g.uploader_id ` +
      `WHERE g.status = 'pending' AND ${HAS_BYTES} ORDER BY g.created_at ASC LIMIT ${PAGE}`,
  ));
  return json({
    gifs: waiting.map((row) => ({
      id: row.id, uploader: row.username || "removed", createdAt: isoTime(row.created_at), previewUrl: `/api/gifs/${row.id}`, flash: row.flash,
    })),
  });
}

async function startJudging(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
}

// Two members can have added the same picture. The library keeps one: when it
// is in there already, this copy goes and the answer names the other.
async function approve(request, env, ctx, id) {
  await startJudging(request, env);
  const row = await db(env).prepare("SELECT hash FROM gifs WHERE id = ?").bind(id).first();
  if (!row) fail(404, "gif_not_found");
  if (await isTakenDownHash(env, row.hash)) fail(409, "image_blocked");
  const [approved, , , kept] = await db(env).batch([
    db(env).prepare(
      "UPDATE gifs SET status = 'approved' WHERE id = ?1 AND status = 'pending' " +
        "AND NOT EXISTS (SELECT 1 FROM gifs twin WHERE twin.hash = ?2 AND twin.status = 'approved')",
    ).bind(id, row.hash),
    db(env).prepare("DELETE FROM revoked_attachment_hashes WHERE hash = ?2 AND EXISTS (SELECT 1 FROM gifs WHERE id = ?1)").bind(id, row.hash),
    db(env).prepare("DELETE FROM gifs WHERE id = ? AND status = 'pending'").bind(id),
    db(env).prepare("SELECT id FROM gifs WHERE hash = ? AND status = 'approved'").bind(row.hash),
  ]);
  const found = kept.results[0] ?? fail(404, "gif_not_found");
  return json({ approved: true, id: found.id, ...(wroteRow(approved) ? {} : { merged: true }) });
}

async function reject(request, env, ctx, id) {
  await startJudging(request, env);
  const gone = await db(env).prepare("DELETE FROM gifs WHERE id = ? AND status = 'pending'").bind(id).run();
  if (!wroteRow(gone)) fail(404, "gif_not_found");
  return json({ rejected: true, id });
}

export const handleGifRoutes = routesFrom([
  { path: /^\/api\/gifs$/, GET: library, POST: add },
  { path: /^\/api\/gifs\/([0-9a-f-]{36})$/, GET: serve, strict: true },
  { path: /^\/api\/admin\/gifs$/, GET: queue },
  { path: /^\/api\/admin\/gifs\/([0-9a-f-]{36})\/approve$/, POST: approve },
  { path: /^\/api\/admin\/gifs\/([0-9a-f-]{36})\/reject$/, POST: reject },
]);
