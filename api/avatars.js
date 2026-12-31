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

// Profile pictures: serving, uploading, and the admin review queue. A member's
// upload waits in the pending_* columns until an admin approves it; only the
// uploader and admins see a pending picture. Admins and the owner skip review.
import { isTakenDownHash } from "./attachments.js";
import { avatarLedgerStatement, fetchAvatarBytes, placeAvatarUpload } from "./avatar-media.js";
import { assertCanPublish, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.js";
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { fail, isMultipartRequest, json, rateLimit, readJson, readLimitedBody, requireRowChanged } from "./core/http.js";
import { assertPictureAllowed } from "./core/image-scan.js";
import { PRIVATE_PICTURE, cachedImageResponse, createAvatarVersion, inspectImageUpload, sniffImageMime } from "./core/images.js";
import { NOT_KID_SQL, assertNotKidAccount } from "./core/kid-limits.js";
import { isAdminOrOwner, isStaffViewer } from "./core/roles.js";
import { flashSql, mayMove, rawPicture, shownPicture } from "./flash-checks.js";

export const MAX_AVATAR_BYTES = 1024 * 1024;
export const MAX_AVATAR_REQUEST_BYTES = MAX_AVATAR_BYTES + 64 * 1024;

const NOT_FOUND = "couldn't find that picture.";
const avatarUrl = (userId, version) => "/api/avatars/" + userId + "?v=" + version;

/** The pending picture, for its uploader and admins only; null for everyone else. */
async function pendingAvatar(request, env, url, userId, row) {
  if (!row.pending_avatar_mime || !row.has_pending) return null;
  const viewer = (await readSession(request, env))?.user;
  const isStaff = viewer && (viewer.role === "owner" || viewer.role === "admin");
  if (!viewer || (viewer.id !== userId && !isStaff)) return null;
  const pending = await fetchAvatarBytes(env, userId, "pending", row.pending_avatar_version);
  return pending && shownPicture(pending, row.pending_avatar_mime, mayMove(row.pending_flash, url), PRIVATE_PICTURE);
}

async function approvedAvatar(request, env, url, userId, row) {
  if (!row.avatar_mime || !row.has_avatar) return null;
  const version = String(row.avatar_version || "none");
  const moves = mayMove(row.flash, url);
  const key = `/__edge-cache/avatars/${userId}/${encodeURIComponent(version)}/${encodeURIComponent(String(row.avatar_mime))}${moves ? "" : "/still"}`;
  const response = await cachedImageResponse(request, key, async () => {
    const approved = await fetchAvatarBytes(env, userId, "approved", row.avatar_version);
    return approved && shownPicture(approved, row.avatar_mime, moves);
  });
  if (!response) return null;
  // A URL that names the current version never changes, so it can live forever.
  // A still can start to move, so shownPicture() already gave it a short life.
  const names = row.avatar_version && url.searchParams.get("v") === String(row.avatar_version);
  if (names || !response.headers.get("Cache-Control").includes("immutable")) return response;
  const brief = new Response(response.body, response);
  brief.headers.set("Cache-Control", "public, max-age=3600");
  return brief;
}

// The bytes as they are, for the member and for the staff's flash check.
async function untouchedAvatar(request, env, userId, row) {
  const viewer = (await readSession(request, env))?.user;
  if (!viewer || (Number(viewer.id) !== userId && !isAdminOrOwner(viewer.role))) return null;
  const isPending = Boolean(row.pending_avatar_mime && row.has_pending);
  const bytes = await fetchAvatarBytes(env, userId, isPending ? "pending" : "approved", isPending ? row.pending_avatar_version : row.avatar_version);
  return bytes && rawPicture(bytes);
}

async function readAvatar(request, env, url, userId) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, NOT_FOUND);
  const row = await db(env).prepare(
    "SELECT avatar_mime, avatar_version, avatar_data IS NOT NULL AND NOT EXISTS (" +
    // Hidden by a removal request until somebody decides (api/removal-clock.js).
    "SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = 'avatar:' || users.id || ':' || users.avatar_version) AS has_avatar, " +
    `pending_avatar_mime, pending_avatar_version, pending_avatar_data IS NOT NULL AS has_pending, ${await flashSql(env, "'avatar:' || users.id || ':' || users.avatar_version")} AS flash, ` +
    `${await flashSql(env, "'avatar:' || users.id || ':' || users.pending_avatar_version")} AS pending_flash, NOT ${NOT_KID_SQL("users")} AS is_kid FROM users WHERE id = ? LIMIT 1`,
  ).bind(userId).first();
  if (!row) throw new HttpError(404, NOT_FOUND);
  // With no picture to serve, the answer is the same for everyone, so settle it
  // here, before looking at the viewer.
  const hasApproved = row.avatar_mime && Number(row.has_avatar) === 1;
  const hasPending = row.pending_avatar_mime && Number(row.has_pending) === 1;
  if (!hasApproved && !hasPending) throw new HttpError(404, NOT_FOUND);
  if (url.searchParams.get("raw") === "1") {
    const bytes = await untouchedAvatar(request, env, userId, row);
    if (!bytes) throw new HttpError(404, NOT_FOUND);
    return bytes;
  }
  // A kid account's picture is for the kid and staff only, never a shared copy.
  const forFew = Number(row.is_kid) === 1;
  if (forFew) {
    const viewer = (await readSession(request, env))?.user;
    if (!viewer || (Number(viewer.id) !== userId && !isStaffViewer(viewer))) throw new HttpError(404, NOT_FOUND);
  }
  const response = await pendingAvatar(request, env, url, userId, row) ?? await approvedAvatar(request, env, url, userId, row);
  if (response && !forFew) return response;
  if (response) {
    const own = new Response(response.body, response);
    own.headers.set("Cache-Control", PRIVATE_PICTURE);
    return own;
  }
  throw new HttpError(404, NOT_FOUND);
}

/** The uploaded file's bytes, after the size and form checks. */
async function readUploadedFile(request) {
  if (!isMultipartRequest(request)) throw new HttpError(415, "upload a JPEG, PNG or WebP image.");
  const body = await readLimitedBody(request, MAX_AVATAR_REQUEST_BYTES);
  let form;
  try {
    form = await new Request(request.url, { method: "POST", headers: request.headers, body }).formData();
  } catch {
    throw new HttpError(400, "couldn't read that image upload.");
  }
  const file = form.get("avatar");
  if (!(file instanceof File) || file.size < 1) throw new HttpError(400, "pick an image to upload!");
  if (file.size > MAX_AVATAR_BYTES) throw new HttpError(413, "profile pictures have to be 1 MiB or smaller.");
  return new Uint8Array(await file.arrayBuffer());
}

const BAN_GUARD = "WHERE id = ? AND NOT EXISTS (" +
  "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
  "AND (expires_at IS NULL OR expires_at > ?))";

const approvedUploadSql = (data) => `UPDATE users SET avatar_mime = ?, avatar_data = ${data}, ` +
  "avatar_updated_at = ?, avatar_version = ?, " +
  "pending_avatar_mime = NULL, pending_avatar_data = NULL, " +
  "pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
  "avatar_status = 'approved' " + BAN_GUARD;

const pendingUploadSql = (data) => `UPDATE users SET pending_avatar_mime = ?, pending_avatar_data = ${data}, ` +
  "pending_avatar_updated_at = ?, pending_avatar_version = ?, avatar_status = 'pending' " + BAN_GUARD;

async function uploadAvatar(request, env) {
  const session = await requireUser(request, env);
  const userId = session.user.id;
  await assertCanPublish(env, userId);
  await assertNotKidAccount(env, userId);
  await rateLimit(request, env, "avatar-upload", String(userId));
  const bytes = await readUploadedFile(request);
  const mime = sniffImageMime(bytes);
  if (!mime) throw new HttpError(415, "only JPEG, PNG and WebP images work here.");
  const inspected = await inspectImageUpload(bytes);
  if (!inspected) throw new HttpError(400, "couldn't read that image. try saving it again and re-uploading?");
  await assertPictureAllowed(env, inspected, await sha256Hex(inspected.bytes), { source: "avatar", uploaderId: userId });
  const version = createAvatarVersion();
  const autoApprove = isAdminOrOwner(session.user.role);
  const { d1Bytes, ledger } = await placeAvatarUpload(env, userId, version, inspected.bytes);
  const [stored] = await db(env).batch([
    db(env).prepare((autoApprove ? approvedUploadSql : pendingUploadSql)(d1Bytes ? "?" : "X''"))
      .bind(mime, ...(d1Bytes ? [d1Bytes] : []), nowSeconds(), version, userId, userId, nowSeconds()),
    ...(ledger ? [avatarLedgerStatement(db(env), userId, version, ledger)] : []),
  ]);
  // Every allowed upload writes a new version, so no change here means banned.
  requireRowChanged(stored);
  return json({ avatarUrl: avatarUrl(userId, version), avatarStatus: autoApprove ? "approved" : "pending" });
}

async function listPendingAvatars(request, env) {
  await requireStaff(request, env, false);
  const result = await db(env).prepare(
    "SELECT id, username, pending_avatar_updated_at, pending_avatar_version, " +
      `${await flashSql(env, "'avatar:' || users.id || ':' || users.pending_avatar_version")} AS flash ` +
      "FROM users WHERE avatar_status = 'pending' " +
      "ORDER BY pending_avatar_updated_at ASC LIMIT 100",
  ).bind().all();
  return json({
    avatars: (result.results || []).map((row) => ({
      userId: Number(row.id),
      username: row.username,
      avatarUrl: avatarUrl(row.id, row.pending_avatar_version),
      pendingVersion: row.pending_avatar_version,
      flash: row.flash,
      uploadedAt: new Date(Number(row.pending_avatar_updated_at) * 1000).toISOString(),
    })),
  });
}

const APPROVE_SQL = "UPDATE users SET " +
  "avatar_mime = pending_avatar_mime, avatar_data = pending_avatar_data, " +
  "avatar_updated_at = pending_avatar_updated_at, avatar_version = pending_avatar_version, " +
  "pending_avatar_mime = NULL, pending_avatar_data = NULL, " +
  "pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
  "avatar_status = 'approved' " +
  "WHERE id = ? AND avatar_status = 'pending' AND pending_avatar_version = ?";

const REJECT_SQL = "UPDATE users SET " +
  "pending_avatar_mime = NULL, pending_avatar_data = NULL, " +
  "pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
  "avatar_status = CASE WHEN avatar_mime IS NOT NULL THEN 'approved' ELSE NULL END " +
  "WHERE id = ? AND avatar_status = 'pending'";

/**
 * Approves or rejects a pending picture. Approving takes the version that was
 * looked at and only lands while that upload is still the pending one, so an
 * admin never approves a picture they didn't see.
 */
async function resolveAvatarPending(database, userId, approve, pendingVersion) {
  const statement = approve
    ? database.prepare(APPROVE_SQL).bind(userId, pendingVersion)
    : database.prepare(REJECT_SQL).bind(userId);
  if (wroteRow(await statement.run())) return;
  throw new HttpError(409, approve
    ? "That avatar changed since it was reviewed — reload the desk and review the current upload."
    : "that avatar isn't waiting for review.");
}

// Members' rows hold no hash of their picture, so the waiting one is only read
// when there is a take-down list to compare it with.
async function assertNotTakenDown(env, userId) {
  const waiting = await db(env).prepare(
    "SELECT pending_avatar_version AS version FROM users WHERE id = ? AND avatar_status = 'pending' AND (EXISTS (SELECT 1 FROM ncii_hashes) OR EXISTS (SELECT 1 FROM revoked_attachment_hashes))",
  ).bind(userId).first();
  if (!waiting) return;
  const bytes = await fetchAvatarBytes(env, userId, "pending", waiting.version);
  // A picture that can't be compared isn't approved either.
  if (!bytes) throw new HttpError(503, "couldn't load that picture just now, so it's still waiting. try again in a minute.");
  if (await isTakenDownHash(env, await sha256Hex(bytes))) fail(409, "image_blocked");
}

async function moderateAvatar(request, env, userId, action) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, "couldn't find that member.");
  const target = await db(env).prepare("SELECT id FROM users WHERE id = ? LIMIT 1").bind(userId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  let body;
  try {
    body = await readJson(request);
  } catch {
    body = {}; // an empty body is fine for a rejection
  }
  const approve = action === "approve";
  const pendingVersion = typeof body?.pendingVersion === "string" ? body.pendingVersion : "";
  if (approve) await assertNotTakenDown(env, userId);
  await resolveAvatarPending(db(env), userId, approve, pendingVersion);
  return json({ ok: true });
}

/** GET /api/avatars/:id, POST /api/me/avatar, GET /api/admin/avatars, POST /api/admin/avatars/:id/(approve|reject). */
export function handleAvatarRoutes(request, env, url, path, method) {
  const read = path.match(/^\/api\/avatars\/([0-9]+)$/);
  if (read) {
    if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
    return readAvatar(request, env, url, Number(read[1]));
  }
  if (path === "/api/me/avatar" && method === "POST") return uploadAvatar(request, env);
  if (path === "/api/admin/avatars" && method === "GET") return listPendingAvatars(request, env);
  const moderate = path.match(/^\/api\/admin\/avatars\/([0-9]+)\/(approve|reject)$/);
  if (moderate && method === "POST") return moderateAvatar(request, env, Number(moderate[1]), moderate[2]);
  return null;
}
