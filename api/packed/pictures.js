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

// Pictures of posts that are still in a pack (migration 0165). They passed the
// same checks as any other (picture-job.js) and have the id they keep for
// good; when their post wakes, they move to attachments with it.
import { attachmentKey } from "../attachment-media.js";
import { db, rows } from "../core/db.js";
import { hexPieces, joinedHexRows, storedBytes } from "../core/media-store.js";
import { hasPackedForums, isPackedPostId, packedForums } from "./store.js";

const IN_LIST = "IN (SELECT value FROM json_each(?))";
const NOT_SHUT_OUT = "NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = k.hash) AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = k.hash)";
const CHUNKS_SQL = hexPieces("SELECT seq, data FROM packed_picture_chunks WHERE picture_id = ?");

async function packedIds(env, postIds) {
  const mine = [];
  for (const id of postIds) if (await isPackedPostId(env, id)) mine.push(id);
  return mine;
}

/** The pictures on these posts that are kept here, as api/attachments.js shows them: Map of post id to list. */
export async function packedAttachments(env, postIds) {
  const mine = await packedIds(env, postIds);
  if (!mine.length) return new Map();
  const found = await rows(db(env).prepare(
    "SELECT k.post_id, k.id, k.mime, k.version, d.width, d.height FROM packed_pictures k LEFT JOIN image_dimensions d ON d.hash = k.hash " +
      `WHERE k.post_id ${IN_LIST} AND k.id IS NOT NULL AND ${NOT_SHUT_OUT} ORDER BY k.post_id, k.n`,
  ).bind(JSON.stringify(mine)));
  const byPost = new Map();
  for (const { post_id: postId, id, mime, version, width, height } of found) {
    const picture = { id, status: "approved", mime, version, awaiting: false, width: width ?? null, height: height ?? null };
    byPost.set(Number(postId), [...(byPost.get(Number(postId)) ?? []), picture]);
  }
  return byPost;
}

/** { id, post_id, mime, hash } of a picture kept here, or null. The caller decides who may see it. */
export const packedPicture = async (env, id) => (await hasPackedForums(env)
  ? db(env).prepare(`SELECT k.id, k.post_id, k.mime, k.hash FROM packed_pictures k WHERE k.id = ? AND ${NOT_SHUT_OUT}`).bind(id).first() : null);

/** The id of one numbered picture of a post, if it is here. */
export const packedPictureId = async (env, postId, n) => (await db(env)
  .prepare(`SELECT k.id FROM packed_pictures k WHERE k.post_id = ? AND k.n = ? AND k.id IS NOT NULL AND ${NOT_SHUT_OUT}`).bind(postId, n).first())?.id ?? null;

export function packedPictureBytes(env, id) {
  const database = db(env);
  return storedBytes(env, attachmentKey(id), {
    fromD1: () => joinedHexRows(database, CHUNKS_SQL, [id]),
    ledger: () => database.prepare("SELECT o.size FROM r2_attachment_objects o JOIN packed_pictures k ON k.id = o.attachment_id WHERE o.attachment_id = ?").bind(id).first(),
  });
}

/**
 * The pictures that aren't there, with the reason, for rows of posts: Map of
 * post id to [{ reason }]. "waiting" is still to come, "removed" was here.
 */
export async function missingPictures(env, postRows) {
  const mine = await packedIds(env, postRows.map(({ id }) => Number(id)));
  if (!mine.length) return new Map();
  const [known, jobs] = (await db(env).batch([
    db(env).prepare(`SELECT post_id, n, reason FROM packed_pictures WHERE post_id ${IN_LIST} ORDER BY post_id, n`).bind(JSON.stringify(mine)),
    db(env).prepare("SELECT forum_id, next_n FROM packed_picture_jobs"),
  ])).map((result) => result.results ?? []);
  const forums = await packedForums(env);
  const nextOf = (id) => Number(jobs.find((job) => Number(job.forum_id) === forums.find(({ firstPost, lastPost }) => firstPost <= id && id <= lastPost)?.id)?.next_n ?? 1);
  const byPost = Map.groupBy(known, (row) => Number(row.post_id));
  const missing = new Map();
  for (const { id, picture_ids: numbers = [] } of postRows) {
    const here = new Map((byPost.get(Number(id)) ?? []).map(({ n, reason }) => [Number(n), reason]));
    const all = [...new Set([...numbers, ...here.keys()])].sort((a, b) => a - b);
    const next = all.length ? nextOf(Number(id)) : 1;
    const gone = all.map((n) => (here.has(n) ? here.get(n) : n < next ? "removed" : "waiting")).filter(Boolean).map((reason) => ({ reason }));
    if (gone.length) missing.set(Number(id), gone);
  }
  return missing;
}

/** Moves what is here to attachments, for those of these posts that are awake. */
export function movePicturesStatements(database, postIds) {
  const asked = JSON.stringify(postIds);
  return [
    database.prepare(
      "INSERT OR IGNORE INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) " +
        "SELECT k.id, p.id, p.author_id, k.created_at, 'approved', k.version, k.mime, k.hash, 'upload' " +
        `FROM packed_pictures k JOIN posts p ON p.id = k.post_id WHERE k.post_id ${IN_LIST} AND k.id IS NOT NULL`,
    ).bind(asked),
    database.prepare(
      "INSERT OR IGNORE INTO attachment_chunks (attachment_id, kind, seq, data) SELECT a.id, a.status, c.seq, c.data " +
        `FROM packed_pictures k JOIN attachments a ON a.id = k.id JOIN packed_picture_chunks c ON c.picture_id = k.id WHERE k.post_id ${IN_LIST}`,
    ).bind(asked),
    database.prepare(`UPDATE packed_pictures SET is_moved = 1 WHERE post_id ${IN_LIST} AND id IN (SELECT a.id FROM attachments a WHERE a.post_id = packed_pictures.post_id)`).bind(asked),
    database.prepare(`DELETE FROM packed_pictures WHERE post_id ${IN_LIST} AND is_moved = 1`).bind(asked),
  ];
}
