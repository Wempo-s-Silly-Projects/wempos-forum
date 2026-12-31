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

// Sending the same post twice makes one post. The browser gives every try of
// one post the same Idempotency-Key, and a try that already worked gets the
// first one's answer again. The key comes with a fingerprint of what was
// sent, so it can't be reused for something else.
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, scalar } from "./core/db.js";
import { HttpError, fail, json } from "./core/http.js";
import { mimeSql } from "./core/poly-world.js";
import { isReply } from "./core/post-access.js";
import { WAITING_SQL, waitingReply } from "./post-approvals.js";

const KEY = /^[A-Za-z0-9_-]{16,128}$/;
// A post whose pictures never finished uploading holds its key this long.
const ABANDONED_AFTER_SECONDS = 30 * 60;

export function replayKey(request) {
  const key = request.headers.get("Idempotency-Key") || null;
  if (key !== null && !KEY.test(key)) throw new HttpError(400, "invalid Idempotency-Key header.");
  return key;
}

/**
 * What an earlier try with this key made: a posts row, or null. A 410 when
 * that post was deleted since, or the retry would bring it back.
 */
export async function earlierTry(env, authorId, key) {
  if (!key) return null;
  const post = await db(env).prepare(
    `SELECT id, parent_id, body, board, visibility, staged_at, idempotency_fingerprint, ${WAITING_SQL} AS waiting ` +
      "FROM posts WHERE author_id = ? AND idempotency_key = ? LIMIT 1",
  ).bind(authorId, key).first();
  if (!post && await db(env).prepare("SELECT 1 FROM post_archive WHERE author_id = ? AND idempotency_key = ? LIMIT 1").bind(authorId, key).first()) {
    throw new HttpError(410, "this already went through, but that post has been deleted since.");
  }
  return post;
}

/**
 * Stored with the post, so its exact form can't change. `targetId` is the
 * post or reply that was answered; `pictures` need a hash and a mime.
 */
export function fingerprintOf({ targetId = null, body, board, pictures }) {
  // A description and the words in a picture only count where there are any: older posts had none to count.
  const attachments = pictures.map(({ hash, mime, description, words }) => ({ hash: String(hash || ""), mime: String(mime || ""), ...(description && { description: description.text }), ...(words && { words }) }))
    .sort((a, b) => `${a.hash}:${a.mime}`.localeCompare(`${b.hash}:${b.mime}`));
  return sha256Hex(JSON.stringify({
    kind: targetId === null ? "post" : "reply", targetId, message: body, board: targetId === null ? board : null, attachments,
  }));
}

// Posts from before fingerprints were kept: worked out from what is stored,
// unless an edit changed that.
async function oldFingerprint(env, post) {
  if (await scalar(db(env).prepare("SELECT 1 FROM post_edits WHERE post_id = ? LIMIT 1").bind(post.id))) {
    throw new HttpError(409, "this older creation request cannot be safely verified after edits. submit again with a new Idempotency-Key.");
  }
  const pictures = await rows(db(env).prepare(`SELECT hash, ${mimeSql("attachments")} AS mime FROM attachments WHERE post_id = ?`).bind(post.id));
  return fingerprintOf({ targetId: isReply(post) ? Number(post.parent_id) : null, body: String(post.body ?? ""), board: post.board, pictures });
}

/** The answer an earlier try with this key already earned, or null when this is the first. */
export async function replayed(env, authorId, key, fingerprint) {
  const post = await earlierTry(env, authorId, key);
  if (!post) return null;
  if ((post.idempotency_fingerprint || await oldFingerprint(env, post)) !== fingerprint) {
    throw new HttpError(409, "Idempotency-Key was already used for a different submission. submit again to create the changed content.");
  }
  if (post.visibility === "public") return json({ id: Number(post.id) });
  if (post.staged_at === null && Number(post.waiting) === 1) return waitingReply(Number(post.id));
  // staged_at is only set while pictures upload; staff hiding a post doesn't
  // set it, so a hidden post is never deleted here.
  const tooOld = nowSeconds() - ABANDONED_AFTER_SECONDS;
  if (post.staged_at === null || Number(post.staged_at) > tooOld) fail(409, "post_processing");
  await db(env).prepare("DELETE FROM posts WHERE id = ? AND visibility = 'hidden' AND staged_at <= ?").bind(post.id, tooOld).run();
  return replayed(env, authorId, key, fingerprint);
}
