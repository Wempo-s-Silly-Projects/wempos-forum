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

// "Show link preview": GET /api/link-preview?url= answers a page's title,
// description and site name. The server fetches it, and only when a member
// clicks, so the linked site never sees a reader's address. Pictures are never
// fetched.
//
// A member picks the address, so it must not reach into a private network.
// Before every request, redirects included: https on the usual port, no
// sign-in details, and every address the name stands for has to be a public
// one. One timeout covers the whole chain, and only the first half a megabyte
// of a text/html page is read. Whatever went wrong, the answer is the same
// { ok: false }, so nobody can use this to look around.
import ipaddr from "ipaddr.js";
import { assertNotBanned, requireSignedInRead } from "./core/auth.js";
import { db, nowSeconds } from "./core/db.js";
import { json, rateLimit } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const RESOLVER = "https://cloudflare-dns.com/dns-query";
const RECORD_TYPES = { A: 1, AAAA: 28 };
const MOVED = new Set([301, 302, 303, 307, 308]);
const MAX_MOVES = 3;
const TIMEOUT_MS = 5000;
const MAX_PAGE_BYTES = 512 * 1024;
const MAX_URL = 2048;
const MAX_TAG = 4096;
const MAX_TITLE = 200;
const MAX_DESCRIPTION = 300;
const MAX_SITE_NAME = 100;
const HOUR = 60 * 60;
const KEEP_FOUND = 24 * HOUR;
const KEEP_FAILED = HOUR;
const FORGET_AFTER = 7 * 24 * HOUR;

// ---- where it may go ------------------------------------------------------------

/** A public internet address, and not a private, local or reserved one. */
export function isPublicAddress(address) {
  // process() turns ::ffff:a.b.c.d into the IPv4 address it stands for.
  return ipaddr.isValid(address) && ipaddr.process(address).range() === "unicast";
}

/** The address as a URL when it is one we may fetch, else null. */
export function previewAddress(text) {
  if (typeof text !== "string" || text.length > MAX_URL || !URL.canParse(text)) return null;
  const url = new URL(text);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname || url.href.length > MAX_URL) return null;
  url.hash = "";
  return url;
}

async function lookUp(host, type, { fetcher, signal }) {
  const query = new URL(RESOLVER);
  query.searchParams.set("name", host);
  query.searchParams.set("type", type);
  const reply = await fetcher(query.href, { headers: { Accept: "application/dns-json" }, signal });
  if (!reply.ok) return [];
  const answer = await reply.json();
  if (answer?.Status !== 0 || !Array.isArray(answer.Answer)) return [];
  return answer.Answer.filter((record) => record?.type === RECORD_TYPES[type]).map((record) => String(record.data));
}

/** Does every address this name stands for sit on the public internet? */
export async function isPublicHost(hostname, options) {
  const host = hostname.replace(/^\[(.*)\]$/, "$1");
  if (ipaddr.isValid(host)) return isPublicAddress(host);
  const found = (await Promise.all(Object.keys(RECORD_TYPES).map((type) => lookUp(host, type, options)))).flat();
  return found.length > 0 && found.every(isPublicAddress);
}

/**
 * One request to a server somebody else picked (webhooks, the fediverse).
 * Workers can't reach a private network; a self-hosted forum can, so there
 * every name is looked up first (a name that changes right after that can still
 * slip by, but only to https on port 443). Redirects aren't followed. Check the address
 * itself (previewAddress or the like) before it gets here.
 */
export async function fetchOutside(env, url, init, { timeoutMs, fetcher = fetch }) {
  const signal = AbortSignal.timeout(timeoutMs);
  if (env.SELF_HOSTED === "true" && !(await isPublicHost(new URL(url).hostname, { fetcher, signal }))) {
    throw new Error("that server isn't on the public internet");
  }
  return fetcher(url, { ...init, redirect: "manual", signal });
}

/** The page's reply after following its redirects, or null when a step isn't allowed. */
async function visit(start, options) {
  // Taken out of `options`: a Worker's own fetch refuses to run as options.fetcher().
  const { fetcher } = options;
  let url = start;
  for (let moves = 0; url && moves <= MAX_MOVES; moves += 1) {
    if (!(await isPublicHost(url.hostname, options))) return null;
    const reply = await fetcher(url.href, {
      redirect: "manual", signal: options.signal, headers: { Accept: "text/html", "User-Agent": "WemposForumLinkPreview/1.0" },
    });
    if (!MOVED.has(reply.status)) return reply;
    await reply.body?.cancel();
    const target = reply.headers.get("Location") ?? "";
    url = URL.canParse(target, url) ? previewAddress(new URL(target, url).href) : null;
  }
  return null;
}

// ---- reading the page -------------------------------------------------------------

async function firstPart(reply) {
  const decoder = new TextDecoder();
  let text = "";
  let left = MAX_PAGE_BYTES;
  const reader = reply.body?.getReader();
  while (reader && left > 0) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value.subarray(0, left), { stream: true });
    left -= value.byteLength;
  }
  await reader?.cancel().catch(() => {});
  return text;
}

const NAMED = new Map([["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"], ["nbsp", " "]]);

function entity(whole, name) {
  if (name[0] !== "#") return NAMED.get(name.toLowerCase()) ?? whole;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

function cleanText(raw, max) {
  const text = raw.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, entity).replace(/[\t\n\r\f\v]/g, " ").replace(/\p{Cc}/gu, "");
  return [...text.replace(/\s+/g, " ").trim()].slice(0, max).join("");
}

// The page is a stranger's, so it is cut at each tag instead of searched with
// one big pattern: a page made to be slow to read stays quick.
function metaTags(html) {
  const found = new Map();
  for (const piece of html.split(/<meta\b/i).slice(1)) {
    const end = piece.indexOf(">");
    if (end < 0 || end > MAX_TAG) continue;
    const attributes = new Map();
    for (const [, name, , double, single, bare] of piece.slice(0, end).matchAll(/(?<![a-z:_-])([a-z:_-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      attributes.set(name.toLowerCase(), double ?? single ?? bare);
    }
    const key = (attributes.get("property") || attributes.get("name") || "").toLowerCase();
    if (key && attributes.has("content") && !found.has(key)) found.set(key, attributes.get("content"));
  }
  return found;
}

function titleTag(html) {
  const tag = html.search(/<title\b/i);
  const start = tag < 0 ? -1 : html.indexOf(">", tag) + 1;
  if (start < 1) return "";
  const rest = html.slice(start);
  const end = rest.search(/<\/title>/i);
  return end < 0 ? "" : rest.slice(0, end);
}

/** { title, description, siteName } from a page's meta tags, or its <title>. */
export function readPageDetails(html) {
  const meta = metaTags(html);
  const first = (...keys) => keys.map((key) => meta.get(key)).find((value) => value !== undefined);
  return {
    title: cleanText(first("og:title", "twitter:title") ?? titleTag(html), MAX_TITLE),
    description: cleanText(first("og:description", "twitter:description", "description") ?? "", MAX_DESCRIPTION),
    siteName: cleanText(first("og:site_name") ?? "", MAX_SITE_NAME),
  };
}

/** What the page at this URL says about itself, or null for any refusal or failure. */
export async function fetchPreview(url, fetcher = fetch) {
  try {
    const reply = await visit(url, { fetcher, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const isPage = reply?.ok && (reply.headers.get("Content-Type") ?? "").toLowerCase().startsWith("text/html");
    if (!isPage) {
      await reply?.body?.cancel();
      return null;
    }
    const details = readPageDetails(await firstPart(reply));
    return details.title ? details : null;
  } catch {
    return null; // dead, slow or broken: all the same to the reader
  }
}

// ---- the route ---------------------------------------------------------------------

/** { details } when we asked not long ago (details is null for a failure), else null. */
async function remembered(env, url, now) {
  const row = await db(env).prepare("SELECT ok, title, description, site_name, fetched_at FROM link_previews WHERE url = ?").bind(url.href).first();
  const found = Number(row?.ok) === 1;
  if (!row || Number(row.fetched_at) + (found ? KEEP_FOUND : KEEP_FAILED) <= now) return null;
  return { details: found ? { title: row.title ?? "", description: row.description ?? "", siteName: row.site_name ?? "" } : null };
}

const remember = (env, url, details, now) => db(env).batch([
  db(env).prepare("DELETE FROM link_previews WHERE fetched_at < ?").bind(now - FORGET_AFTER),
  db(env).prepare("INSERT OR REPLACE INTO link_previews (url, ok, title, description, site_name, fetched_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(url.href, details ? 1 : 0, details?.title ?? null, details?.description || null, details?.siteName || null, now),
]);

const answer = (url, details) => json(details ? { ok: true, preview: { url: url.href, host: url.hostname, ...details } } : { ok: false });

async function preview(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "read");
  await rateLimit(request, env, "link-preview", String(user.id));
  const url = previewAddress(new URL(request.url).searchParams.get("url"));
  if (!url) return json({ ok: false });
  const now = nowSeconds();
  const known = await remembered(env, url, now);
  if (known) return answer(url, known.details);
  const details = await fetchPreview(url, env.LINK_PREVIEW_FETCH);
  await remember(env, url, details, now);
  return answer(url, details);
}

export const handleLinkPreviewRoutes = routesFrom([{ path: /^\/api\/link-preview$/, GET: preview, strict: true }]);
