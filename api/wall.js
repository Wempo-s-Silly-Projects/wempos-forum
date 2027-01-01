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

// Profile walls: short public notes on a member's profile. Anyone signed in
// can write one. The profile's owner can pin or unpin notes and nothing else:
// no editing, no deleting. Notes by banned members drop at read time, so an
// unban brings them back with no write.
import { assertCanPublish, readSession, requireUser } from "./core/auth.js";
import { blockPairExists } from "./core/blocks.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { assertKidText, isKidAccount } from "./core/kid-limits.js";
import { profileHiddenFrom } from "./core/post-flags.js";
import { isStaffViewer, publicRole } from "./core/roles.js";
import { AUTHOR_IS_NEW_SQL } from "./core/shapers.js";
import { banFilterSql, userActivelyBanned } from "./core/visibility.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";

export const WALL_MAX_CHARS = 280;
export const WALL_PAGE_LIMIT = 50;

const unavailable = () => new HttpError(403, "that wall isn't available.");

/** The notes this viewer may see, over wall_posts w. Reading and pinning both go by it. */
function readableNotes(viewer) {
  const visible = ` AND ${banFilterSql("w")}`;
  if (!viewer || isStaffViewer(viewer)) return { sql: visible, binds: [] };
  return {
    sql: `${visible} AND NOT EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = ? AND bk.blocked_id = w.author_id) ` +
      "OR (bk.blocked_id = ? AND bk.blocker_id = w.author_id))",
    binds: [viewer.id, viewer.id],
  };
}

const WALL_SELECT =
  "SELECT w.id, w.body, w.pinned_at, w.created_at, w.author_id, u.username AS author_username, u.role AS author_role, " +
    `${AUTHOR_IS_NEW_SQL} ` +
    "FROM wall_posts w JOIN users u ON u.id = w.author_id ";

const iso = (seconds) => new Date(Number(seconds) * 1000).toISOString();

const publicNote = (row) => ({
  id: Number(row.id),
  body: row.body,
  pinnedAt: row.pinned_at ? iso(row.pinned_at) : null,
  createdAt: iso(row.created_at),
  author: { id: Number(row.author_id), username: row.author_username, role: row.author_role ? publicRole(row.author_role) : null, isNew: Number(row.author_is_new) === 1 },
});

// Pinned notes first (newest pin on top), then newest first.
async function readWall(request, env, ownerId) {
  const viewer = (await readSession(request, env))?.user ?? null;
  const filtered = Boolean(viewer) && !isStaffViewer(viewer);
  if (filtered && Number(viewer.id) !== ownerId && (await blockPairExists(env, viewer.id, ownerId))) throw unavailable();
  if (await profileHiddenFrom(env, viewer, ownerId)) throw unavailable();
  // The whole wall hides while its owner is banned (owner decision 2026-12-31);
  // staff and the owner still read it, and an unban brings it back.
  if (!isStaffViewer(viewer) && Number(viewer?.id) !== ownerId && (await userActivelyBanned(env, ownerId))) throw unavailable();
  // An open wall can still hold notes by someone in a block pair with the viewer.
  const readable = readableNotes(viewer);
  const notes = await rows(db(env).prepare(
    `${WALL_SELECT}WHERE w.owner_id = ?${readable.sql} ` +
      `ORDER BY (w.pinned_at IS NOT NULL) DESC, w.pinned_at DESC, w.id DESC LIMIT ${WALL_PAGE_LIMIT}`,
  ).bind(ownerId, ...readable.binds));
  return json({ wall: notes.map(publicNote) });
}

// Blocks stop writes both ways, for staff too: their reads bypass, their
// writes don't. A kid account's wall only takes the kid's own notes.
async function assertCanWriteOn(env, user, ownerId) {
  const owner = await db(env).prepare("SELECT id FROM users WHERE id = ? LIMIT 1").bind(ownerId).first();
  if (!owner) throw new HttpError(404, "that member doesn't exist.");
  if (await blockPairExists(env, user.id, ownerId)) throw new HttpError(403, "wall posts aren't available between you two.");
  if (await profileHiddenFrom(env, user, ownerId)) throw unavailable();
  if (Number(user.id) !== ownerId && (await isKidAccount(db(env), ownerId))) throw unavailable();
}

async function writeNote(request, env, ownerId) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, "write");
  await assertCanWriteOn(env, user, ownerId);
  const { body } = await readJson(request);
  await assertKidText(env, user.id, body);
  const text = applyWordFilter(String(body ?? "").trim().slice(0, WALL_MAX_CHARS), filterWords(env));
  if (!text) throw new HttpError(400, "write something first!");
  const saved = await db(env).prepare(
    "INSERT INTO wall_posts (owner_id, author_id, body, created_at) VALUES (?, ?, ?, ?) RETURNING id",
  ).bind(ownerId, user.id, text, nowSeconds()).first();
  const row = await db(env).prepare(WALL_SELECT + "WHERE w.id = ? LIMIT 1").bind(Number(saved?.id)).first();
  if (!row) throw new Error("the new wall post could not be read back");
  return json({ wallPost: publicNote(row) }, 201);
}

// Pinning one note leaves the other pins alone.
async function setPin(request, env, noteId, pinned) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, "write");
  const readable = readableNotes(user);
  const note = await db(env).prepare(`SELECT w.owner_id FROM wall_posts w WHERE w.id = ?${readable.sql} LIMIT 1`).bind(noteId, ...readable.binds).first();
  if (!note) throw new HttpError(404, "that wall post doesn't exist.");
  if (Number(note.owner_id) !== Number(user.id)) throw new HttpError(403, "only the profile owner can pin wall posts.");
  await db(env).prepare("UPDATE wall_posts SET pinned_at = ? WHERE id = ?").bind(pinned ? nowSeconds() : null, noteId).run();
  return json({ pinned });
}

/** GET and POST /api/users/:id/wall, POST and DELETE /api/wall/:id/pin. */
export function handleWallRoutes(request, env, url, path, method) {
  const wall = path.match(/^\/api\/users\/([0-9]{1,15})\/wall$/);
  if (wall && method === "GET") return readWall(request, env, Number(wall[1]));
  if (wall && method === "POST") return writeNote(request, env, Number(wall[1]));
  const pin = path.match(/^\/api\/wall\/([0-9]{1,15})\/pin$/);
  if (pin && (method === "POST" || method === "DELETE")) return setPin(request, env, Number(pin[1]), method === "POST");
  return null;
}
