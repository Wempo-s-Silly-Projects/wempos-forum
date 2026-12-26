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

// Screened links (Discourse-parity F7, Discourse's "Screened URLs" log),
// rebuilt for this forum (no Discourse code). Staff list links or whole
// domains they've seen spammers use. After a new post, reply or edit, the
// links in it are checked, detached from the write:
//   - "watch" (Discourse's default, do_nothing): the match is only counted.
//   - "flag": also files an AutoMod report, shown in the desk's AutoMod log.
// A post is NEVER blocked or hidden here: there is no approve-first queue
// yet, and a false positive must never silently eat a real post. Staff
// authors are counted but never flagged. Discourse's screened EMAILS have
// no forum equivalent (sign-up takes no email), so that half is N/A.
// Off by default (the "screened-urls" module).
// Entries are "screened_url.<entry>" rows in site_settings holding JSON
// { action, matches, lastMatchAt, createdAt, recent[] } (like permalinks,
// no table); recent keeps the last few matches, newest first.
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { publicRole } from "./core/roles.ts";
import { executionContextFor } from "./search-index.ts";
import { wroteRow } from "./core/write-result.ts";

export const SCREENED_URLS_MODULE = "screened-urls";
export const SCREENED_URL_PREFIX = "screened_url.";
export const SCREENED_ACTIONS = Object.freeze(["watch", "flag"]);
export const MAX_SCREENED_URLS = 2000;
export const MAX_SCREENED_URL = 300;
export const MAX_LINKS_CHECKED = 50;
export const MAX_RECENT_MATCHES = 10;
const ADMIN_PATH = "/api/admin/screened-urls";
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const UNSAFE = /[\s\u0000-\u001f\u007f\\<>"']/;
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$/;
const LINK = /\bhttps?:\/\/[^\s<>()"'[\]{}`|^]+/gi;
const HAS_LINK = /\bhttps?:\/\//i;

const stripHost = (host: string): string => host.toLowerCase().replace(/^www\./, "");

// cleanEntry(raw) -> "domain.example" or "domain.example/some/path"
// (no scheme, lowercase host without www., no trailing slash, no query or
// fragment), or null.
export function cleanEntry(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let entry = raw.trim();
  if (!entry || entry.length > MAX_SCREENED_URL || UNSAFE.test(entry) || /[?#@]/.test(entry)) return null;
  entry = entry.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const slash = entry.indexOf("/");
  const host = stripHost(slash === -1 ? entry : entry.slice(0, slash));
  if (!HOST.test(host)) return null;
  return slash === -1 ? host : host + entry.slice(slash);
}

// linksIn(body) -> normalised "host/path" strings for each http(s) link.
export function linksIn(body: unknown): string[] {
  const found = new Set<string>();
  for (const match of String(body ?? "").matchAll(LINK)) {
    if (found.size >= MAX_LINKS_CHECKED) break;
    let link: URL;
    try { link = new URL(match[0].replace(/[.,;:!?*_~]+$/, "")); } catch { continue; }
    const host = stripHost(link.host);
    if (!HOST.test(host)) continue;
    found.add(host + link.pathname.replace(/\/+$/, ""));
  }
  return [...found];
}

// entryMatches(entry, link): a bare domain covers itself and its
// subdomains; an entry with a path covers that page and anything under it.
export function entryMatches(entry: string, link: string): boolean {
  if (!entry.includes("/")) {
    const host = (link.split("/")[0] ?? "").replace(/:[0-9]+$/, "");
    return host === entry || host.endsWith("." + entry);
  }
  return link === entry || link.startsWith(entry + "/");
}

interface ScreenedData {
  readonly action: string;
  readonly matches?: unknown;
  readonly lastMatchAt?: unknown;
  readonly createdAt?: unknown;
  readonly recent?: unknown;
}
interface ScreenedEntry {
  readonly url: string;
  readonly data: ScreenedData;
}

const decode = (value: unknown): ScreenedData | null => {
  try {
    const data = JSON.parse(String(value));
    return data && SCREENED_ACTIONS.includes(data.action) ? data : null;
  } catch {
    return null;
  }
};

async function listEntries(env: Env) {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE substr(key, 1, ?) = ? ORDER BY key LIMIT ?",
  ).bind(SCREENED_URL_PREFIX.length, SCREENED_URL_PREFIX, MAX_SCREENED_URLS).all();
  return results
    .map((row) => ({ url: String(row.key).slice(SCREENED_URL_PREFIX.length), data: decode(row.value) }))
    .filter((entry): entry is ScreenedEntry => Boolean(entry.data));
}

const shape = (entry: ScreenedEntry) => ({
  url: entry.url,
  action: entry.data.action,
  matches: Number(entry.data.matches) || 0,
  lastMatchAt: entry.data.lastMatchAt ? new Date(Number(entry.data.lastMatchAt) * 1000).toISOString() : null,
  createdAt: entry.data.createdAt ? new Date(Number(entry.data.createdAt) * 1000).toISOString() : null,
  recent: (Array.isArray(entry.data.recent) ? entry.data.recent : []).slice(0, MAX_RECENT_MATCHES).map((match) => ({
    link: String(match.link ?? ""),
    postId: Number(match.postId) || null,
    authorId: Number(match.authorId) || null,
    at: match.at ? new Date(Number(match.at) * 1000).toISOString() : null,
    reported: match.reported === true,
  })),
});

async function staffWrite(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "screened-urls:" + session.user.id);
  return session;
}

async function createEntry(request: Request, env: Env) {
  await staffWrite(request, env);
  const body = await readJson(request);
  const url = cleanEntry(body?.url);
  if (!url) throw new HttpError(400, "send a link or a domain, like spam.example or spam.example/page.");
  const action = body?.action ?? "watch";
  if (typeof action !== "string" || !SCREENED_ACTIONS.includes(action)) throw new HttpError(400, "pick watch or flag.");
  const existing = await listEntries(env);
  if (existing.length >= MAX_SCREENED_URLS) throw new HttpError(400, `that's the most screened links (${MAX_SCREENED_URLS}). delete some first.`);
  if (existing.some((entry) => entry.url === url)) throw new HttpError(409, "that link is already on the list.");
  const data = { action, matches: 0, lastMatchAt: null, createdAt: nowSeconds() };
  const result = await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
  ).bind(SCREENED_URL_PREFIX + url, JSON.stringify(data), data.createdAt).run();
  requireMutationApplied(result);
  return json({ ok: true, entry: shape({ url, data }) }, 201);
}

async function deleteEntry(request: Request, env: Env, url: URL) {
  await staffWrite(request, env);
  const entry = cleanEntry(url.searchParams.get("url") ?? "");
  if (!entry) throw new HttpError(400, "send the link to delete.");
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(SCREENED_URL_PREFIX + entry).run();
  return json({ ok: true });
}

export async function handleScreenedUrlRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== ADMIN_PATH) return null;
  if (method === "GET") {
    await requireStaff(request, env, false);
    return json({ entries: (await listEntries(env)).map(shape) }, 200, { "Cache-Control": "no-store" });
  }
  if (method === "POST") return createEntry(request, env);
  if (method === "DELETE") return deleteEntry(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}

// screenPost(env, { postId, body }) -> { matched: [entry...], flagged }.
// Every matching entry is counted and gets a row in its own short "recent"
// log (link, post, author, time, whether a report was filed). Only "flag"
// entries can file a report, one per post (deduped), and never for staff
// authors; a "watch" match never turns into a report.
export async function screenPost(
  env: Env, { postId, body }: { readonly postId: unknown; readonly body: unknown },
): Promise<{ matched: string[]; flagged: boolean }> {
  const none = { matched: [], flagged: false };
  const links = linksIn(body);
  if (!links.length || !(await isModuleOn(env, SCREENED_URLS_MODULE))) return none;
  const hits = (await listEntries(env))
    .map((entry) => ({ ...entry, link: links.find((link) => entryMatches(entry.url, link)) }))
    .filter((entry) => entry.link);
  if (!hits.length) return none;
  const db = forumDb(env);
  const now = nowSeconds();
  const author = await db.prepare(
    "SELECT u.id, u.role FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ? LIMIT 1",
  ).bind(postId).first();
  const authorId = author ? Number(author.id) : null;
  const flags = hits.filter((entry) => entry.data.action === "flag");
  let flagged = false;
  if (flags.length && author && !["owner", "admin"].includes(publicRole(String(author.role ?? "")))) {
    const reason = ("Screened link: " + flags.map((entry) => entry.url).join(", ")).slice(0, 480);
    const logged = await db.prepare(
      "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) " +
      "SELECT 'AutoMod', 'report', 'post', ?, ?, ?, ? WHERE NOT EXISTS (" +
      "SELECT 1 FROM automod_actions WHERE action = 'report' AND target_type = 'post' AND target_id = ?)",
    ).bind(postId, authorId, reason, now, postId).run();
    flagged = wroteRow(logged);
  }
  await db.batch(hits.map((entry) => {
    const match = { link: entry.link, postId, authorId, at: now, reported: flagged && entry.data.action === "flag" };
    const recent = [match, ...(Array.isArray(entry.data.recent) ? entry.data.recent : [])].slice(0, MAX_RECENT_MATCHES);
    return db.prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?").bind(
      JSON.stringify({ ...entry.data, matches: (Number(entry.data.matches) || 0) + 1, lastMatchAt: now, recent }),
      now, SCREENED_URL_PREFIX + entry.url,
    );
  }));
  return { matched: hits.map((entry) => entry.url), flagged };
}

// scheduleScreenPost: detached and best-effort; never fails the write.
export function scheduleScreenPost(
  env: Env, request: Request, source: { readonly postId: unknown; readonly body: unknown },
): Promise<{ matched: string[]; flagged: boolean } | null> | null {
  try {
    if (!HAS_LINK.test(String(source?.body ?? ""))) return null;
    const task = screenPost(env, source).catch((error) => {
      console.error("screened link check failed", source?.postId, error?.message ?? error);
      return null;
    });
    executionContextFor(request)?.waitUntil?.(task);
    return task;
  } catch (error) {
    console.error("screened link check could not be scheduled", (error as { readonly message?: unknown } | null)?.message ?? error);
    return null;
  }
}
