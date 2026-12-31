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

// The Worker's side of the live connection (hub.js is the other side): opening
// one, telling the hub that something was written, and asking who's connected.
// All of it is optional: with no LIVE_HUB binding, or a hub that can't answer,
// tabs poll.
import { assertSameOrigin, networkKey, readSession } from "../core/auth.js";
import { blockedIdList } from "../core/blocks.js";
import { sha256Hex } from "../core/crypto.js";
import { db, nowSeconds } from "../core/db.js";
import { HttpError, fail, rateLimit } from "../core/http.js";
import { isAdminOrOwner } from "../core/roles.js";
import { ACTIVE_BAN_SQL } from "../core/visibility.js";
import { unreadCount } from "../notifications.js";
import { pokeReady } from "../ready/ready.js";

export const LIVE_PATH = "/api/live";
const HUB_ORIGIN = "https://live.internal";
const REST_MS = 3 * 60_000;
const MEMBERS_CACHE_MS = 30_000;
const RESTING_MESSAGE = "live updates are taking a break. the page still works!";

// When the hub fails (its free daily allowance can run out), it's left alone
// for a few minutes instead of failing again on every write.
const restingUntil = new WeakMap();
const membersCache = new WeakMap();

const isResting = (env) => Date.now() < (restingUntil.get(env.LIVE_HUB) ?? 0);

function rest(env, what, error) {
  restingUntil.set(env.LIVE_HUB, Date.now() + REST_MS);
  console.error(`live connection: ${what} failed, resting:`, error instanceof Error ? error.message : "unknown");
}

// The one place that picks the hub: today the whole forum shares one.
const askHub = (env, path, init) => env.LIVE_HUB.getByName("forum").fetch(HUB_ORIGIN + path, init);

// Browsers don't apply CORS to WebSockets, so the Origin check is what keeps
// another site from opening one with a member's cookie. worker.js calls this
// after the gates, and outside the wrappers that rebuild a response: a 101
// can't be rebuilt.
export async function openLiveConnection(request, env) {
  if (!env.LIVE_HUB) fail(404, "api_not_found");
  if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    throw new HttpError(426, "this address only takes live connections.", { headers: { Upgrade: "websocket" } });
  }
  assertSameOrigin(request);
  await rateLimit(request, env, "read");
  if (isResting(env)) throw new HttpError(503, RESTING_MESSAGE);
  const visitor = await describeVisitor(request, env);
  let answer;
  try {
    // Fresh headers: nothing the visitor sent, cookies included, goes along.
    answer = await askHub(env, "/connect", { headers: { Upgrade: "websocket", "X-Live-Visitor": JSON.stringify(visitor) } });
  } catch (error) {
    rest(env, "connecting", error);
    throw new HttpError(503, RESTING_MESSAGE);
  }
  if (answer.status !== 101) {
    throw new HttpError(answer.status === 429 ? 429 : 503, "too many live connections right now. the page still works!");
  }
  return answer;
}

async function describeVisitor(request, env) {
  const user = (await readSession(request, env))?.user;
  if (!user) {
    const place = await sha256Hex("live:" + networkKey(request.headers.get("CF-Connecting-IP") ?? "unknown"));
    return { userId: 0, staff: false, key: "guest:" + place.slice(0, 32), blocked: [], unread: null };
  }
  const userId = Number(user.id);
  const [blocked, unread] = await Promise.all([
    blockedIdList(env, userId), unreadCount(env, userId, user.role), markPresent(env, userId),
  ]);
  return { userId, staff: isAdminOrOwner(user.role), key: "member:" + userId, blocked, unread };
}

/**
 * Notes that a member is here. A connected tab sends no heartbeat, so
 * connecting is its one. Answers { invisible }, or null for a banned member,
 * who gets no presence row. With no `invisible` (1 or 0) the setting stays.
 */
export const markPresent = (env, userId, invisible = null) => db(env).prepare(
  `INSERT INTO presence (user_id, last_seen, invisible)
   SELECT ?1, ?2, COALESCE(?3, CASE WHEN EXISTS (SELECT 1 FROM site_settings WHERE key = 'setting.default_hide_presence' AND value = 'true') THEN 1 ELSE 0 END)
   WHERE NOT ${ACTIVE_BAN_SQL("?1")}
   ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen, invisible = COALESCE(?3, presence.invisible) RETURNING invisible`,
).bind(userId, nowSeconds(), invisible).first();

const READING = new Set(["GET", "HEAD", "OPTIONS"]);
// Writes that can't change anything a live tab shows. (/a2a only reads, so it never counts.)
const QUIET_PATHS = new Set(["/api/presence", "/api/vitals", "/api/client-errors"]);
// Bans, roles and blocks change who sees whom online.
const ROSTER_PATH = /^\/api\/(?:admin\/|users\/[0-9]+\/block$)/;

// Called with every finished request: a write that went through tells the hub
// to look for news, after the answer, so it can never fail the write.
export function pokeAfterWrite(request, response, env, ctx) {
  const wentThrough = response.status < 400;
  // One that broke halfway may have hidden something already.
  if (READING.has(request.method) || (!wentThrough && response.status < 500)) return;
  const { pathname } = new URL(request.url);
  const canChangeSomething = pathname.startsWith("/api/") || pathname === "/mcp";
  if (!canChangeSomething || QUIET_PATHS.has(pathname)) return;
  for (const poke of [wentThrough && pokeLiveHub(env, ROSTER_PATH.test(pathname)), pokeReady(env)]) if (poke) ctx?.waitUntil?.(poke);
}

// A promise that never rejects, or null when there's no hub to tell.
// member: the id of somebody who just chose to be seen online or not.
export function pokeLiveHub(env, roster = false, member = 0) {
  if (!env.LIVE_HUB || isResting(env)) return null;
  return askHub(env, "/poke" + (roster ? "?roster=1" : "") + (roster && member ? `&member=${member}` : ""), { method: "POST" })
    .then((answer) => answer.body?.cancel())
    .catch((error) => rest(env, "poke", error));
}

// Members with an open live connection. Their tabs send no heartbeat, so the
// presence reads add them to the ones who do.
export async function liveMemberIds(env) {
  if (!env.LIVE_HUB || isResting(env)) return [];
  const cached = membersCache.get(env.LIVE_HUB);
  if (cached && Date.now() - cached.at < MEMBERS_CACHE_MS) return cached.ids;
  try {
    const { ids } = await (await askHub(env, "/members")).json();
    membersCache.set(env.LIVE_HUB, { at: Date.now(), ids });
    return ids;
  } catch (error) {
    rest(env, "reading who's connected", error);
    return [];
  }
}
