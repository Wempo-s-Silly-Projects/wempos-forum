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

// Boot reads, started early. index.html loads this module (no imports) next
// to app.js, so the reads every first paint waits on (the English strings,
// the session, setup status, the build stamp) go out as soon as the page is
// parsed instead of after app.js's whole module graph has arrived (site
// health 2026-12-16: on a throttled phone that was ~3.5 s of dead time).
// Each early answer is handed out ONCE, to the first api() / i18n read of the
// same path; anyone after that fetches as before, so nothing is reused stale.
// A sign-in ticket in the URL (?wt=) changes the session during boot, so the
// session read is left to the normal path then.

const LOCALE_CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
// An answer nobody took in this long is dropped, so a page that never asked
// for it (say "/" turned into the setup page) can't hand it out stale later.
export const EARLY_TTL_MS = 15_000;
const started = new Map<string, { readonly at: number; readonly reply: Promise<Response | null> }>();

// The boot island (api/boot-island.ts): the document request already
// answered the start-up reads and put them in
// <script type="application/json" id="boot-data">, keyed by path. Each answer is handed out once like an
// early read, so a page view costs one Worker request.
export const BOOT_ISLAND_ID = "boot-data";
const NULL_BODY = new Set([204, 205, 304]);
interface IslandDoc { getElementById(id: string): { readonly textContent: string | null } | null }

export function seedFromIsland(doc: IslandDoc | null | undefined, now: number = Date.now()): string[] {
  let entries: unknown;
  try {
    entries = JSON.parse(doc?.getElementById(BOOT_ISLAND_ID)?.textContent ?? "null");
  } catch {
    return [];
  }
  if (!entries || typeof entries !== "object") return [];
  const seeded: string[] = [];
  for (const [key, entry] of Object.entries(entries as Record<string, unknown>)) {
    const { s, t, b } = (entry ?? {}) as { s?: unknown; t?: unknown; b?: unknown };
    if (started.has(key) || typeof b !== "string" || !Number.isInteger(s) || (s as number) < 200 || (s as number) > 599 || NULL_BODY.has(s as number)) continue;
    const headers = { "Content-Type": typeof t === "string" && t ? t : "application/json" };
    started.set(key, { at: now, reply: Promise.resolve(new Response(b, { status: s as number, headers })) });
    seeded.push(key);
  }
  return seeded;
}

type FetchJson = (path: string) => Promise<Response>;
const fetchJson: FetchJson = (path) => fetch(path, { headers: { Accept: "application/json" }, credentials: "same-origin" });

export function startEarly(paths: Iterable<string>, fetchImpl: FetchJson = fetchJson): void {
  for (const path of paths) {
    if (started.has(path)) continue;
    // A failed early read resolves to null: the caller then fetches itself.
    started.set(path, { at: Date.now(), reply: Promise.resolve().then(() => fetchImpl(path)).catch(() => null) });
  }
}

// The early Response promise for this exact path, once; null otherwise.
export function takeEarly(path: string): Promise<Response | null> | null {
  const pending = started.get(path);
  if (!pending) return null;
  started.delete(path);
  return Date.now() - pending.at > EARLY_TTL_MS ? null : pending.reply;
}

// `held`: the service worker serves this page from its own build, so the build
// stamp needs no asking (build-guard.ts createVersionProbe).
export function bootPaths(loc: { readonly search?: string } | null | undefined, storedLocale: unknown, held = false): string[] {
  const paths = ["/locales/en.json", "/api/setup/status", ...(held ? [] : ["/api/version"])];
  if (typeof storedLocale === "string" && storedLocale !== "en" && LOCALE_CODE.test(storedLocale)) {
    paths.push(`/locales/${encodeURIComponent(storedLocale)}.json`);
  }
  const params = new URLSearchParams(loc?.search || "");
  if (!params.has("wt")) paths.push("/api/session");
  return paths;
}

// Home feed (site health round 3, 2026-12-17): on "/" the feed read is the
// LCP's last wait, so it starts here too. The path must be exactly the one
// renderHomeRoute asks for (router.ts withFeedView + feed-views.ts), or the
// early read is a wasted D1 read: search, ?settings, a sign-in ticket and the
// top-menu module (its default_homepage can pick the view) are left alone.
interface MetaDoc { readonly querySelector?: (selector: string) => { getAttribute(name: string): string | null } | null }
export function homeFeedPath(
  loc: { readonly pathname?: string; readonly search?: string } | null | undefined, doc: MetaDoc | null | undefined,
): string | null {
  if (loc?.pathname !== "/") return null;
  const params = new URLSearchParams(loc.search || "");
  if (params.has("wt") || params.has("settings") || (params.get("q")?.trim() ?? "")) return null;
  const view = params.get("view");
  if (view === "new") return "/api/posts?sort=new";
  if (view === "latest") return "/api/posts";
  const modulesOn = doc?.querySelector?.('meta[name="site-modules-on"]')?.getAttribute("content") ?? "";
  return modulesOn.split(",").map((id) => id.trim()).includes("top-menu") ? null : "/api/posts";
}

// Search (page speed 2026-12-26): the read renderHomeRoute makes for "/?q=".
// Written out here because this module imports nothing; the since/sort values
// are router.ts SEARCH_SINCE / SEARCH_SORTS minus their defaults, and
// tests/first-screen.test.ts pins this to search-filters.ts searchApiPath.
const SEARCH_WINDOWS = ["week", "month", "year"];
export function searchPath(loc: { readonly pathname?: string; readonly search?: string } | null | undefined): string | null {
  if (loc?.pathname !== "/") return null;
  const params = new URLSearchParams(loc.search || "");
  const query = params.get("q")?.trim() ?? "";
  if (!query || params.has("wt")) return null;
  const read = new URLSearchParams({ q: query, in: "replies" });
  const since = params.get("since") ?? "";
  if (SEARCH_WINDOWS.includes(since)) read.set("since", since);
  if (params.get("sort") === "new") read.set("sort", "new");
  return "/api/search?" + read.toString();
}

// Thread pages (page speed 2026-12-26): the server already painted the
// opening post (api/first-screen.ts); the app's own read of it starts here
// too, so it paints its full card without one more wait. Exactly the path
// renderPostRoute asks for.
export function threadPath(loc: { readonly pathname?: string } | null | undefined): string | null {
  const match = /^\/posts\/(\d+)$/.exec(loc?.pathname ?? "");
  const id = match ? Number(match[1]) : NaN;
  return Number.isSafeInteger(id) && id > 0 ? "/api/posts/" + String(id) : null;
}

// Profiles and boards (page speed 2026-12-26): what renderProfileRoute and
// renderCategoryRoute (feed-views.ts feedViewQuery) ask for; pinned by
// tests/first-screen.test.ts.
export function profilePath(loc: { readonly pathname?: string } | null | undefined): string | null {
  const match = /^\/users\/([^/]+)$/.exec(loc?.pathname ?? "");
  if (!match) return null;
  try { return "/api/users/" + encodeURIComponent(decodeURIComponent(match[1] ?? "")); } catch { return null; }
}

export function boardFeedPath(loc: { readonly pathname?: string; readonly search?: string } | null | undefined): string | null {
  const board = /^\/c\/([a-z0-9-]+)$/.exec(loc?.pathname ?? "")?.[1];
  if (!board) return null;
  const newest = board !== "suggestions" && new URLSearchParams(loc?.search || "").get("view") === "new";
  return "/api/posts?board=" + board + (newest ? "&sort=new" : "");
}

function readStoredLocale(): string | null {
  try { return globalThis.localStorage?.getItem("wempo-locale") ?? null; } catch { return null; }
}

if (typeof globalThis.document !== "undefined" && typeof globalThis.fetch === "function") {
  // Already answered by the document: startEarly skips those paths.
  seedFromIsland(globalThis.document);
  startEarly(bootPaths(globalThis.location, readStoredLocale(), Boolean(globalThis.document.documentElement?.dataset?.heldBuild)));
  const known = threadPath(globalThis.location) ?? searchPath(globalThis.location)
    ?? profilePath(globalThis.location) ?? boardFeedPath(globalThis.location);
  if (known) startEarly([known]);
  // The worker stamps its metas just before </head>, below this script, so
  // the feed waits for the parse to end. readyState turns "interactive"
  // before deferred modules (app.js) run, so api() still finds it.
  const startFeed = () => {
    const path = homeFeedPath(globalThis.location, globalThis.document);
    if (path) startEarly([path]);
  };
  if (globalThis.document.readyState === "loading") globalThis.document.addEventListener("readystatechange", startFeed, { once: true });
  else startFeed();
}
