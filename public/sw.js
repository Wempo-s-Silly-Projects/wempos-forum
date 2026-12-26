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

// Batch K: the forum's service worker, hand-written (Workbox needs a build
// step this repo does not have). Registered as /sw.js?build=<deploy stamp>,
// so each deploy installs a new worker with a new cache and drops the old.
// - Static assets (scripts, styles, locale tables, icons) are cached on first
//   use and then served from the cache for fast repeat loads.
// - /api/* is never touched: requests go straight to the network and no API
//   answer is ever stored (they can carry personal data).
// - Pages are never cached (the HTML can carry personal data); a navigation
//   that fails offline gets the static offline page instead.
"use strict";

const BUILD = new URL(self.location.href).searchParams.get("build") || "unversioned";
const CACHE_PREFIX = "forum-static-";
const CACHE_NAME = CACHE_PREFIX + BUILD;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/styles.css", "/responsive.css"];
const STATIC_PREFIXES = ["/js/", "/locales/", "/icons/"];
const STATIC_FILES = new Set(["/styles.css", "/responsive.css", "/og-image.png", "/og-image.svg"]);

function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith("/api/")) return false;
  return STATIC_FILES.has(url.pathname) || STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

// Only a plain, successful, same-origin answer that the server allows to be
// stored, and never an HTML document.
function isStorable(response) {
  if (!response || !response.ok || (response.type && response.type !== "basic" && response.type !== "default")) return false;
  const cacheControl = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (/no-store|private/.test(cacheControl)) return false;
  return !(response.headers.get("Content-Type") || "").toLowerCase().includes("text/html");
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isStorable(response)) await cache.put(request, response.clone());
  return response;
}

// ES modules must stay in one deploy's graph. Their URLs are intentionally
// stable, so cache-first can combine an old dependency with a new importer
// after a deploy (for example, render.js importing vendorIcon from icons.js).
// Revalidate every script with the network; retain a last-known-good copy only
// as an offline fallback.
async function networkFirstScript(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(new Request(request, { cache: "no-cache" }));
    if (isStorable(response)) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

async function networkOrOffline(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const offline = await caches.match(OFFLINE_URL);
    if (offline) return offline;
    throw error;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    event.respondWith(networkOrOffline(request));
    return;
  }
  // Translations follow the same rule: the first page load after a deploy is
  // still run by the previous worker, and a cache-first en.json there paints
  // the new build's keys raw (modules.label.captcha in 5.97.2).
  if (url.pathname.startsWith("/js/") || url.pathname.startsWith("/locales/")) {
    event.respondWith(networkFirstScript(request));
    return;
  }
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
});

// ===========================================================================
// Push notifications (phone notifications, api/push.ts). Self-contained:
// keep this whole section at the END of the file and don't reuse anything
// from the caching part above (or let that part reuse anything here).
// - The server sends an encrypted JSON payload {type, actor?, text?,
//   picture?, url, tag}; private-message payloads only carry the sender and
//   text when the member asked for that (default: neither).
// - The words come from the settings page in the member's language (posted
//   as "forum-push-strings") and live in their own cache, which the
//   build-named static cache cleanup above never deletes. English if none.
// - A tap opens the payload's same-origin path (focusing a tab already there).
// ===========================================================================
const PUSH_WORDS_CACHE = "forum-push-strings";
const PUSH_WORDS_KEY = "/__forum-push-strings.json";
const PUSH_WORD_NAMES = ["title", "reply", "mention", "thread", "dm", "dmFrom", "picture", "test"];
const PUSH_FALLBACK_WORDS = {
  title: "Wempo's Forum",
  reply: "{name} replied to you",
  mention: "{name} mentioned you",
  thread: "{name} posted in a thread you follow",
  dm: "you've got a new private message",
  dmFrom: "new message from {name}",
  picture: "sent a picture",
  test: "phone notifications are working :3",
};

function pushCleanWords(raw) {
  const words = {};
  if (!raw || typeof raw !== "object") return words;
  for (const name of PUSH_WORD_NAMES) {
    const value = raw[name];
    if (typeof value === "string" && value.trim() && value.length <= 200) words[name] = value;
  }
  return words;
}

async function pushWords() {
  try {
    const cache = await caches.open(PUSH_WORDS_CACHE);
    const stored = await cache.match(PUSH_WORDS_KEY);
    return { ...PUSH_FALLBACK_WORDS, ...(stored ? pushCleanWords(await stored.json()) : {}) };
  } catch {
    return { ...PUSH_FALLBACK_WORDS };
  }
}

const pushFill = (template, name) => String(template).split("{name}").join(String(name || "").slice(0, 40));

// Only a same-origin path ("/posts/1", "/?settings"), never another site.
function pushSafePath(url) {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//") || url.includes("\\")) return "/";
  try {
    const resolved = new URL(url, self.location.origin);
    return resolved.origin === self.location.origin ? resolved.pathname + resolved.search + resolved.hash : "/";
  } catch {
    return "/";
  }
}

function pushText(data, words) {
  const actor = typeof data.actor === "string" ? data.actor : "";
  const text = typeof data.text === "string" ? data.text.slice(0, 200) : "";
  switch (data.type) {
    case "reply":
    case "mention":
    case "thread":
      return { title: words.title, body: pushFill(words[data.type], actor) };
    case "dm":
      if (actor && (text || data.picture === true)) return { title: pushFill(words.dmFrom, actor), body: text || words.picture };
      return { title: words.title, body: actor ? pushFill(words.dmFrom, actor) : words.dm };
    case "test":
      return { title: words.title, body: words.test };
    default:
      return { title: words.title, body: words.dm };
  }
}

async function pushShow(event) {
  let data;
  try {
    data = (event.data && event.data.json()) || {};
  } catch {
    data = {};
  }
  const { title, body } = pushText(data, await pushWords());
  const tag = typeof data.tag === "string" ? data.tag.slice(0, 64) : "forum";
  return self.registration.showNotification(title, {
    body, tag, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: pushSafePath(data.url) },
  });
}

async function pushOpen(path) {
  const target = new URL(path, self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // A tab already on that page gets focus; otherwise a new one opens, so a
  // half-written post in another tab is never navigated away.
  for (const client of windows) {
    if (client.url === target && typeof client.focus === "function") return client.focus();
  }
  return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
}

self.addEventListener("push", (event) => {
  event.waitUntil(pushShow(event));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  event.waitUntil(pushOpen(pushSafePath(data.url)));
});

// The settings page hands over the notification words in the member's
// language. Same-origin pages only; known names, short strings.
self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || message.type !== "forum-push-strings") return;
  let sameOrigin;
  try {
    sameOrigin = Boolean(event.source && new URL(event.source.url).origin === self.location.origin);
  } catch {
    sameOrigin = false;
  }
  if (!sameOrigin) return;
  const words = pushCleanWords(message.strings);
  event.waitUntil(caches.open(PUSH_WORDS_CACHE).then((cache) => cache.put(PUSH_WORDS_KEY, new Response(JSON.stringify(words), {
    headers: { "Content-Type": "application/json" },
  }))));
});
// ===== end of push notifications =====
