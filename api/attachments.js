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

// Pictures on posts: showing them, and the staff queue for new ones.
//   GET  /api/attachments/:id?v=               the picture itself, for whoever can read its post; a still one
//                                              until the flash check lets it move (flash-checks.js). &raw=1:
//                                              the untouched bytes, for its uploader and staff
//   GET  /api/admin/attachments                waiting pictures, oldest first
//   POST /api/admin/attachments/:id/approve
//   POST /api/admin/attachments/:id/reject     also takes an approved one down
//
// The bytes sit in attachment_chunks, cut up because a D1 row holds 2 MB at
// most, or in R2 with an empty chunk here (docs/r2-migration.md): only
// attachmentBytes() reads them. A row without bytes of its own (a GIF from the library, or an old
// copy) shows the bytes of any approved picture with the same hash.
//
// A hash can be shut out in two ways: revoked_attachment_hashes (staff took
// it down; approving it again lifts that) and ncii_hashes (a TAKE IT DOWN
// request; nothing lifts that).
//
// A row can also be a Polytoria world (core/poly-world.js): the same queue and
// the same rules, but it goes out as a download.
import { attachmentBytes } from "./attachment-media.js";
import { assertNotBanned, readSession, requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json } from "./core/http.js";
import { CHUNK_BYTES, PRIVATE_PICTURE, cachedImageResponse, createAvatarVersion } from "./core/images.js";
import { mediaBucket } from "./core/media-store.js";
import { POLY_WORLD_MIME, mimeSql, polyWorldResponse } from "./core/poly-world.js";
import { isStaffViewer } from "./core/roles.js";
import { canViewPost, publicChainSql } from "./core/visibility.js";
import { attachmentKeySql, flashNote, flashSql, mayMove, rawPicture, shownPicture, shownVersion } from "./flash-checks.js";
import { gifBytes } from "./gif-media.js";
import { hasClockTables } from "./removal-clock.js";

const QUEUE_LIMIT = 100;
const FOREVER = "public, max-age=31536000, immutable";

// ---- which picture ----------------------------------------------------------------

/** Was this picture removed under a TAKE IT DOWN request, or hidden by one that waits for a decision? */
export async function isTakenDownHash(env, hash) {
  if (typeof hash !== "string" || !hash) return false;
  const hidden = await hasClockTables(env)
    ? "UNION ALL SELECT 1 FROM removal_targets WHERE image_key = ?1 AND revoked = 1 UNION ALL SELECT 1 FROM removal_suspects WHERE image_key = ?1 AND revoked = 1 "
    : "";
  return Boolean(await db(env).prepare(`SELECT 1 FROM ncii_hashes WHERE hash = ?1 ${hidden}LIMIT 1`).bind(hash).first());
}

/** An approved picture with these exact bytes: { from: "attachments" | "gifs", id, mime }, or null. */
export async function approvedCopyOf(env, hash) {
  if (!hash) return null;
  if (await db(env).prepare("SELECT 1 FROM revoked_attachment_hashes WHERE hash = ? LIMIT 1").bind(hash).first()) return null;
  const attachment = await db(env).prepare(
    `SELECT a.id, ${mimeSql("a")} AS mime FROM attachments a WHERE a.hash = ? AND a.status = 'approved' AND EXISTS ` +
      "(SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = a.id AND c.kind = 'approved') ORDER BY a.created_at ASC LIMIT 1",
  ).bind(hash).first();
  if (attachment) return { from: "attachments", ...attachment };
  const gif = await db(env).prepare("SELECT id, mime FROM gifs WHERE hash = ? AND status = 'approved' LIMIT 1").bind(hash).first();
  return gif ? { from: "gifs", ...gif } : null;
}

const fileResponse = ({ bytes, mime }, moves, cacheControl) =>
  (mime === POLY_WORLD_MIME ? polyWorldResponse(bytes, cacheControl) : shownPicture(bytes, mime, moves, cacheControl));

async function approvedFile(env, row) {
  const own = await attachmentBytes(env, row.id, "approved");
  if (own) return { bytes: own, mime: row.mime };
  const copy = await approvedCopyOf(env, row.hash);
  if (!copy) return null;
  const bytes = copy.from === "gifs" ? await gifBytes(env, copy.id) : await attachmentBytes(env, copy.id, "approved");
  return bytes && { bytes, mime: copy.mime };
}

// A waiting picture shows only to whoever uploaded it, and to staff.
const seesPending = (viewer, row) => Boolean(viewer) && (viewer.id === Number(row.created_by) || isStaffViewer(viewer));

async function pendingPicture(env, row, viewer, moves) {
  if (!seesPending(viewer, row)) return null;
  const bytes = await attachmentBytes(env, row.id, "pending");
  return bytes && fileResponse({ bytes, mime: row.mime }, moves, PRIVATE_PICTURE);
}

const NOT_TAKEN_DOWN_SQL = "NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = attachments.hash)";
const NOT_REVOKED_SQL = "NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = attachments.hash)";

// The edge cache keeps every picture as a public one. This one isn't.
function keptByNobody(picture) {
  const answer = new Response(picture.body, picture);
  answer.headers.set("Cache-Control", PRIVATE_PICTURE);
  return answer;
}

// For everybody who isn't simply reading an open post. A missing picture and
// one they may not see take the same steps and get the same answer.
async function guardedPicture(request, env, row, moves, approved) {
  const viewer = (await readSession(request, env))?.user ?? null;
  const post = row && row.author_id !== null ? row : null;
  const mayRead = await canViewPost(env, post, viewer);
  if (row?.status === "pending") return pendingPicture(env, row, viewer, moves);
  const picture = mayRead ? await approved() : null;
  return picture && keptByNobody(picture);
}

async function untouchedPicture(request, env, row) {
  const viewer = (await readSession(request, env))?.user;
  if (!row || row.mime === POLY_WORLD_MIME || !seesPending(viewer, row)) return null;
  const file = row.status === "pending" ? { bytes: await attachmentBytes(env, row.id, "pending") } : await approvedFile(env, row);
  return file?.bytes ? rawPicture(file.bytes) : null;
}

async function servePicture(request, env, url, id) {
  // Asked on every request, so a picture goes when its post does; only the
  // bytes come from the cache.
  const row = await db(env).prepare(
    `SELECT attachments.id, attachments.status, attachments.created_by, ${mimeSql("attachments")} AS mime, attachments.hash, p.author_id, p.visibility, p.parent_id, ` +
      `${publicChainSql("p")} AS is_open, ${await flashSql(env, attachmentKeySql("attachments"))} AS flash FROM attachments LEFT JOIN posts p ON p.id = attachments.post_id ` +
      `WHERE attachments.id = ? AND (attachments.status <> 'approved' OR ${NOT_REVOKED_SQL}) AND ${NOT_TAKEN_DOWN_SQL}`,
  ).bind(id).first();
  if (url.searchParams.get("raw") === "1") return await untouchedPicture(request, env, row) ?? fail(404, "attachment_not_found");
  const moves = mayMove(row?.flash, url, { withSmall: true });
  const isApproved = row?.status === "approved" && Boolean(row.mime);
  const approved = async () => (isApproved
    ? cachedImageResponse(request, `/__edge-cache/attachments/${row.id}/${row.hash || "none"}${moves ? "" : "/still"}`, async () => {
      const file = await approvedFile(env, row);
      return file && fileResponse(file, moves, FOREVER);
    })
    : null);
  const picture = isApproved && row.is_open ? await approved() : await guardedPicture(request, env, row, moves, approved);
  return picture ?? fail(404, "attachment_not_found");
}

// ---- for the pages that show posts ------------------------------------------------

// Rows whose picture can really be shown. Early uploads could lose their
// bytes, and those would be broken images forever.
const HAS_BYTES_SQL =
  "(EXISTS (SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = attachments.id AND c.kind = attachments.status) " +
  "OR (attachments.status = 'approved' AND (EXISTS (SELECT 1 FROM attachments a JOIN attachment_chunks c ON c.attachment_id = a.id " +
  "AND c.kind = 'approved' WHERE a.hash = attachments.hash AND a.status = 'approved') " +
  "OR EXISTS (SELECT 1 FROM gifs g JOIN gif_chunks c ON c.gif_id = g.id WHERE g.hash = attachments.hash AND g.status = 'approved'))))";

const sizeSql = (side) => `(SELECT d.${side} FROM image_dimensions d WHERE d.hash = attachments.hash) AS ${side}`;

const publicPicture = (row) => ({
  id: row.id,
  status: row.status,
  mime: row.mime,
  version: shownVersion(row.version, row.mime === POLY_WORLD_MIME ? "clear" : row.flash),
  // A still is shown, and why. `flashArea`: how many pixels flash in a "small" one.
  flash: flashNote(row.flash, row.mime),
  flashArea: row.flash === "small" ? Number(row.flash_area) : null,
  awaiting: row.status === "pending",
  width: row.width ?? null,
  height: row.height ?? null,
});

/**
 * The pictures on these posts, as a Map of post id to list. A waiting one is
 * left out for everybody but its uploader and staff, so nobody else learns it
 * exists. Posts without any aren't in the Map.
 */
export async function visibleAttachments(env, viewer, postIds) {
  if (!postIds.length) return new Map();
  const found = await rows(db(env).prepare(
    `SELECT id, post_id, status, created_by, version, ${mimeSql("attachments")} AS mime, ${sizeSql("width")}, ${sizeSql("height")}, ` +
      `${await flashSql(env, attachmentKeySql("attachments"))} AS flash, ${await flashSql(env, attachmentKeySql("attachments"), "area")} AS flash_area FROM attachments ` +
      `WHERE post_id IN (SELECT value FROM json_each(?)) AND (status <> 'approved' OR ${NOT_REVOKED_SQL}) AND ${HAS_BYTES_SQL} ` +
      // Pictures of one post share a second, so the id keeps their order still.
      "ORDER BY created_at ASC, id ASC",
  ).bind(JSON.stringify(postIds)));
  const byPost = new Map();
  for (const row of found) {
    if (row.status !== "approved" && !(row.status === "pending" && seesPending(viewer, row))) continue;
    const postId = Number(row.post_id);
    byPost.set(postId, [...(byPost.get(postId) ?? []), publicPicture(row)]);
  }
  return byPost;
}

/** Adds `attachments` (maybe empty) to each post. */
export async function withAttachments(env, viewer, posts) {
  const pictures = await visibleAttachments(env, viewer, posts.map(({ id }) => id));
  return posts.map((post) => ({ ...post, attachments: pictures.get(post.id) ?? [] }));
}

// ---- the staff queue -----------------------------------------------------------------

// Without MEDIA the table may not exist yet, so it isn't named.
const sizeInR2 = (env) => (mediaBucket(env) ? ", (SELECT o.size FROM r2_attachment_objects o WHERE o.attachment_id = a.id) AS r2_size" : "");

async function queue(request, env) {
  await requireStaff(request, env, false);
  // An inner join on the chunks: a row that lost its bytes can't be judged.
  const waiting = await rows(db(env).prepare(
    `SELECT a.id, a.post_id, ${mimeSql("a")} AS mime, a.created_at, u.username, SUM(length(c.data)) AS size_bytes, COUNT(c.seq) AS chunk_count${sizeInR2(env)}, ` +
      `${await flashSql(env, attachmentKeySql("a"))} AS flash ` +
      "FROM attachments a JOIN users u ON u.id = a.created_by JOIN attachment_chunks c ON c.attachment_id = a.id AND c.kind = 'pending' " +
      `WHERE a.status = 'pending' GROUP BY a.id ORDER BY a.created_at ASC LIMIT ${QUEUE_LIMIT}`,
  ));
  return json({
    attachments: waiting.map((row) => ({
      id: row.id,
      postId: Number(row.post_id),
      uploader: row.username,
      mime: row.mime,
      // What the flash check said, null when nobody ran it yet.
      flash: row.flash,
      sizeBytes: Number(row.size_bytes) || Number(row.r2_size ?? 0),
      // As many as D1 would have needed, also when the bytes are in R2.
      chunkCount: Number(row.size_bytes) ? Number(row.chunk_count) : Math.ceil(Number(row.r2_size ?? 0) / CHUNK_BYTES),
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
  });
}

async function approve(env, id) {
  const row = await db(env).prepare("SELECT hash FROM attachments WHERE id = ? AND status = 'pending'").bind(id).first();
  if (!row) fail(404, "attachment_not_found");
  if (await isTakenDownHash(env, row.hash)) fail(409, "image_blocked");
  // A new version, so no browser keeps the private copy it saw while waiting.
  const [approved] = await db(env).batch([
    db(env).prepare("UPDATE attachments SET status = 'approved', version = ? WHERE id = ? AND status = 'pending'").bind(createAvatarVersion(), id),
    db(env).prepare("UPDATE attachment_chunks SET kind = 'approved' WHERE attachment_id = ? AND kind = 'pending'").bind(id),
    db(env).prepare("DELETE FROM revoked_attachment_hashes WHERE hash = (SELECT hash FROM attachments WHERE id = ? AND status = 'approved')").bind(id),
  ]);
  if (!wroteRow(approved)) fail(404, "attachment_not_found");
  return json({ approved: true, id });
}

// An approved picture goes everywhere it was used, the GIF library included,
// and its hash is remembered so it can't slip back in as "already approved".
const takeDownEverywhere = (env, hash, staffId) => db(env).batch([
  db(env).prepare(
    "INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, ?, ?) " +
      "ON CONFLICT(hash) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by",
  ).bind(hash, nowSeconds(), staffId),
  db(env).prepare("DELETE FROM attachments WHERE hash = ? AND status = 'approved'").bind(hash),
  db(env).prepare("DELETE FROM gifs WHERE hash = ? AND status = 'approved'").bind(hash),
]);

async function reject(env, id, staffId) {
  const row = await db(env).prepare("SELECT hash, status FROM attachments WHERE id = ? AND status IN ('pending', 'approved')").bind(id).first();
  if (!row) fail(404, "attachment_not_found");
  if (row.status === "approved") {
    if (row.hash) await takeDownEverywhere(env, row.hash, staffId);
    // The oldest uploads have no hash to look other copies up by.
    else await db(env).prepare("DELETE FROM attachments WHERE id = ?").bind(id).run();
    return json({ rejected: true, id });
  }
  // Only while it is still waiting: if someone approved it a moment ago, it
  // needs the take-down above, not a quiet delete.
  const gone = await db(env).prepare("DELETE FROM attachments WHERE id = ? AND status = 'pending'").bind(id).run();
  if (!wroteRow(gone)) {
    throw new HttpError(409, "that attachment changed while you were moderating it. reload the queue and try again.");
  }
  return json({ rejected: true, id });
}

async function judge(request, env, id, verdict) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  return verdict === "approve" ? approve(env, id) : reject(env, id, user.id);
}

export function handleAttachmentRoutes(request, env, url, path, method) {
  const picture = /^\/api\/attachments\/([0-9a-f-]{36})$/.exec(path);
  if (picture) {
    if (method !== "GET") fail(405, "method_not_supported");
    return servePicture(request, env, url, picture[1]);
  }
  if (path === "/api/admin/attachments" && method === "GET") return queue(request, env);
  const verdict = /^\/api\/admin\/attachments\/([0-9a-f-]{36})\/(approve|reject)$/.exec(path);
  return verdict && method === "POST" ? judge(request, env, verdict[1], verdict[2]) : null;
}
