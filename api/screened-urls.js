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

// Screened links (module screened-urls): links and whole sites staff have
// seen spammers use. A post with one still goes up; it is checked afterwards.
//   watch   the match is only counted
//   flag    staff also get a report (never about another admin)
//
//   GET    /api/admin/screened-urls            { entries }
//   POST   /api/admin/screened-urls            { url, action? }
//   DELETE /api/admin/screened-urls?url=
//
// An entry is a site_settings row, "screened_url.<site or page>", holding JSON:
// { action, matches, lastMatchAt, createdAt, recent }.
import { automodReport } from "./core/automod-report.js";
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, parseJsonSafely, rateLimit, readJson } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { isAdminOrOwner, publicRole } from "./core/roles.js";

const MODULE = "screened-urls";
const PREFIX = "screened_url.";
const ACTIONS = Object.freeze(["watch", "flag"]);
const MAX_ENTRIES = 2000;
const MAX_ENTRY_CHARS = 300;
const MAX_LINKS = 50;
const MAX_RECENT = 10;
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const NEVER_IN_AN_ENTRY = /[\s\u0000-\u001f\u007f\\<>"'?#@]/;
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$/;
const LINK = /\bhttps?:\/\/[^\s<>()"'[\]{}`|^]+/gi;

const plainHost = (host) => host.toLowerCase().replace(/^www\./, "");

/** "spam.example" or "spam.example/page" from what staff typed, or null. */
function cleanEntry(raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > MAX_ENTRY_CHARS || NEVER_IN_AN_ENTRY.test(text)) return null;
  const [host, ...path] = text.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/");
  return HOST.test(plainHost(host)) ? [plainHost(host), ...path].join("/") : null;
}

// A loop: a pattern for this takes seconds on a long run of dots.
function withoutEndPunctuation(address) {
  let end = address.length;
  while (end > 0 && ".,;:!?*_~".includes(address[end - 1])) end -= 1;
  return address.slice(0, end);
}

/** Every different link in a text, as "site/page" without the query. */
export function linksIn(text) {
  const found = new Set();
  for (const [match] of String(text ?? "").matchAll(LINK)) {
    if (found.size >= MAX_LINKS) break;
    const address = withoutEndPunctuation(match);
    if (!URL.canParse(address)) continue;
    const { host, pathname } = new URL(address);
    if (HOST.test(plainHost(host))) found.add(plainHost(host) + pathname.replace(/\/+$/, ""));
  }
  return [...found];
}

/** A site covers its subdomains; a page covers everything under it. */
export function entryCovers(entry, link) {
  if (entry.includes("/")) return link === entry || link.startsWith(`${entry}/`);
  const site = link.split("/", 1)[0].replace(/:[0-9]+$/, "");
  return site === entry || site.endsWith(`.${entry}`);
}

function readEntry({ key, value }) {
  try {
    const data = parseJsonSafely(String(value));
    return ACTIONS.includes(data?.action) ? [{ url: key.slice(PREFIX.length), data }] : [];
  } catch {
    return [];
  }
}

const listEntries = async (env) => (await rows(db(env).prepare(
  `SELECT key, value FROM site_settings WHERE key >= ? AND key < ? ORDER BY key LIMIT ${MAX_ENTRIES}`,
).bind(PREFIX, `${PREFIX}\uffff`))).flatMap(readEntry);

const recentMatches = ({ recent }) => (Array.isArray(recent) ? recent : []);
const toIso = (seconds) => (seconds ? new Date(Number(seconds) * 1000).toISOString() : null);

const publicEntry = ({ url, data }) => ({
  url,
  action: data.action,
  matches: Number(data.matches) || 0,
  lastMatchAt: toIso(data.lastMatchAt),
  createdAt: toIso(data.createdAt),
  recent: recentMatches(data).slice(0, MAX_RECENT).map((match) => ({
    link: String(match.link ?? ""),
    postId: Number(match.postId) || null,
    authorId: Number(match.authorId) || null,
    at: toIso(match.at),
    reported: match.reported === true,
  })),
});

// ---- the list ---------------------------------------------------------------------

async function requireStaffWriter(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `screened-urls:${user.id}`);
}

async function addEntry(request, env) {
  await requireStaffWriter(request, env);
  const body = await readJson(request);
  const url = cleanEntry(body.url);
  if (!url) throw new HttpError(400, "send a link or a domain, like spam.example or spam.example/page.");
  const action = body.action ?? "watch";
  if (!ACTIONS.includes(action)) throw new HttpError(400, "pick watch or flag.");
  const existing = await listEntries(env);
  if (existing.length >= MAX_ENTRIES) throw new HttpError(400, `that's the most screened links (${MAX_ENTRIES}). delete some first.`);
  const data = { action, matches: 0, lastMatchAt: null, createdAt: nowSeconds() };
  const added = await db(env).prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING")
    .bind(PREFIX + url, JSON.stringify(data), data.createdAt).run();
  if (!wroteRow(added)) throw new HttpError(409, "that link is already on the list.");
  return json({ ok: true, entry: publicEntry({ url, data }) }, 201);
}

async function removeEntry(request, env, url) {
  await requireStaffWriter(request, env);
  const entry = cleanEntry(url.searchParams.get("url"));
  if (!entry) throw new HttpError(400, "send the link to delete.");
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PREFIX + entry).run();
  return json({ ok: true });
}

export async function handleScreenedUrlRoutes(request, env, url, path, method) {
  if (path !== "/api/admin/screened-urls") return null;
  if (method === "POST") return addEntry(request, env);
  if (method === "DELETE") return removeEntry(request, env, url);
  if (method !== "GET") fail(405, "method_not_supported");
  await requireStaff(request, env, false);
  return json({ entries: (await listEntries(env)).map(publicEntry) });
}

// ---- the check --------------------------------------------------------------------

async function reportIfFlagged(env, postId, author, entries, now) {
  if (!entries.length || !author || isAdminOrOwner(publicRole(author.role))) return false;
  const reason = `Screened link: ${entries.map(({ url }) => url).join(", ")}`;
  return wroteRow(await automodReport(db(env), { targetId: postId, authorId: author.id, reason, now }).run());
}

/** Counts every entry this stored text matches, and reports the flagged ones. */
export async function screenPost(env, request, { postId, body }) {
  const links = linksIn(body);
  if (!links.length || !(await isModuleOn(env, MODULE, request))) return;
  const hits = (await listEntries(env))
    .map((entry) => ({ ...entry, link: links.find((link) => entryCovers(entry.url, link)) }))
    .filter(({ link }) => link);
  if (!hits.length) return;
  const now = nowSeconds();
  const author = await db(env).prepare("SELECT u.id, u.role FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ?").bind(postId).first();
  const reported = await reportIfFlagged(env, postId, author, hits.filter(({ data }) => data.action === "flag"), now);
  await db(env).batch(hits.map(({ url, data, link }) => {
    const match = { link, postId, authorId: author ? Number(author.id) : null, at: now, reported: reported && data.action === "flag" };
    const counted = {
      ...data, matches: (Number(data.matches) || 0) + 1, lastMatchAt: now, recent: [match, ...recentMatches(data)].slice(0, MAX_RECENT),
    };
    return db(env).prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?").bind(JSON.stringify(counted), now, PREFIX + url);
  }));
}
