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

// Pictures in private messages. They are never public and never cached: only
// somebody in the conversation can open one.
//   POST /api/dm/threads/:id/images   a form with an `image` file
//   POST /api/dm/groups/:id/images
//   GET  /api/dm/images/:id
//
// A picture is stored without its metadata, together with the message that
// shows it: "[img:<id>]".
import { joinedChunks } from "./attachments.js";
import { requireSignedInRead, requireUser } from "./core/auth.js";
import { blockPairSql } from "./core/blocks.js";
import {
  IN_GROUP_SQL, assertCanMessage, groupMessageStatements, pictureMessage, requireGroup, requireThread, sendMessage, threadMessageStatements,
} from "./core/conversations.js";
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds } from "./core/db.js";
import { HttpError, fail, json, readUploadForm } from "./core/http.js";
import { PRIVATE_PICTURE, imageChunks, imageDimensionsStatement, imageResponse, inspectImageUpload, sniffImageMime } from "./core/images.js";
import { assertKidDmPair, assertKidGroupDm, assertNotKidAccount } from "./core/kid-limits.js";
import { routesFrom } from "./core/routes.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_BYTES + 64 * 1024;

async function readPicture(request, env) {
  const file = (await readUploadForm(request, MAX_REQUEST_BYTES)).get("image");
  if (!file || typeof file === "string") throw new HttpError(400, "pick an image first!");
  if (file.size > MAX_BYTES) fail(413, "image_too_large");
  const raw = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageMime(raw);
  if (!mime) throw new HttpError(400, "only JPEG, PNG, WebP and GIF images can be sent.");
  const picture = await inspectImageUpload(raw);
  if (!picture) throw new HttpError(400, "couldn't read that image. try saving it again and re-sending?");
  const hash = await sha256Hex(picture.bytes);
  const revoked = await db(env).prepare("SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?1 UNION ALL SELECT 1 FROM ncii_hashes WHERE hash = ?1").bind(hash).first();
  if (revoked) throw new HttpError(400, "that image can't be sent.");
  return { ...picture, mime, hash };
}

/** `where` is { threadId } or { groupId }; `messageStatements` stores the message with this body. */
async function sendPicture(request, env, user, where, messageStatements) {
  const picture = await readPicture(request, env);
  const database = db(env);
  const id = crypto.randomUUID();
  const now = nowSeconds();
  const store = [
    database.prepare(`INSERT INTO dm_images (group_id, uploader_id, id, thread_id, mime, hash, created_at)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ?1 IS NULL OR ${IN_GROUP_SQL}`)
      .bind(where.groupId ?? null, user.id, id, where.threadId ?? null, picture.mime, picture.hash, now),
    imageDimensionsStatement(database, picture.hash, picture),
    ...imageChunks(picture.bytes).map((bytes, seq) =>
      database.prepare("INSERT INTO dm_image_chunks (image_id, seq, data) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM dm_images WHERE id = ?1)")
        .bind(id, seq, bytes)),
  ].filter(Boolean);
  const body = pictureMessage(id);
  return json(await sendMessage(env, user, body, now, messageStatements(database, body, now), store), 201);
}

async function sendToThread(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const thread = await requireThread(env, id, user.id);
  await assertCanMessage(request, env, user, "image-upload");
  if (thread.isBlocked) fail(403, "conversation_unavailable");
  await assertNotKidAccount(env, user.id);
  await assertKidDmPair(env, user.id, [thread.other.id]);
  return sendPicture(request, env, user, { threadId: thread.id },
    (database, body, now) => threadMessageStatements(database, thread, user.id, body, now));
}

async function sendToGroup(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const group = await requireGroup(env, id, user.id);
  await assertCanMessage(request, env, user, "image-upload");
  await assertNotKidAccount(env, user.id);
  await assertKidGroupDm(env, user.id, group.id);
  return sendPicture(request, env, user, { groupId: group.id },
    (database, body, now) => groupMessageStatements(database, group, user.id, body, now));
}

// Whatever the reason somebody can't see a picture, it's the same 404. In a
// chat of two its message can be deleted, and the picture is gone with it.
async function serve(request, env, ctx, id) {
  const { user } = await requireSignedInRead(request, env);
  const row = await db(env).prepare(
    `SELECT i.mime FROM dm_images i WHERE i.id = ?2
       AND ((EXISTS (SELECT 1 FROM dm_threads t WHERE t.id = i.thread_id AND ?1 IN (t.user_a, t.user_b))
           AND (SELECT 1 FROM dm_messages m WHERE m.thread_id = i.thread_id AND m.body = ?3 ORDER BY m.id DESC LIMIT 1))
         OR EXISTS (SELECT 1 FROM dm_group_members gm WHERE gm.group_id = i.group_id AND gm.user_id = ?1))
       AND NOT ${ACTIVE_BAN_SQL("i.uploader_id")} AND NOT ${blockPairSql("?1", "i.uploader_id")}
       AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = i.hash)`,
  ).bind(user.id, id, pictureMessage(id)).first();
  const bytes = row && await joinedChunks(db(env).prepare("SELECT data FROM dm_image_chunks WHERE image_id = ? ORDER BY seq").bind(id));
  const answer = bytes && imageResponse(bytes, row.mime, PRIVATE_PICTURE);
  if (!answer) throw new HttpError(404, "Image not found.");
  return answer;
}

export const handleDmImageRoutes = routesFrom([
  { path: /^\/api\/dm\/threads\/([0-9]{1,15})\/images$/, POST: sendToThread },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})\/images$/, POST: sendToGroup },
  { path: /^\/api\/dm\/images\/([0-9a-f-]{36})$/, GET: serve, strict: true },
]);
