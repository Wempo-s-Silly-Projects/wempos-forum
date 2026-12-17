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

// User cards (Discourse-parity D5; Discourse core's user card), rebuilt for
// this forum (no Discourse code). Clicking a name or avatar on a post opens a
// small card; this is its one read:
//   GET /api/user-card/<username>
// Same gates as the profile page, in the same order: a block pair (either
// way, non-staff) or a hidden profile (D8) or an active ban answers with the
// minimal card (id, username, avatar, why), and nothing else is read or sent:
// no role, bio, join date or count. A missing account is a plain 404.
// Visible cards carry role, join date, a short plain-text bio and one post
// count (public posts only unless it's your own card or you're staff, like
// the profile page). Off by default (the "user-card" module 404s the path).
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { blockPairExists } from "./core/blocks.ts";
import { nowSeconds } from "./core/crypto.ts";
import { edgeCachedGuestText, EDGE_TEXT_TTL_SECONDS } from "./core/edge-cache.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { profileHiddenFrom } from "./core/hidden-profile.ts";
import { publicRole } from "./core/roles.ts";
import { publicChainSql } from "./core/visibility.ts";

const PREFIX = "/api/user-card/";
const NOT_FOUND = "couldn't find that member.";
export const BIO_EXCERPT_LENGTH = 200;
// The public count is capped so one prolific member can't make every card
// open scan their whole history (the review's HIGH finding, 12-17).
export const POST_COUNT_CAP = 10000;
const NO_STORE = { "Cache-Control": "no-store" };

type Viewer = { id: number; role: string } | null;
type CardRow = {
  id: number; username: string; role: string; bio: string | null; created_at: number;
  avatar_mime: string | null; avatar_version: number | null; banned: number;
};
export type MinimalReason = "private" | "blocked" | "banned";
export type UserCard =
  | { minimal: true; reason: MinimalReason; id: number; username: string; avatarUrl: string | null }
  | { minimal: false; id: number; username: string; avatarUrl: string | null; role: string;
      joinedAt: string; bio: string; postCount: number; self: boolean };

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";

// bioExcerpt("  hi\n\nthere ") -> "hi there": one line, at most
// BIO_EXCERPT_LENGTH characters (code points), "…" when cut.
export function bioExcerpt(bio: unknown): string {
  const text = String(bio ?? "").replace(/\s+/gu, " ").trim();
  const chars = Array.from(text);
  return chars.length > BIO_EXCERPT_LENGTH ? chars.slice(0, BIO_EXCERPT_LENGTH - 1).join("").trimEnd() + "…" : text;
}

function usernameFrom(path: string): string {
  try {
    const name = decodeURIComponent(path.slice(PREFIX.length));
    if (!name || name.length > 64 || name.includes("/")) throw new Error("bad");
    return name;
  } catch {
    throw new HttpError(404, NOT_FOUND);
  }
}

async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  try {
    const session = await readSession(request, env);
    return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
  } catch {
    return null;
  }
}

const avatarUrl = (row: CardRow): string | null =>
  row.avatar_mime ? "/api/avatars/" + row.id + "?v=" + Number(row.avatar_version ?? 0) : null;

// Staff and the member themselves see every post they wrote, exact.
async function exactPostCount(env: Env, id: number): Promise<number> {
  const row = await forumDb(env).prepare("SELECT COUNT(*) AS n FROM posts WHERE author_id = ?").bind(id).first<{ n: number }>();
  return Number(row?.n ?? 0);
}

// Everyone else sees public posts only. That count is the same for every
// such viewer, so it's cached at the edge for EDGE_TEXT_TTL_SECONDS (a card
// can lag a few minutes behind a new post or a removal; it's only a number)
// and the scan stops at POST_COUNT_CAP rows.
async function publicPostCount(env: Env, request: Request | null, id: number): Promise<number> {
  const build = async (): Promise<string> => {
    const row = await forumDb(env).prepare(
      "SELECT COUNT(*) AS n FROM (SELECT 1 FROM posts pp WHERE pp.author_id = ? AND " + publicChainSql("pp") + " LIMIT ?)",
    ).bind(id, POST_COUNT_CAP).first<{ n: number }>();
    return String(Number(row?.n ?? 0));
  };
  const text = request ? await edgeCachedGuestText(request, env, "/user-card-count/" + id, build, EDGE_TEXT_TTL_SECONDS) : await build();
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, POST_COUNT_CAP) : 0;
}

// readUserCard(env, username, viewer, request) -> the card, or throws 404.
// `request` (when given) lets the public count use the edge cache.
export async function readUserCard(env: Env, username: string, viewer: Viewer, request: Request | null = null): Promise<UserCard> {
  const row = await forumDb(env).prepare(
    "SELECT id, username, role, bio, created_at, avatar_mime, avatar_version, " +
    "EXISTS (SELECT 1 FROM bans b WHERE b.user_id = users.id AND b.revoked_at IS NULL " +
    "AND (b.expires_at IS NULL OR b.expires_at > ?)) AS banned FROM users WHERE username_key = ? LIMIT 1",
  ).bind(nowSeconds(), username.toLowerCase()).first<CardRow>();
  if (!row) throw new HttpError(404, NOT_FOUND);
  const id = Number(row.id);
  const self = Boolean(viewer && viewer.id === id);
  const staff = isStaff(viewer);
  const minimal = (reason: MinimalReason): UserCard => ({ minimal: true, reason, id, username: row.username, avatarUrl: avatarUrl(row) });
  if (viewer && !staff && !self && await blockPairExists(env, viewer.id, id)) return minimal("blocked");
  if (await profileHiddenFrom(env, viewer, id)) return minimal("private");
  if (Number(row.banned) === 1 && !staff && !self) return minimal("banned");
  const postCount = staff || self ? await exactPostCount(env, id) : await publicPostCount(env, request, id);
  return {
    minimal: false, id, username: row.username, avatarUrl: avatarUrl(row), role: publicRole(row.role),
    joinedAt: new Date(Number(row.created_at) * 1000).toISOString(), bio: bioExcerpt(row.bio),
    postCount, self,
  };
}

export async function handleUserCardRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (!url.pathname.startsWith(PREFIX)) return null;
  if (request.method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const card = await readUserCard(env, usernameFrom(url.pathname), await viewerOf(request, env), request);
  return json(card, 200, NO_STORE);
}
