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

// Who's online.
//   GET    /api/presence                       who's online
//   POST   /api/presence {invisible, roster}   "still here", once a minute from a tab with no live connection
import { readSession, requireUser } from "./core/auth.js";
import { blockedIdList } from "./core/blocks.js";
import { db, nowSeconds } from "./core/db.js";
import { dropGuestCopies, edgeCachedJson } from "./core/edge-cache.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { isStaffViewer } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { liveMemberIds, markPresent, pokeLiveHub } from "./live/live.js";
import { readOnline } from "./live/news.js";

// A tab says it's still there once a minute.
const ONLINE_SECONDS = 300;
const SHARED_LIST_SECONDS = 120;

/**
 * Who was here lately. Every tab asks once a minute, so visitors share one list
 * for two minutes; a ban or somebody going invisible ends it early. Somebody in a
 * block with the viewer isn't named.
 */
async function whoIsOnline(request, env, viewer) {
  const online = await edgeCachedJson(request, env, "/online", async () =>
    readOnline(db(env), await liveMemberIds(env), nowSeconds() - ONLINE_SECONDS), SHARED_LIST_SECONDS);
  const apart = new Set(viewer && !isStaffViewer(viewer) ? await blockedIdList(env, viewer.id) : []);
  return online.filter((member) => !apart.has(member.id));
}

async function roster(request, env, viewer) {
  const now = nowSeconds();
  return { now, online: await whoIsOnline(request, env, viewer) };
}

const readRoster = async (request, env) => json(await roster(request, env, (await readSession(request, env))?.user));

function readInvisible({ invisible }) {
  if (invisible === undefined) return null;
  if (invisible === true || invisible === 1) return 1;
  if (invisible === false || invisible === 0) return 0;
  throw new HttpError(400, "that presence flag is not valid.");
}

async function stillHere(request, env, ctx) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", `presence:${user.id}`);
  const body = await readJson(request);
  const invisible = readInvisible(body);
  // One request a minute instead of two: the list comes along when asked for.
  const more = body.roster === true ? await roster(request, env, user) : {};
  const stored = await markPresent(env, user.id, invisible);
  if (stored && invisible !== null) {
    await dropGuestCopies(db(env), "presence");
    // Other tabs and new visitors see the choice at once.
    const poke = pokeLiveHub(env, true, user.id);
    if (poke) ctx?.waitUntil?.(poke);
  }
  return json({ ok: true, invisible: Number(stored?.invisible ?? invisible ?? 0), ...more });
}

export const handlePresenceRoutes = routesFrom([
  { path: /^\/api\/presence$/, GET: readRoster, POST: stillHere },
]);
