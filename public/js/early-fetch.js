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

// The first page's requests, sent before the rest of the scripts arrive.
// index.html loads this small file on its own, so it imports nothing. Every
// answer is handed out once; whoever asks after that makes a fresh request.

const KEPT_MS = 15_000;
const LOCALE_CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/;
const EMPTY_STATUS = new Set([204, 205, 304]);
const SAME_FOR_ALL = ["/api/version", "/api/emoji", "/api/setup/status"];
const waiting = new Map();

const put = (path, reply) => { if (!waiting.has(path)) waiting.set(path, { at: Date.now(), reply }); };

/** The early answer for this exact address, once: a promise of a Response (or of null when it failed), else null. */
export function takeEarly(path) {
  const entry = waiting.get(path);
  waiting.delete(path);
  return entry && Date.now() - entry.at <= KEPT_MS ? entry.reply : null;
}

/** Answers the server already wrote into the page: { address: { s: status, t: type, b: body } }. only: just these. */
export function takeFromPage(text, only = null) {
  let answers = null;
  try {
    answers = JSON.parse(text || "null");
  } catch {
    // Then they're fetched like any other.
  }
  for (const [path, answer] of Object.entries(answers ?? {})) {
    if (only && !only.includes(path)) continue;
    const { s: status, t: type, b: body } = answer ?? {};
    if (typeof body !== "string" || !Number.isInteger(status) || status < 200 || status > 599 || EMPTY_STATUS.has(status)) continue;
    put(path, Promise.resolve(new Response(body, { status, headers: { "Content-Type": type || "application/json" } })));
  }
}

export function startEarly(paths) {
  for (const path of paths) {
    if (waiting.has(path)) continue;
    put(path, fetch(path, { headers: { Accept: "application/json" }, credentials: "same-origin" }).catch(() => null));
  }
}

/** What every page needs. */
export function startPaths(storedLocale) {
  const paths = ["/locales/en.json", "/api/setup/status", "/api/version", "/api/session"];
  if (storedLocale && storedLocale !== "en" && LOCALE_CODE.test(storedLocale)) paths.push(`/locales/${encodeURIComponent(storedLocale)}.json`);
  return paths;
}

/** The home feed's address, or null when this isn't the plain home page. Must match what the home page asks for. */
export function homeFeedPath(pathname, search, modulesOn) {
  const params = new URLSearchParams(search);
  if (pathname !== "/" || params.has("settings") || params.get("q")?.trim()) return null;
  if (params.get("view") === "new") return "/api/posts?sort=new";
  // The top menu module can make another list the home page.
  return params.get("view") !== "latest" && modulesOn.includes("top-menu") ? null : "/api/posts";
}

function storedLocale() {
  try {
    return localStorage.getItem("wempo-locale") ?? "";
  } catch {
    return "";
  }
}

if (globalThis.document) {
  // A ready page has a guest's answers (js/core/ready.js reads them). A member
  // only shares a few of those.
  const { ready, readyUse } = document.documentElement.dataset;
  const isGuest = ready === "guest";
  if (!isGuest) takeFromPage(document.getElementById("boot-data")?.textContent, ready ? SAME_FOR_ALL : null);
  startEarly(startPaths(storedLocale()).filter((path) => !isGuest || !path.startsWith("/api/")));
  // The switched-on features are written at the end of <head>, after this script.
  const startFeed = () => {
    const on = document.querySelector('meta[name="site-modules-on"]')?.content ?? "";
    const path = homeFeedPath(location.pathname, location.search, on.split(","));
    if (path) startEarly([path]);
  };
  // On a ready page a guest has it already, and "ask" doesn't know yet who wants it.
  const wantsFeed = !ready || ready === "member" || (isGuest && readyUse === "no");
  if (wantsFeed && document.readyState === "loading") document.addEventListener("readystatechange", startFeed, { once: true });
  else if (wantsFeed) startFeed();
}
