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

// The boot island (request budget, docs/request-budget.md): one Worker
// request per page view. The reads every page makes on start-up (setup
// status, build stamp, session, community emoji, who's online, moderation
// notices, the page's own posts) used to be 6-10 separate Worker requests
// after the document. Now the document request answers them in-process,
// through the SAME answerRequest path a browser fetch takes (maintenance,
// Anubis, login_required, feedback counts all apply), and ships the answers
// in a <script type="application/json"> island. early-fetch.js hands each
// answer out once, to the first api() read of the same path; a path the
// page doesn't ask for just expires, a path missing from the island is
// fetched as before. Nothing a viewer sees changes.
//
// The document stays Cache-Control: no-store and is built per request, so a
// member's answers can never reach anyone else; guest JSON keeps using its
// guest-only edge cache inside the API handlers (api/core/edge-cache.ts).

import { BOOT_ISLAND_ID, PRESENCE_BEAT_KEY, homeFeedPath } from "../src/client/early-fetch.ts";
import { robotUserAgent } from "./core/crawler-budget.ts";

// The island goes right before this tag, so it is parsed before
// early-fetch.js can run; documents without it (offline, maintenance, static
// pages) get no island.
export const BOOT_ISLAND_ANCHOR = '<script type="module" async src="/js/early-fetch.js"></script>';
export { BOOT_ISLAND_ID, PRESENCE_BEAT_KEY };

export type AnswerRequest = (request: Request) => Promise<Response>;
export interface IslandEntry { readonly s: number; readonly t: string; readonly b: string }
export interface BootIsland { readonly entries: Readonly<Record<string, IslandEntry>>; readonly setCookies: readonly string[] }
interface RouteLike { readonly name: string; readonly id?: unknown; readonly board?: unknown; readonly view?: unknown }

// Robots never run the page's scripts, so building answers for them would
// only spend D1 rows (docs/crawler-budget.md). HEAD has no body to carry it.
export function wantsBootIsland(request: Request, html: string): boolean {
  return request.method === "GET" && html.includes(BOOT_ISLAND_ANCHOR) && !robotUserAgent(request);
}

// The heartbeat writes, so it only rides a navigation the browser itself says
// came from this site or from the address bar (never a cross-site link, a
// prefetch or a prerender). Anything else leaves it to who-online's own POST.
export function mayBeatPresence(request: Request): boolean {
  const site = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  const mode = (request.headers.get("Sec-Fetch-Mode") || "").toLowerCase();
  const purpose = request.headers.get("Sec-Purpose") || request.headers.get("Purpose");
  return (site === "same-origin" || site === "none") && mode === "navigate" && !purpose;
}

// The GET paths every start-up asks for, exactly as the client spells them
// (early-fetch.ts bootPaths, community-emoji.ts, who-online.ts).
export function commonBootPaths(url: URL): string[] {
  const paths = ["/api/setup/status", "/api/version", "/api/emoji"];
  if (!url.searchParams.has("wt")) paths.push("/api/session");
  return paths;
}

// The page's own first read (routes/feed.ts, routes/post.ts). null: the route
// fetches nothing predictable (or the top-menu module may pick the view).
export function routeDataPath(url: URL, route: RouteLike, modulesOn: readonly string[]): string | null {
  if (route.name === "home") {
    const doc = { querySelector: () => ({ getAttribute: () => modulesOn.join(",") }) };
    return homeFeedPath(url, doc);
  }
  if (route.name === "category" && typeof route.board === "string") {
    return "/api/posts?board=" + encodeURIComponent(route.board) + (route.view === "new" ? "&sort=new" : "");
  }
  if (route.name === "post" && Number.isSafeInteger(route.id)) return "/api/posts/" + String(route.id);
  return null;
}

function subRequest(request: Request, path: string, init: { method?: string; body?: string; csrf?: string } = {}): Request {
  const headers = new Headers(request.headers);
  for (const name of ["If-None-Match", "If-Modified-Since", "Range", "Sec-Fetch-User", "Upgrade-Insecure-Requests"]) headers.delete(name);
  headers.set("Accept", "application/json");
  // What the page's own fetch() would send.
  headers.set("Sec-Fetch-Site", "same-origin");
  headers.set("Sec-Fetch-Mode", "cors");
  headers.set("Sec-Fetch-Dest", "empty");
  const method = init.method ?? "GET";
  if (method !== "GET") {
    headers.set("Origin", new URL(request.url).origin);
    headers.set("Content-Type", "application/json");
    if (init.csrf) headers.set("X-CSRF-Token", init.csrf);
  }
  const cf = (request as { cf?: unknown }).cf;
  return new Request(new URL(path, request.url), {
    method, headers, ...(init.body === undefined ? {} : { body: init.body }), ...(cf ? { cf } : {}),
  } as RequestInit);
}

async function capture(answer: AnswerRequest, request: Request, setCookies: string[]): Promise<IslandEntry | null> {
  try {
    const response = await answer(request);
    const cookies = response.headers.getSetCookie?.() ?? [];
    setCookies.push(...cookies);
    const type = response.headers.get("Content-Type") || "";
    // Only JSON answers are replayed; anything else the page fetches itself.
    if (!type.includes("json")) {
      await response.body?.cancel();
      return null;
    }
    return { s: response.status, t: type, b: await response.text() };
  } catch {
    return null;
  }
}

function parsed(entry: IslandEntry | null | undefined): Record<string, unknown> | null {
  if (!entry || entry.s !== 200) return null;
  try {
    const value: unknown = JSON.parse(entry.b);
    return value && typeof value === "object" ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

// Thread tags (routes/post.ts appendThreadTags): root posts only; the full
// tag list too when the viewer may edit them (staff or the author).
function threadTagPaths(post: Record<string, unknown> | null, viewer: Record<string, unknown> | null): string[] {
  if (!post || post.parent || !Number.isSafeInteger(Number(post.id))) return [];
  const paths = ["/api/posts/" + String(Number(post.id)) + "/tags"];
  const author = post.author as { id?: unknown } | null | undefined;
  const staff = viewer?.role === "owner" || viewer?.role === "admin";
  if (viewer && (staff || Number(author?.id) === Number(viewer.id))) paths.push("/api/tags");
  return paths;
}

export async function buildBootIsland(
  request: Request, url: URL, route: RouteLike, modulesOn: readonly string[], answer: AnswerRequest,
): Promise<BootIsland> {
  const entries: Record<string, IslandEntry> = {};
  const setCookies: string[] = [];
  const get = async (path: string): Promise<IslandEntry | null> => {
    const entry = await capture(answer, subRequest(request, path), setCookies);
    if (entry) entries[path] = entry;
    return entry;
  };
  const dataPath = routeDataPath(url, route, modulesOn);
  const common = commonBootPaths(url);
  const [, sessionEntry, dataEntry] = await Promise.all([
    Promise.all(common.filter((path) => path !== "/api/session").map(get)),
    common.includes("/api/session") ? get("/api/session") : Promise.resolve(null),
    dataPath ? get(dataPath) : Promise.resolve(null),
  ]);
  const session = parsed(sessionEntry);
  const user = session?.user && typeof session.user === "object" ? session.user as Record<string, unknown> : null;
  const later: Promise<unknown>[] = threadTagPaths(route.name === "post" ? parsed(dataEntry) : null, user).map(get);
  if (session && !user) {
    // Guests read the roster (who-online.ts readRoster).
    later.push(get("/api/presence"));
  } else if (user) {
    // Moderation notices (app.ts showModNotices) on every signed-in boot.
    later.push(get("/api/me/cases"));
    // Members' roster rides the heartbeat (who-online.ts beatAndReadRoster).
    if (mayBeatPresence(request) && typeof session?.csrfToken === "string") {
      later.push(capture(answer, subRequest(request, "/api/presence", {
        method: "POST", body: JSON.stringify({ roster: true }), csrf: session.csrfToken,
      }), setCookies).then((entry) => { if (entry) entries[PRESENCE_BEAT_KEY] = entry; }));
    }
  }
  await Promise.all(later);
  return { entries, setCookies };
}

// JSON inside <script>: every "<", ">" and "&" becomes a \u escape (so no
// "</script" or "<!--" can ever appear), plus the two JS line separators.
export function islandScript(entries: Readonly<Record<string, IslandEntry>>): string {
  const json = JSON.stringify(entries)
    .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `<script type="application/json" id="${BOOT_ISLAND_ID}">${json}</script>`;
}
