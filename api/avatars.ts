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

// v4.0 plan 3, Task 2: the avatar topic module — one lifecycle, one file.
// Intake lives here (upload + limits, from profiles.mjs), serving lives here
// (handleAvatarReadRoute), and the moderation queue lives
// here (queue + resolve + approve/reject routes, from moderation.mjs). All
// bodies moved verbatim; sources re-import through this module.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertCanPublish, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.ts";
import { assertNotKidAccount } from "./core/kid-limits.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { nowSeconds, sha256Hex, hex } from "./core/crypto.ts";
import { HttpError, isMultipartRequest, json, rateLimit, readJson, readLimitedBody, requireMutationApplied } from "./core/http.ts";
import { isNciiBlockedHash } from "./core/blocked-pictures.ts";
import { isRemovedUpload, REMOVED_IMAGE_MESSAGE } from "./core/removed-images.ts";
import { assertUploadScanned } from "./core/image-scan.ts";
import { wroteRow } from "./core/write-result.ts";
import {
  cachedImageResponse, createAvatarVersion, imageResponse, inspectImageUpload, sniffImageMime,
} from "./core/images.ts";
import {
  avatarLedgerStatement, fetchAvatarBytes, placeAvatarUpload,
} from "./avatar-media.ts";

export const MAX_AVATAR_BYTES = 1024 * 1024;
export const MAX_AVATAR_REQUEST_BYTES = MAX_AVATAR_BYTES + 64 * 1024;

// Avatar serving (moved here from the session group — registered on the
// profiles route group, since avatars belong to profiles). Approved avatars
// serve to anyone with public cache headers. Whenever a pending upload exists
// (first-ever upload or a re-upload over an approved avatar), its bytes are
// visible to the account owner and to staff — reviewers must see
// the candidate even when an approved avatar is still serving publicly —
// uncacheable; everyone else sees the approved avatar or 404. The session is
// only consulted when a pending set exists, so guest 404s never read sessions.
async function handleAvatarReadRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const avatarMatch = path.match(/^\/api\/avatars\/([0-9]+)$/);
  if (avatarMatch) {
    if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
    const userId = Number(avatarMatch[1]);
    if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, "couldn't find that picture.");
    // Metadata first, without the blobs: D1 returns a BLOB as an array of
    // numbers, which is CPU-heavy to build, so bytes are read only when they
    // are about to be served (and approved ones come from the edge cache).
    const row = await db.prepare(
      "SELECT avatar_mime, avatar_version, avatar_data IS NOT NULL AND NOT EXISTS (" +
      "SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = 'avatar:' || users.id || ':' || users.avatar_version) AS has_avatar, " +
      "pending_avatar_mime, pending_avatar_data IS NOT NULL AS has_pending FROM users WHERE id = ? LIMIT 1",
    ).bind(userId).first();
    if (!row) throw new HttpError(404, "couldn't find that picture.");

    if (row.pending_avatar_mime && row.has_pending) {
      const session = await readSession(request, env);
      const viewer = session && session.user;
      const isStaff = viewer && (viewer.role === "owner" || viewer.role === "admin");
      if (viewer && (viewer.id === userId || isStaff)) {
        // Bytes come from fetchAvatarBytes only (D1 or R2, per MEDIA_STEP).
        const pending = await fetchAvatarBytes(env, userId, "pending", row.pending_avatar_version);
        const response = pending ? imageResponse(pending, row.pending_avatar_mime, "no-store") : null;
        if (response) return response;
      }
    }

    if (row.avatar_mime && row.has_avatar) {
      const response = await cachedImageResponse(
        request, `/__edge-cache/avatars/${userId}/${encodeURIComponent(String(row.avatar_version || "none"))}/${encodeURIComponent(String(row.avatar_mime))}`,
        async () => {
          const approved = await fetchAvatarBytes(env, userId, "approved", row.avatar_version);
          return approved ? imageResponse(approved, row.avatar_mime, "public, max-age=3600") : null;
        },
      );
      if (response) {
        // The page links "/api/avatars/<id>?v=<version>" and every upload mints
        // a new version, so a request that names the CURRENT version can be
        // kept for good (site health 2026-12-17: returning visitors refetched
        // every avatar hourly). No ?v= or an old one keeps the 1 h cache.
        if (row.avatar_version && url.searchParams.get("v") === String(row.avatar_version)) {
          const kept = new Response(response.body, response);
          kept.headers.set("Cache-Control", "public, max-age=31536000, immutable");
          return kept;
        }
        return response;
      }
    }

    throw new HttpError(404, "couldn't find that picture.");
  }
  return null;
}

async function handleAvatarUploadRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/me/avatar" && method === "POST") {
    const session = await requireUser(request, env);
    await assertCanPublish(env, session.user.id);
    await assertNotKidAccount(env, session.user.id);
    await rateLimit(request, env, "avatar-upload", String(session.user.id));
    if (!isMultipartRequest(request)) {
      throw new HttpError(415, "upload a JPEG, PNG or WebP image.");
    }
    const bufferedBody = await readLimitedBody(request, MAX_AVATAR_REQUEST_BYTES);
    let form;
    try {
      form = await new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: bufferedBody,
      }).formData();
    } catch {
      throw new HttpError(400, "couldn't read that image upload.");
    }
    const file = form.get("avatar");
    if (!(file instanceof File) || file.size < 1) throw new HttpError(400, "pick an image to upload!");
    if (file.size > MAX_AVATAR_BYTES) throw new HttpError(413, "profile pictures have to be 1 MiB or smaller.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffImageMime(bytes);
    if (!mime) throw new HttpError(415, "only JPEG, PNG and WebP images work here.");
    // Polyglot/metadata defense (mirrors attachment + gallery intake): strip
    // text-carrying segments and appended payloads before anything is stored.
    const inspected = await inspectImageUpload(bytes);
    if (!inspected) {
      throw new HttpError(400, "couldn't read that image. try saving it again and re-uploading?");
    }
    if (await isRemovedUpload(db, inspected)) throw new HttpError(400, REMOVED_IMAGE_MESSAGE);
    await assertUploadScanned(env, inspected, { source: "avatar", uploaderId: Number(session.user.id) });
    const clean = inspected.bytes;
    if (await isNciiBlockedHash(db, hex(new Uint8Array(await crypto.subtle.digest("SHA-256", clean))))) throw new HttpError(400, "this image can't be posted here.");
    const updatedAt = nowSeconds();
    const avatarVersion = createAvatarVersion();
    // Uploads land in the pending mirror set: any previously approved
    // avatar keeps serving publicly until an admin approves this upload.
    // Re-uploading while pending replaces the pending bytes in place. The
    // schema CHECKs keep avatar_status='pending' and the pending set all-or-
    // nothing within this single statement's write.
    // Admins and the owner skip the queue: their upload is written straight
    // into the approved set (and any stale pending set is cleared) in the
    // same single statement, so the mirror-set CHECKs still hold.
    const autoApprove = isAdminOrOwner(session.user.role);
    const banGuard = "WHERE id = ? AND NOT EXISTS (" +
      "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
      "AND (expires_at IS NULL OR expires_at > ?))";
    // R2 (MEDIA_STEP 2+, api/avatar-media.ts): the object is put and verified
    // first; at step 4 D1 keeps only the zero-length marker X''. The ledger
    // row rides the same batch, after the UPDATE, and lands only if the row
    // now names this version. The users trigger from 0145 drops ledger rows
    // of versions this UPDATE replaced.
    const userId = Number(session.user.id);
    const plan = await placeAvatarUpload(env, userId, avatarVersion, clean);
    const dataSql = plan.d1Bytes ? "?" : "X''";
    const dataBinds = plan.d1Bytes ? [plan.d1Bytes] : [];
    const update = db.prepare(autoApprove
      ? "UPDATE users SET avatar_mime = ?, avatar_data = " + dataSql + ", " +
        "avatar_updated_at = ?, avatar_version = ?, " +
        "pending_avatar_mime = NULL, pending_avatar_data = NULL, " +
        "pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
        "avatar_status = 'approved' " + banGuard
      : "UPDATE users SET pending_avatar_mime = ?, pending_avatar_data = " + dataSql + ", " +
        "pending_avatar_updated_at = ?, pending_avatar_version = ?, avatar_status = 'pending' " + banGuard,
    ).bind(mime, ...dataBinds, updatedAt, avatarVersion, userId, userId, nowSeconds());
    const [result] = await db.batch(plan.ledger
      ? [update, avatarLedgerStatement(db, userId, avatarVersion, plan.ledger)]
      : [update]);
    requireMutationApplied(result);
    return json({
      avatarUrl: "/api/avatars/" + session.user.id + "?v=" + avatarVersion,
      avatarStatus: autoApprove ? "approved" : "pending",
    });
  }
  return null;
}

// Pending avatar moderation queue: oldest uploads first, capped at 100.
async function handleAvatarQueueRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/avatars" && method === "GET") {
    await requireStaff(request, env, false);
    const result = await db.prepare(
      "SELECT id, username, pending_avatar_updated_at, pending_avatar_version " +
        "FROM users WHERE avatar_status = 'pending' " +
        "ORDER BY pending_avatar_updated_at ASC LIMIT 100",
    ).bind().all();
    return json({
      avatars: (result.results || []).map((row) => ({
        userId: Number(row.id),
        username: row.username,
        avatarUrl: "/api/avatars/" + row.id + "?v=" + row.pending_avatar_version,
        // CAS token (review finding): approves must match the exact version
        // queued — a replacement upload while the desk page sat open can no
        // longer slip the OLD review onto the NEW upload.
        pendingVersion: row.pending_avatar_version,
        uploadedAt: new Date(Number(row.pending_avatar_updated_at) * 1000).toISOString(),
      })),
    });
  }
  return null;
}

const AVATAR_CHANGED = "That avatar changed since it was reviewed — reload the desk and review the current upload.";

export async function resolveAvatarPending(
  env: Env, db: ForumDb, userId: number, approve: boolean, pendingVersion: string | null = null,
): Promise<void> {
  if (approve) {
    // Users rows hold no image hash, so the waiting bytes are only read and
    // hashed when there is a take-it-down list to compare them with.
    const waiting = await db.prepare(
      "SELECT pending_avatar_version AS version FROM users WHERE id = ? AND avatar_status = 'pending' " +
        "AND EXISTS (SELECT 1 FROM ncii_hashes)",
    ).bind(userId).first();
    if (waiting) {
      // Bytes that can't be read can't be compared, so nothing is approved.
      const bytes = await fetchAvatarBytes(env, userId, "pending", waiting.version);
      if (!bytes) throw new HttpError(503, "couldn't load that picture just now, so it's still waiting. try again in a minute.");
      if (await isNciiBlockedHash(db, await sha256Hex(bytes))) throw new HttpError(409, REMOVED_IMAGE_MESSAGE);
    }
    // Copy the pending set into the approved set and clear pending in one
    // statement — SQLite evaluates every RHS against the pre-update row, so
    // the mirror-set CHECKs hold. The avatar_status guard makes the update
    // idempotency-safe: 0 changes means nothing was awaiting review.
    // pendingVersion (review finding): the desk's queue read supplies the
    // version it reviewed; an approve only lands when the member has not
    // replaced the pending upload since (each upload bumps
    // pending_avatar_version). A stale desk page 409s instead of approving
    // whatever the member swapped in.
    // The version is required: an approve that names no reviewed version is
    // refused like a stale one, never applied to whatever is pending now.
    if (pendingVersion === null || pendingVersion === undefined || pendingVersion === "") {
      throw new HttpError(409, AVATAR_CHANGED);
    }
    const result = await db.prepare(
      "UPDATE users SET " +
        "avatar_mime = pending_avatar_mime, avatar_data = pending_avatar_data, " +
        "avatar_updated_at = pending_avatar_updated_at, avatar_version = pending_avatar_version, " +
        "pending_avatar_mime = NULL, pending_avatar_data = NULL, " +
        "pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
        "avatar_status = 'approved' " +
        "WHERE id = ? AND avatar_status = 'pending' AND pending_avatar_version = ?",
    ).bind(userId, pendingVersion).run();
    if (!wroteRow(result)) throw new HttpError(409, AVATAR_CHANGED);
    return;
  }
  // Reject: clear the pending set. An already-approved avatar reappears for
  // public serving; a first-upload has nothing left, so status returns to
  // the never-uploaded NULL. One statement with a CASE (documented choice
  // over a two-statement batch) keeps the guard and the transition atomic.
  const result = await db.prepare(
    "UPDATE users SET " +
      "pending_avatar_mime = NULL, pending_avatar_data = NULL, " +
      "pending_avatar_updated_at = NULL, pending_avatar_version = NULL, " +
      "avatar_status = CASE WHEN avatar_mime IS NOT NULL THEN 'approved' ELSE NULL END " +
      "WHERE id = ? AND avatar_status = 'pending'",
  ).bind(userId).run();
  if (!wroteRow(result)) {
    throw new HttpError(409, "that avatar isn't waiting for review.");
  }
}

async function handleAvatarModerationRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/admin\/avatars\/([0-9]+)\/(approve|reject)$/);
  if (!match || method !== "POST") return null;

  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  const userId = Number(match[1]);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    throw new HttpError(404, "couldn't find that member.");
  }
  const db = forumDb(env);
  const target = await db.prepare(
    "SELECT id FROM users WHERE id = ? LIMIT 1",
  ).bind(userId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");

  // Approves carry the desk's reviewed-version token (the queue payload's
  // pendingVersion, round-tripped by the client); rejects don't need it —
  // clearing the pending set is safe under any replacement timing.
  let pendingVersion = null;
  let body;
  try {
    body = await readJson(request);
  } catch {
    body = {};
  }
  if (match[2] === "approve" && typeof body.pendingVersion === "string" && body.pendingVersion) {
    pendingVersion = body.pendingVersion;
  }
  if (match[2] === "approve") {
    // The picture may have been removed on request while this waited.
    const waiting = await db.prepare("SELECT pending_avatar_data AS bytes FROM users WHERE id = ? LIMIT 1").bind(userId).first();
    const digest = waiting?.bytes ? await crypto.subtle.digest("SHA-256", blobToUint8Array(waiting.bytes)) : null;
    if (digest && await isNciiBlockedHash(db, hex(new Uint8Array(digest)))) throw new HttpError(409, "this image was removed on request, so it can't be approved. reject it instead.");
  }
  await resolveAvatarPending(env, db, userId, match[2] === "approve", pendingVersion);
  return json({ ok: true });
}

export {
  handleAvatarModerationRoute,
  handleAvatarQueueRoute,
  handleAvatarReadRoute,
  handleAvatarUploadRoute,
};
