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

// A member's own folders for saved posts. Nobody else can see one, staff
// included: another member's folder answers like one that doesn't exist.
//
//   GET    /api/me/bookmark-folders                       { folders }
//   POST   /api/me/bookmark-folders                       { name }
//   PATCH  /api/me/bookmark-folders/:id                   { name }
//   DELETE /api/me/bookmark-folders/:id
//   GET    /api/me/bookmark-folders/:id/items             { folder, posts, nextBefore }   ?before=
//   PUT    /api/me/bookmark-folders/:id/items/:postId
//   DELETE /api/me/bookmark-folders/:id/items/:postId
//
// A folder shows only posts that are still saved and still readable.
import { withAttachments } from "./attachments.js";
import { requireSignedInRead } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, scalar, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson } from "./core/http.js";
import { requireViewablePost } from "./core/post-access.js";
import { loadPosts } from "./core/post-cards.js";
import { publicPost } from "./core/shapers.js";
import { startMemberWrite } from "./core/writers.js";
import { savedPostsFilter } from "./saved-posts.js";

const PATH = "/api/me/bookmark-folders";
const MOST_FOLDERS = 20;
const MAX_NAME_CHARS = 40;
const PAGE_SIZE = 20;

const folderMissing = () => new HttpError(404, "couldn't find that folder.");
const nameTaken = () => new HttpError(409, "you already have a folder with that name.");
const publicFolder = (row) => ({ id: Number(row.id), name: row.name, createdAt: isoTime(row.created_at) });

async function readName(request) {
  const { name: sent } = await readJson(request);
  const name = typeof sent === "string" ? sent.trim() : "";
  if (!name || [...name].length > MAX_NAME_CHARS || /\p{Cc}/u.test(name)) throw new HttpError(400, `folder names are 1 to ${MAX_NAME_CHARS} characters.`);
  return name;
}

async function requireFolder(env, userId, folderId) {
  const folder = await db(env).prepare("SELECT id, name, created_at FROM bookmark_folders WHERE id = ? AND user_id = ?").bind(folderId, userId).first();
  if (!folder) throw folderMissing();
  return folder;
}

const startWrite = (request, env) => startMemberWrite(request, env, "");

// ---- the folders ----------------------------------------------------------------

async function list(request, env) {
  const { user } = await requireSignedInRead(request, env);
  const folders = await rows(db(env).prepare(
    `SELECT id, name, created_at FROM bookmark_folders WHERE user_id = ? ORDER BY name COLLATE NOCASE, id LIMIT ${MOST_FOLDERS}`,
  ).bind(user.id));
  return json({ folders: folders.map(publicFolder) });
}

async function create(request, env) {
  const user = await startWrite(request, env);
  const name = await readName(request);
  const saved = await db(env).prepare(
    "INSERT INTO bookmark_folders (user_id, name, created_at) SELECT ?1, ?2, ?3 " +
      "WHERE (SELECT COUNT(*) FROM bookmark_folders WHERE user_id = ?1) < ?4 ON CONFLICT DO NOTHING RETURNING id, name, created_at",
  ).bind(user.id, name, nowSeconds(), MOST_FOLDERS).first();
  if (saved) return json({ folder: publicFolder(saved) }, 201);
  const total = await scalar(db(env).prepare("SELECT COUNT(*) FROM bookmark_folders WHERE user_id = ?").bind(user.id));
  throw Number(total) >= MOST_FOLDERS ? new HttpError(400, `you can have up to ${MOST_FOLDERS} folders.`) : nameTaken();
}

async function rename(request, env, folderId) {
  const user = await startWrite(request, env);
  const name = await readName(request);
  await requireFolder(env, user.id, folderId);
  const saved = await db(env).prepare("UPDATE OR IGNORE bookmark_folders SET name = ? WHERE id = ? AND user_id = ? RETURNING id, name, created_at")
    .bind(name, folderId, user.id).first();
  if (!saved) throw nameTaken();
  return json({ folder: publicFolder(saved) });
}

async function remove(request, env, folderId) {
  const user = await startWrite(request, env);
  if (!wroteRow(await db(env).prepare("DELETE FROM bookmark_folders WHERE id = ? AND user_id = ?").bind(folderId, user.id).run())) throw folderMissing();
  return json({ ok: true });
}

// ---- what's in one --------------------------------------------------------------

async function addPost(request, env, folderId, postIdText) {
  const user = await startWrite(request, env);
  await requireFolder(env, user.id, folderId);
  const post = await requireViewablePost(env, postIdText, user);
  const saved = await db(env).prepare("SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?").bind(user.id, post.id).first();
  if (!saved) fail(404, "post_not_found");
  await db(env).prepare("INSERT INTO bookmark_folder_items (folder_id, post_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(folderId, post.id, nowSeconds()).run();
  return json({ ok: true, inFolder: true });
}

async function removePost(request, env, folderId, postIdText) {
  const user = await startWrite(request, env);
  await requireFolder(env, user.id, folderId);
  await db(env).prepare("DELETE FROM bookmark_folder_items WHERE folder_id = ? AND post_id = ?").bind(folderId, Number(postIdText)).run();
  return json({ ok: true, inFolder: false });
}

function parseCursor(raw) {
  if (raw === null) return null;
  const match = /^([0-9]{1,10})_([0-9]{1,10})$/.exec(raw);
  if (!match) fail(400, "invalid_cursor");
  return { addedAt: Number(match[1]), id: Number(match[2]) };
}

async function readPosts(request, env, folderId, _postId, url) {
  const { user } = await requireSignedInRead(request, env);
  const folder = await requireFolder(env, user.id, folderId);
  const cursor = parseCursor(url.searchParams.get("before"));
  const filter = savedPostsFilter(user);
  const picked = await rows(db(env).prepare(
    "SELECT p.id, fi.added_at FROM bookmark_folder_items fi JOIN bookmarks b ON b.post_id = fi.post_id AND b.user_id = ? " +
      `JOIN posts p ON p.id = fi.post_id WHERE fi.folder_id = ? AND ${filter.sql}${cursor ? " AND (fi.added_at, p.id) < (?, ?)" : ""} ` +
      `ORDER BY fi.added_at DESC, p.id DESC LIMIT ${PAGE_SIZE + 1}`,
  ).bind(user.id, folderId, ...filter.binds, ...(cursor ? [cursor.addedAt, cursor.id] : [])));
  const shown = picked.slice(0, PAGE_SIZE);
  const last = picked.length > PAGE_SIZE ? shown.at(-1) : null;
  const posts = (await loadPosts(env, user, shown.map(({ id }) => Number(id)))).map((row) => ({ ...publicPost(row), viewerBookmarked: true }));
  return json({
    folder: { id: Number(folder.id), name: folder.name },
    posts: await withAttachments(env, user, posts),
    nextBefore: last ? `${Number(last.added_at)}_${Number(last.id)}` : null,
  });
}

const ROUTES = Object.freeze([
  [/^$/, { GET: list, POST: create }],
  [/^\/([0-9]{1,15})$/, { PATCH: rename, DELETE: remove }],
  [/^\/([0-9]{1,15})\/items$/, { GET: readPosts }],
  [/^\/([0-9]{1,15})\/items\/([0-9]{1,15})$/, { PUT: addPost, DELETE: removePost }],
]);

export function handleBookmarkFolderRoutes(request, env, url, path, method) {
  if (path !== PATH && !path.startsWith(PATH + "/")) return null;
  for (const [shape, methods] of ROUTES) {
    const match = shape.exec(path.slice(PATH.length));
    if (!match) continue;
    const [, folderId, postId] = match;
    if (folderId !== undefined && Number(folderId) < 1) throw folderMissing();
    if (!Object.hasOwn(methods, method)) throw new HttpError(405, "that method isn't supported.");
    return methods[method](request, env, Number(folderId), postId, url);
  }
  throw folderMissing();
}
