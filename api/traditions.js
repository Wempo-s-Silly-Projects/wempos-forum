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

// The showcase gallery: GET /api/traditions/showcase, the newest posts on the
// showcase board that have an approved picture, with the first one as a cover.
//
// It is the same public gallery for everyone: only public posts (staff and the
// author included), nobody who is banned, nothing unlisted, and never someone
// the viewer has a block with.
import { visibleAttachments } from "./attachments.js";
import { readSession } from "./core/auth.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, isoTime, rows } from "./core/db.js";
import { json } from "./core/http.js";
import { POLY_WORLD_MIME, worldSql } from "./core/poly-world.js";
import { unlistedFilterSql } from "./core/post-flags.js";
import { routesFrom } from "./core/routes.js";
import { banFilterSql } from "./core/visibility.js";

const GALLERY_SIZE = 24;

const galleryRows = (env, viewer) => {
  const blocks = viewerBlockFilterSql(viewer, "p.author_id");
  // The + keeps SQLite on the index with the board in it, instead of walking every thread there is.
  return rows(db(env).prepare(
    "SELECT p.id, p.body, p.created_at, u.username FROM posts p JOIN users u ON u.id = p.author_id " +
      `WHERE p.parent_id IS NULL AND p.visibility = 'public' AND ${banFilterSql("p")}${unlistedFilterSql("p.id", viewer)}${blocks} ` +
      `AND p.board = 'showcase' AND EXISTS (SELECT 1 FROM attachments a WHERE a.post_id = p.id AND a.status = 'approved' AND ${worldSql("a")} = 0 ` +
      "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes h WHERE h.hash = a.hash)) " +
      `ORDER BY +p.id DESC LIMIT ${GALLERY_SIZE}`,
  ).bind(...(blocks ? [viewer.id, viewer.id] : [])));
};

async function showcase(request, env) {
  const viewer = (await readSession(request, env))?.user ?? null;
  const posts = await galleryRows(env, viewer);
  // Asked as a guest: a tile never shows a picture that waits for approval.
  const pictures = posts.length ? await visibleAttachments(env, null, posts.map((post) => Number(post.id))) : new Map();
  const items = posts.flatMap((post) => {
    const cover = pictures.get(Number(post.id))?.find(({ status, mime }) => status === "approved" && mime !== POLY_WORLD_MIME);
    return cover ? [{
      id: Number(post.id),
      body: String(post.body ?? ""),
      authorName: String(post.username ?? ""),
      createdAt: isoTime(post.created_at),
      image: { id: String(cover.id), version: String(cover.version), mime: String(cover.mime ?? ""), flash: cover.flash },
    }] : [];
  });
  return json({ items });
}

/** GET /api/traditions/showcase. */
export const handleTraditionRoutes = routesFrom([{ path: /^\/api\/traditions\/showcase$/, GET: showcase, strict: true }]);
