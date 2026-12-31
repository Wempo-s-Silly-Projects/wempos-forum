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

// Community emoji: members add a small picture under a :name:, staff approve
// it, and then anyone can use it in posts and replies.
//   GET    /api/emoji                      every approved one: name and picture
//   POST   /api/emoji                      a form with `name` and an `image` file
//   GET    /api/emoji/mine                 your own, waiting ones too
//   GET    /api/emoji/i/:id                the picture itself; a still one until the flash check lets it
//                                          move (flash-checks.js). &raw=1: the untouched bytes, for staff
//   DELETE /api/emoji/:id                  your own while it waits, or (staff) any
//   GET    /api/admin/emoji                waiting ones, oldest first
//   POST   /api/admin/emoji/:id/approve | reject
//
// They are tiny, so the bytes sit in the row. PNG, WebP and GIF only: an SVG
// could carry markup.
import { shortcodePicture } from "../public/js/shared/shortcodes.js";
import { isTakenDownHash } from "./attachments.js";
import { actAsStaff, assertCanPublish, assertNotBanned, readSession, requireSignedInRead, requireStaff, requireUser } from "./core/auth.js";
import { sha256Hex } from "./core/crypto.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { fail, isMultipartRequest, json, rateLimit, readUploadForm } from "./core/http.js";
import { assertPictureAllowed } from "./core/image-scan.js";
import { PRIVATE_PICTURE, blobToUint8Array, cachedImageResponse, createAvatarVersion, inspectImageUpload } from "./core/images.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { isAdminOrOwner, isStaffViewer } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { startMemberWrite } from "./core/writers.js";
import { flashNote, flashSql, mayMove, rawPicture, shownPicture, shownVersion } from "./flash-checks.js";

const MAX_BYTES = 128 * 1024;
const MAX_REQUEST_BYTES = MAX_BYTES + 16 * 1024;
const MAX_SIDE = 256;
const MAX_WAITING = 5;
// The list is read on every visit, so it stays small.
const MAX_EMOJI = 1000;
const NAME = /^[a-z0-9_]{2,32}$/;
const TYPES = new Set(["image/png", "image/webp", "image/gif"]);

const pictureUrl = (row) => `/api/emoji/i/${row.id}?v=${encodeURIComponent(shownVersion(row.version, row.flash))}`;
const flashOf = (env) => flashSql(env, "community_emoji.hash");

// A picture staff took down, or one under a take-down request, stays down here too.
const NOT_SHUT_OUT_SQL = "NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = community_emoji.hash) " +
  "AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = community_emoji.hash)";

// ---- looking ------------------------------------------------------------------

async function approvedOnes(request, env) {
  const found = await rows(db(env).prepare(
    `SELECT id, name, mime, version, ${await flashOf(env)} AS flash FROM community_emoji WHERE status = 'approved' AND ${NOT_SHUT_OUT_SQL} ORDER BY name LIMIT ${MAX_EMOJI}`,
  ));
  return json({ emoji: found.map((row) => ({ name: row.name, url: pictureUrl(row), flash: flashNote(row.flash, row.mime) })) }, 200, { "Cache-Control": "public, max-age=300" });
}

async function mine(request, env) {
  const { user } = await requireSignedInRead(request, env);
  const found = await rows(db(env).prepare(
    `SELECT id, name, status, mime, version, created_at, ${await flashOf(env)} AS flash FROM community_emoji WHERE uploader_id = ? ORDER BY created_at DESC LIMIT 200`,
  ).bind(user.id));
  return json({
    emoji: found.map((row) => ({
      id: row.id, name: row.name, status: row.status, url: pictureUrl(row), createdAt: isoTime(row.created_at), flash: flashNote(row.flash, row.mime),
    })),
  });
}

async function picture(env, row, moves, cacheControl) {
  const stored = await db(env).prepare("SELECT data FROM community_emoji WHERE id = ?").bind(row.id).first();
  return stored && shownPicture(blobToUint8Array(stored.data), row.mime, moves, cacheControl);
}

async function untouched(request, env, row) {
  const viewer = (await readSession(request, env))?.user;
  if (!row || !viewer || !isStaffViewer(viewer)) return null;
  const { data } = await db(env).prepare("SELECT data FROM community_emoji WHERE id = ?").bind(row.id).first() ?? {};
  return data ? rawPicture(blobToUint8Array(data)) : null;
}

async function serve(request, env, ctx, id) {
  // Whatever its status: a legal hold keeps the row of a removed picture, but nobody gets to see it.
  const row = await db(env).prepare(`SELECT id, status, uploader_id, mime, version, ${await flashOf(env)} AS flash FROM community_emoji WHERE id = ? AND ${NOT_SHUT_OUT_SQL}`).bind(Number(id)).first();
  let answer = null;
  // The row is checked on every request; only the bytes come from the cache.
  const url = new URL(request.url);
  const moves = mayMove(row?.flash, url);
  if (url.searchParams.get("raw") === "1") {
    answer = await untouched(request, env, row);
  } else if (row?.status === "approved") {
    answer = await cachedImageResponse(request, `${pictureUrl(row)}${moves ? "" : "&still=1"}`, () => picture(env, row, moves, "public, max-age=31536000, immutable"));
  } else if (row) {
    // A waiting one shows only to whoever added it, and to staff.
    const viewer = (await readSession(request, env))?.user;
    const allowed = viewer && (viewer.id === Number(row.uploader_id) || isStaffViewer(viewer));
    answer = allowed ? await picture(env, row, moves, PRIVATE_PICTURE) : null;
  }
  return answer ?? fail(404, "emoji_not_found");
}

// ---- adding -------------------------------------------------------------------

function readName(value) {
  // People type the colons too.
  const name = typeof value === "string" ? value.trim().toLowerCase().replace(/^:|:$/g, "") : "";
  if (!NAME.test(name)) fail(400, "emoji_name_invalid");
  if (shortcodePicture(name)) fail(400, "emoji_name_taken");
  return name;
}

async function readPicture(file) {
  const raw = new Uint8Array(await file.arrayBuffer());
  if (raw.length > MAX_BYTES) fail(413, "emoji_too_large");
  const image = await inspectImageUpload(raw);
  if (!image || !TYPES.has(image.mime)) fail(400, "emoji_type");
  if (!image.width || !image.height || image.width > MAX_SIDE || image.height > MAX_SIDE) fail(400, "emoji_too_wide");
  return image;
}

async function store(env, user, name, image, hash) {
  const isStaff = isAdminOrOwner(user.role);
  const now = nowSeconds();
  try {
    return await db(env).prepare(
      "INSERT INTO community_emoji (name, uploader_id, mime, data, hash, status, version, created_at, decided_by, decided_at) " +
        "SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE (SELECT COUNT(*) FROM community_emoji) < ?11 AND (?6 = 'approved' OR " +
        "(SELECT COUNT(*) FROM community_emoji WHERE uploader_id = ?2 AND status = 'pending') < ?12) RETURNING id, name, status, version",
    ).bind(
      name, user.id, image.mime, image.bytes, hash, isStaff ? "approved" : "pending", createAvatarVersion(), now,
      isStaff ? user.id : null, isStaff ? now : null, MAX_EMOJI, MAX_WAITING,
    ).first();
  } catch (error) {
    if (/UNIQUE/i.test(String(error?.message))) fail(409, "emoji_name_taken");
    throw error;
  }
}

async function add(request, env) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await assertNotKidAccount(env, user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "image-upload", String(user.id));
  if (!isMultipartRequest(request)) fail(400, "upload_unreadable");
  const form = await readUploadForm(request, MAX_REQUEST_BYTES);
  const file = form.get("image");
  if (!file || typeof file === "string") fail(400, "upload_unreadable");
  const name = readName(form.get("name"));
  const image = await readPicture(file);
  const hash = await sha256Hex(image.bytes);
  await assertPictureAllowed(env, image, hash, { source: "emoji", uploaderId: user.id });
  const stored = await store(env, user, name, image, hash);
  if (stored) return json({ id: stored.id, name, status: stored.status, url: pictureUrl(stored) }, 201);
  // One of the two limits said no.
  const all = await db(env).prepare("SELECT COUNT(*) AS n FROM community_emoji").first();
  return Number(all.n) >= MAX_EMOJI ? fail(409, "emoji_list_full") : fail(429, "emoji_pending_full");
}

// ---- taking away, and the staff queue -------------------------------------------------

async function remove(request, env, ctx, id) {
  const user = await startMemberWrite(request, env, "emoji:");
  const own = await db(env).prepare("DELETE FROM community_emoji WHERE id = ? AND uploader_id = ? AND status = 'pending'").bind(Number(id), user.id).run();
  if (!wroteRow(own)) {
    if (!isAdminOrOwner(user.role)) fail(404, "emoji_not_found");
    actAsStaff(request, user);
    // Posts that used it show the :name: again.
    const gone = await db(env).prepare("DELETE FROM community_emoji WHERE id = ?").bind(Number(id)).run();
    if (!wroteRow(gone)) fail(404, "emoji_not_found");
  }
  return json({ deleted: true, id: Number(id) });
}

async function queue(request, env) {
  await requireStaff(request, env, false);
  const waiting = await rows(db(env).prepare(
    `SELECT e.id, e.name, e.version, e.created_at, u.username, ${await flashSql(env, "e.hash")} AS flash FROM community_emoji e LEFT JOIN users u ON u.id = e.uploader_id ` +
      "WHERE e.status = 'pending' ORDER BY e.created_at ASC LIMIT 100",
  ));
  return json({
    emoji: waiting.map((row) => ({
      id: row.id, name: row.name, uploader: row.username || "removed", createdAt: isoTime(row.created_at), previewUrl: pictureUrl(row), flash: row.flash,
    })),
  });
}

async function startJudging(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  return user;
}

async function approve(request, env, ctx, id) {
  const user = await startJudging(request, env);
  const row = await db(env).prepare("SELECT hash FROM community_emoji WHERE id = ? AND status = 'pending'").bind(Number(id)).first();
  if (!row) fail(404, "emoji_not_found");
  if (await isTakenDownHash(env, row.hash)) fail(409, "image_blocked");
  const approved = await db(env).prepare("UPDATE community_emoji SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
    .bind(user.id, nowSeconds(), Number(id)).run();
  if (!wroteRow(approved)) fail(404, "emoji_not_found");
  return json({ approved: true, id: Number(id) });
}

async function reject(request, env, ctx, id) {
  await startJudging(request, env);
  // The name is free again after this.
  const gone = await db(env).prepare("DELETE FROM community_emoji WHERE id = ? AND status = 'pending'").bind(Number(id)).run();
  if (!wroteRow(gone)) fail(404, "emoji_not_found");
  return json({ rejected: true, id: Number(id) });
}

export const handleCommunityEmojiRoutes = routesFrom([
  { path: /^\/api\/emoji$/, GET: approvedOnes, POST: add },
  { path: /^\/api\/emoji\/mine$/, GET: mine },
  { path: /^\/api\/emoji\/i\/(\d{1,12})$/, GET: serve, strict: true },
  { path: /^\/api\/emoji\/(\d{1,12})$/, DELETE: remove, strict: true },
  { path: /^\/api\/admin\/emoji$/, GET: queue },
  { path: /^\/api\/admin\/emoji\/(\d{1,12})\/approve$/, POST: approve, strict: true },
  { path: /^\/api\/admin\/emoji\/(\d{1,12})\/reject$/, POST: reject, strict: true },
]);
