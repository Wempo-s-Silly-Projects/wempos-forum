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

// The getting-started checklist in settings: GET /api/me/tutorial. Five things
// to try, ticked off once the member has done them. Nothing is stored or sent,
// and there is no bot.
//
// Each step stops at the first row of an index. "Gave a like" isn't a step
// because reactions have no index by member, so looking for one reads them all.
import { assertNotBanned, requireSignedInRead } from "./core/auth.js";
import { db } from "./core/db.js";
import { HttpError, json, rateLimit } from "./core/http.js";

const STEPS_SQL =
  "SELECT u.bio, u.avatar_mime AS avatar, " +
  "EXISTS (SELECT 1 FROM posts p WHERE p.author_id = u.id AND p.parent_id IS NULL AND p.visibility = 'public') AS post, " +
  "EXISTS (SELECT 1 FROM posts p WHERE p.author_id = u.id AND p.parent_id IS NOT NULL AND p.visibility = 'public') AS reply, " +
  "EXISTS (SELECT 1 FROM bookmarks b WHERE b.user_id = u.id) AS bookmark FROM users u WHERE u.id = ?";
const STEPS = Object.freeze(["bio", "avatar", "post", "reply", "bookmark"]);

export async function handleTutorialRoutes(request, env, url, path, method) {
  if (path !== "/api/me/tutorial") return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  const { user } = await requireSignedInRead(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "read", "tutorial:" + user.id);
  const row = await db(env).prepare(STEPS_SQL).bind(user.id).first();
  // A text counts when it isn't blank; the lookups answer 1 or 0.
  const isDone = (value) => (typeof value === "string" ? value.trim() !== "" : value === 1);
  const steps = STEPS.map((id) => ({ id, done: isDone(row?.[id]) }));
  return json({ steps, done: steps.filter(({ done }) => done).length, total: steps.length });
}
