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

// The Worker's side of the live connection (hub.ts is the other side):
// opening one, telling the hub that something was written, and asking it who
// is connected. All of it is optional: with no LIVE_HUB binding (self-hosted
// copies, previews) or a hub that can't answer, tabs poll like they used to.
import { assertSameOrigin, readSession } from "../core/auth.ts";
import { blockedIdList } from "../core/blocks.ts";
import { sha256Hex } from "../core/crypto.ts";
import { forumDb } from "../core/forum-db.ts";
import { HttpError, rateLimit } from "../core/http.ts";
import { ACTIVE_BAN_SQL } from "../core/visibility.ts";
import { unreadCount } from "../notifications.ts";
import type { LiveVisitor } from "./hub.ts";

export const LIVE_PATH = "/api/live";
const HUB_ORIGIN = "https://live.internal";
const PAUSE_AFTER_FAILURE_MS = 3 * 60_000;
const MEMBERS_CACHE_MS = 30_000;
const RESTING_MESSAGE = "live updates are taking a break. the page still works!";

type LiveEnv = Pick<Env, "FORUM_DB"> & { readonly LIVE_HUB?: Env["LIVE_HUB"] | undefined };
type HubStub = Pick<DurableObjectStub, "fetch">;

// The one place that picks the hub. The whole forum shares one object today;
// splitting it up (by post, by member) starts and ends here.
function liveHub(env: LiveEnv): HubStub | null {
  return env.LIVE_HUB ? env.LIVE_HUB.getByName("forum") : null;
}

// When the hub fails (its free daily allowance can run out), leave it alone
// for a few minutes instead of failing again on every write.
const pausedUntil = new WeakMap<object, number>();
const membersCache = new WeakMap<object, { readonly at: number; readonly ids: readonly number[] }>();

function resting(env: LiveEnv): boolean {
  return Boolean(env.LIVE_HUB) && Date.now() < (pausedUntil.get(env.LIVE_HUB as object) ?? 0);
}

function rest(env: LiveEnv, what: string, error: unknown): void {
  pausedUntil.set(env.LIVE_HUB as object, Date.now() + PAUSE_AFTER_FAILURE_MS);
  console.error("live connection: " + what + " failed, resting:", error instanceof Error ? error.message : "unknown");
}

// GET /api/live. worker.ts runs it after the maintenance, captcha and
// sign-in gates, outside the wrappers that rebuild a response (a 101 can't be
// rebuilt). Browsers don't apply CORS to WebSockets, so the Origin check is
// what keeps other sites from opening one with a member's cookie.
export async function openLiveConnection(request: Request, env: Env): Promise<Response> {
  const hub = liveHub(env);
  if (!hub) throw new HttpError(404, "that API endpoint doesn't exist!");
  if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    throw new HttpError(426, "this address only takes live connections.", { Upgrade: "websocket" });
  }
  assertSameOrigin(request);
  await rateLimit(request, env, "read");
  if (resting(env)) throw new HttpError(503, RESTING_MESSAGE);
  const visitor = await visitorOf(request, env);
  let answer: Response;
  try {
    // A fresh header set: nothing the visitor sent reaches the hub.
    answer = await hub.fetch(HUB_ORIGIN + "/connect", {
      headers: { Upgrade: "websocket", "X-Live-Visitor": JSON.stringify(visitor) },
    });
  } catch (error) {
    rest(env, "connecting", error);
    throw new HttpError(503, RESTING_MESSAGE);
  }
  if (answer.status !== 101) {
    throw new HttpError(answer.status === 429 ? 429 : 503, "too many live connections right now. the page still works!");
  }
  return answer;
}

async function visitorOf(request: Request, env: Env): Promise<LiveVisitor> {
  const user = (await readSession(request, env))?.user ?? null;
  if (!user) {
    const place = await sha256Hex("live:" + (request.headers.get("CF-Connecting-IP") ?? "unknown"));
    return { userId: 0, staff: false, key: "guest:" + place.slice(0, 32), blocked: [], unread: null };
  }
  const id = Number(user.id);
  const [blocked, unread] = await Promise.all([
    blockedIdList(env, id), unreadCount(env, id, user.role), touchPresence(env, id),
  ]);
  return { userId: id, staff: user.role === "owner" || user.role === "admin", key: "member:" + id, blocked, unread };
}

// A connected tab sends no heartbeat, so connecting is its one: the member
// gets a presence row (new ones follow default_hide_presence, like the
// heartbeat in api/chat.ts), and a banned member doesn't.
async function touchPresence(env: Env, userId: number): Promise<void> {
  await forumDb(env).prepare(
    "INSERT INTO presence (user_id, last_seen, invisible) SELECT ?1, ?2, " +
    "EXISTS (SELECT 1 FROM site_settings WHERE key = 'setting.default_hide_presence' AND value = 'true') " +
    "WHERE NOT " + ACTIVE_BAN_SQL("?1") + " ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen",
  ).bind(userId, Math.floor(Date.now() / 1000)).run();
}

// Writes that can't change anything a live tab shows, or that arrive all the
// time by themselves.
const QUIET_PATHS: ReadonlySet<string> = new Set(["/api/presence", "/api/vitals", "/api/client-errors"]);
// Bans, roles and blocks change who may see whom online.
const ROSTER_PATH = /^\/api\/(?:admin\/|users\/[0-9]+\/block$)/;

// Called with every finished request: a write that went through tells the hub
// to look for news. It runs after the answer and can never fail the write.
export function pokeAfterWrite(request: Request, response: Response, env: LiveEnv, ctx: ExecutionContext): void {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method) || response.status >= 400) return;
  const { pathname } = new URL(request.url);
  if (QUIET_PATHS.has(pathname) || !(pathname.startsWith("/api/") || pathname === "/mcp" || pathname === "/a2a")) return;
  const task = pokeLiveHub(env, ROSTER_PATH.test(pathname));
  if (task) ctx?.waitUntil?.(task);
}

// member: somebody who just chose to be seen online or not.
export function pokeLiveHub(env: LiveEnv, roster = false, member = 0): Promise<void> | null {
  const hub = liveHub(env);
  if (!hub || resting(env)) return null;
  return (async () => {
    try {
      const answer = await hub.fetch(HUB_ORIGIN + "/poke" + (roster ? "?roster=1" : "") + (roster && member ? "&member=" + member : ""), { method: "POST" });
      await answer.body?.cancel();
    } catch (error) {
      rest(env, "poke", error);
    }
  })();
}

// Members with an open live connection. Their tabs send no heartbeat, so the
// presence reads (api/chat.ts) add them to the ones who do.
export async function liveMemberIds(env: LiveEnv): Promise<readonly number[]> {
  const hub = liveHub(env);
  if (!hub || resting(env)) return [];
  const cached = membersCache.get(env.LIVE_HUB as object);
  if (cached && Date.now() - cached.at < MEMBERS_CACHE_MS) return cached.ids;
  try {
    const { ids } = await (await hub.fetch(HUB_ORIGIN + "/members")).json<{ ids: number[] }>();
    membersCache.set(env.LIVE_HUB as object, { at: Date.now(), ids });
    return ids;
  } catch (error) {
    rest(env, "reading who's connected", error);
    return [];
  }
}
