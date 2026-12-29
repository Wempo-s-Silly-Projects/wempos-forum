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

// The small card behind a name or avatar: GET /api/user-card/<username>.
// A closed card says who and why, and nothing else is read or sent. The
// "user-card" module (off by default) 404s the path.
import { db } from "./core/db.js";
import { edgeCachedGuestText } from "./core/edge-cache.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { memberNameFrom, readGatedMember, viewerOrGuest } from "./core/profile-gate.js";
import { publicRole } from "./core/roles.js";
import { publicChainSql } from "./core/visibility.js";

const PREFIX = "/api/user-card/";
export const BIO_EXCERPT_LENGTH = 200;
// The scan stops here, so one busy member can't make every card expensive.
export const POST_COUNT_CAP = 10000;

/** The bio on one line, cut to BIO_EXCERPT_LENGTH characters with a "…". */
export function bioExcerpt(bio) {
  const text = String(bio ?? "").replace(/\s+/gu, " ").trim();
  const chars = [...text];
  return chars.length > BIO_EXCERPT_LENGTH ? chars.slice(0, BIO_EXCERPT_LENGTH - 1).join("").trimEnd() + "…" : text;
}

const countOf = async (statement) => Number((await statement.first())?.n ?? 0);

const everyPost = (env, id) => countOf(db(env).prepare("SELECT COUNT(*) AS n FROM posts WHERE author_id = ?").bind(id));

// The same number for everyone who isn't staff or the member, so it's shared
// from the edge cache. It may lag a few minutes; it's only a number.
async function publicPosts(request, env, id) {
  const text = await edgeCachedGuestText(request, env, "/user-card-count/" + id, async () => String(await countOf(db(env).prepare(
    `SELECT COUNT(*) AS n FROM (SELECT 1 FROM posts pp WHERE pp.author_id = ? AND ${publicChainSql("pp")} LIMIT ?)`,
  ).bind(id, POST_COUNT_CAP))));
  const count = Number(text);
  return count >= 0 ? Math.min(count, POST_COUNT_CAP) : 0;
}

async function readUserCard(request, env, username) {
  const viewer = await viewerOrGuest(request, env);
  const { member, self, staff, closed } = await readGatedMember(
    env, username, viewer, ["role", "bio", "created_at", "avatar_mime", "avatar_version"],
  );
  const id = Number(member.id);
  const face = {
    id, username: member.username,
    avatarUrl: member.avatar_mime ? `/api/avatars/${id}?v=${Number(member.avatar_version ?? 0)}` : null,
  };
  if (closed) return { minimal: true, reason: closed, ...face };
  return {
    minimal: false, ...face,
    role: publicRole(member.role),
    joinedAt: new Date(Number(member.created_at) * 1000).toISOString(),
    bio: bioExcerpt(member.bio),
    postCount: staff || self ? await everyPost(env, id) : await publicPosts(request, env, id),
    self,
  };
}

export async function handleUserCardRoutes(request, env, url, path, method) {
  if (!path.startsWith(PREFIX)) return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  return json(await readUserCard(request, env, memberNameFrom(path, PREFIX)), 200, { "Cache-Control": "no-store" });
}
