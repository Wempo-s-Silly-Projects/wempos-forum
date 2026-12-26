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

// Pictures coming in with a new post or reply: up to three, uploaded files
// and GIFs from the library together.
//
// A post is sent as JSON, or as a form when it has files. An upload is
// stripped of its metadata and waits for staff, unless staff wrote the post or
// those exact bytes were approved before. GIFs are stored as a reference.
import { approvedCopyOf, isTakenDownHash } from "./attachments.js";
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, isMultipartRequest, readJson, readLimitedBody } from "./core/http.js";
import { createAvatarVersion, imageDimensionsStatement, inspectImageUpload, sniffImageMime } from "./core/images.js";
import { isAdminOrOwner, jsonBytesFor } from "./core/roles.js";

const MAX_PICTURES = 3;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FORM_BYTES = MAX_PICTURES * MAX_FILE_BYTES + 512 * 1024;
// A D1 row holds 2,000,000 bytes at most.
const CHUNK_BYTES = 1_900_000;
const GIF_ID = /^[0-9a-f-]{36}$/;

function assertRoomFor(count) {
  if (count > MAX_PICTURES) throw new HttpError(400, `attach up to ${MAX_PICTURES} images and GIFs.`);
}

async function readForm(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_FORM_BYTES) fail(413, "upload_too_large");
  // With no length given, only counting the bytes keeps an endless body out of memory.
  const source = declared > 0 ? request
    : new Request(request.url, { method: "POST", headers: request.headers, body: await readLimitedBody(request, MAX_FORM_BYTES) });
  return source.formData().catch(() => fail(400, "upload_unreadable"));
}

async function readPicture(env, file, user) {
  if (file.size > MAX_FILE_BYTES) fail(413, "image_too_large");
  const raw = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageMime(raw);
  if (!mime) throw new HttpError(400, "only JPEG, PNG, WebP and GIF images can be attached.");
  const picture = (await inspectImageUpload(raw)) ?? fail(400, "image_unreadable");
  const hash = await sha256Hex(picture.bytes);
  if (await isTakenDownHash(env, hash)) fail(400, "image_blocked");
  const approved = isAdminOrOwner(user.role) || Boolean(await approvedCopyOf(env, hash));
  return { mime, hash, approved, bytes: picture.bytes, width: picture.width, height: picture.height };
}

/**
 * The library GIFs behind these ids. A retry of a post that is already stored
 * may name a GIF that left the library since; it is found on that post, so
 * the retry can still be recognised.
 */
async function pickedGifs(env, ids, earlierPostId) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return [];
  if (!wanted.every((id) => GIF_ID.test(id))) fail(400, "gif_unavailable");
  const list = JSON.stringify(wanted);
  const found = await rows(db(env).prepare(
    "SELECT id, hash, mime FROM gifs WHERE id IN (SELECT value FROM json_each(?)) AND status = 'approved' " +
      "AND EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = gifs.id) " +
      "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = gifs.hash)",
  ).bind(list));
  const stored = found.length === wanted.length || !earlierPostId ? [] : await rows(db(env).prepare(
    "SELECT source_gif_id AS id, hash, mime FROM attachments WHERE post_id = ? AND source_kind = 'gif' " +
      "AND source_gif_id IN (SELECT value FROM json_each(?))",
  ).bind(earlierPostId, list));
  const byId = new Map([...stored, ...found].map((gif) => [gif.id, gif]));
  return wanted.map((id) => byId.get(id) ?? fail(400, "gif_unavailable"));
}

/**
 * What was sent: { fields, files, gifs, pictures, hasUpload }. `pictures` is
 * how many were attached; `earlierPostId` is the post an earlier try made.
 */
export async function readComposed(request, env, user, earlierPostId = null) {
  if (!isMultipartRequest(request)) {
    const fields = await readJson(request, jsonBytesFor(user.role));
    const gifIds = Array.isArray(fields.gifIds) ? fields.gifIds.map(String) : [];
    assertRoomFor(gifIds.length);
    return { fields, files: [], gifs: await pickedGifs(env, gifIds, earlierPostId), pictures: gifIds.length, hasUpload: gifIds.length > 0 };
  }
  // No prototype: a form may name a field "__proto__".
  const fields = Object.create(null);
  const files = [];
  const gifIds = [];
  for (const [name, value] of (await readForm(request)).entries()) {
    const isText = typeof value === "string";
    if (name === "images" && !isText) {
      // Counted before reading it, so a pile of tiny pictures costs nothing.
      assertRoomFor(files.length + gifIds.length + 1);
      files.push(await readPicture(env, value, user));
    } else if (name === "gifIds") {
      assertRoomFor(files.length + gifIds.length + 1);
      gifIds.push(String(value));
    } else if (name !== "images" && isText) {
      fields[name] = value;
    }
  }
  return { fields, files, gifs: await pickedGifs(env, gifIds, earlierPostId), pictures: files.length + gifIds.length, hasUpload: true };
}

function fileStatements(database, { postId, authorId, now }, file) {
  const id = crypto.randomUUID();
  const chunks = Array.from({ length: Math.ceil(file.bytes.length / CHUNK_BYTES) },
    (_, seq) => file.bytes.subarray(seq * CHUNK_BYTES, (seq + 1) * CHUNK_BYTES));
  return [
    // Staff may have taken the picture down since it was looked up.
    database.prepare(
      "INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) " +
        "SELECT ?, ?, ?, ?, CASE WHEN ? = 1 AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?) " +
        "THEN 'approved' ELSE 'pending' END, ?, ?, ?, 'upload'",
    ).bind(id, postId, authorId, now, file.approved ? 1 : 0, file.hash, createAvatarVersion(), file.mime, file.hash),
    imageDimensionsStatement(database, file.hash, file),
    // Its own bytes, even when they were approved before: the other copy can go.
    ...chunks.map((bytes, seq) => database.prepare(
      "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) SELECT id, status, ?, ? FROM attachments WHERE id = ?",
    ).bind(seq, bytes, id)),
  ].filter(Boolean);
}

// A GIF that just left the library gets a status the table refuses, which
// undoes the whole batch.
const gifStatement = (database, { postId, authorId, now }, gif) => database.prepare(
  "INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind, source_gif_id) " +
    "SELECT ?, ?, ?, ?, CASE WHEN EXISTS (SELECT 1 FROM gifs g WHERE g.id = ? AND g.hash = ? AND g.mime = ? AND g.status = 'approved' " +
    "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = g.hash)) THEN 'approved' ELSE 'gone' END, ?, ?, ?, 'gif', ?",
).bind(crypto.randomUUID(), postId, authorId, now, gif.id, gif.hash, gif.mime, createAvatarVersion(), gif.mime, gif.hash, gif.id);

/** Stores all of a post's pictures, or none of them. */
export async function storePictures(env, postId, authorId, { files, gifs }) {
  const database = db(env);
  const owner = { postId, authorId, now: nowSeconds() };
  try {
    await database.batch([
      ...files.flatMap((file) => fileStatements(database, owner, file)),
      ...gifs.map((gif) => gifStatement(database, owner, gif)),
    ]);
  } catch (error) {
    if (/CHECK constraint failed: status IN/i.test(String(error?.message))) fail(409, "gif_no_longer_available");
    throw error;
  }
  if (!gifs.length) return;
  // The library sorts by this. Missing one is no reason to refuse the post.
  await database.prepare("UPDATE gifs SET use_count = use_count + 1 WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(gifs.map(({ id }) => id))).run()
    .catch((error) => console.error("counting a GIF's use failed:", error?.message ?? error));
}
