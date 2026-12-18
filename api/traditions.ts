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

// Community traditions (wave 2026-11-21-14), a read-only route over data the
// forum already holds — nothing new is stored or tracked. (The Question of
// the Day route, GET /api/traditions/qotd, was removed on Wempo's call; posts
// that open with "QOTD" are just ordinary threads now.)
//   GET /api/traditions/showcase — the showcase gallery: the newest showcase
//     roots carrying an approved, unrevoked image, each with its first image
//     as the cover.
// Visibility law, enforced in SQL: public roots only (hidden stays
// off even for staff and the author — these are public surfaces), no author
// with an active ban (read-time), and block pairs dropped both ways for
// signed-in members (staff bypass, like every feed list).
import { forumDb } from "./core/forum-db.ts";
import { attachmentRowsForView } from "./attachments.ts";
import { readSession, type SessionUser } from "./core/auth.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { HttpError, json } from "./core/http.ts";
import { banFilterSql } from "./posts-feed.ts";
import { maskedExcerpt } from "./core/spoilers.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";

export const SHOWCASE_GALLERY_LIMIT = 24;
export const SHOWCASE_BOARD = "showcase";
// Server-side previews (tag listings): spoilers are
// masked BEFORE the cut, whitespace flattened.
export const PREVIEW_EXCERPT_MAX = 200;
const ROUTES = new Set(["/api/traditions/showcase"]);

const isoFromSeconds = (seconds: unknown): string => new Date(Number(seconds) * 1000).toISOString();
export const previewExcerpt = (body: unknown): string => maskedExcerpt(String(body ?? ""), PREVIEW_EXCERPT_MAX).replace(/\s+/g, " ").trim();

export async function readViewer(request: Request, env: Env) {
  const session = await readSession(request, env);
  return session && session.user ? session.user : null;
}

// The shared root filter: public, author not actively banned, no block pair.
export function visibleRootSql(viewer: SessionUser | null): { sql: string; values: unknown[] } {
  const blockClause = viewerBlockFilterSql(viewer, "p.author_id");
  return {
    sql: "p.parent_id IS NULL AND p.visibility = 'public' AND " + banFilterSql("p") +
      unlistedFilterSql("p.id", viewer) + blockClause + " ",
    values: blockClause && viewer ? [viewer.id, viewer.id] : [],
  };
}

export async function showcaseGallery(env: Env, viewer: SessionUser | null) {
  const visible = visibleRootSql(viewer);
  const rows = (await forumDb(env).prepare(
    "SELECT p.id, p.body, p.created_at, u.username FROM posts p JOIN users u ON u.id = p.author_id WHERE " +
    visible.sql + "AND p.board = ? AND EXISTS (SELECT 1 FROM attachments a WHERE a.post_id = p.id " +
    "AND a.status = 'approved' AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes rh WHERE rh.hash = a.hash)) " +
    "ORDER BY p.id DESC LIMIT " + SHOWCASE_GALLERY_LIMIT,
  ).bind(...visible.values, SHOWCASE_BOARD).all<Record<string, unknown>>()).results || [];
  if (!rows.length) return [];
  // Anonymous view: approved rows only, with the shared revocation and
  // byte-existence filters — a tile never points at an image that 404s.
  const images = await attachmentRowsForView(forumDb(env), rows.map((row) => Number(row.id)), null);
  return rows.flatMap((row) => {
    const cover = (images.get(Number(row.id)) || []).find((image: Record<string, unknown>) => image.status === "approved");
    if (!cover) return [];
    return [{
      id: Number(row.id),
      body: String(row.body ?? ""),
      authorName: String(row.username ?? ""),
      createdAt: isoFromSeconds(row.created_at),
      image: { id: String(cover.id), version: String(cover.version), mime: String(cover.mime ?? "") },
    }];
  });
}

export async function handleTraditionRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (!ROUTES.has(path)) return null;
  if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
  const viewer = await readViewer(request, env);
  return json({ items: await showcaseGallery(env, viewer) });
}
