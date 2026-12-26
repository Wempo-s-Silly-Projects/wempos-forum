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

// Customise UI text (Discourse-parity G2, module site-texts; Discourse's
// Customize > Text rebuilt for this forum, no Discourse code). The owner
// replaces any interface string for one language; the browser merges the
// replacements over its locale table before it paints (src/client/i18n.ts).
//
//   GET    /api/site-texts?locale=xx        -> { texts, fallback }  (public)
//   GET    /api/admin/site-texts             -> { texts: [{ locale, key, value }] }
//   PUT    /api/admin/site-texts             { locale, key, value }
//   DELETE /api/admin/site-texts?locale=&key=
//
// Kirby GHSA-5hwf-w8mw-22c7 is the cautionary tale: an overridden string was
// rendered as HTML. Here every t() result is painted with textContent (the
// client has no HTML sinks at all), the values are plain text with no
// control characters, and only the owner can write. No migration: one
// site_settings row per string, "site_text.<locale>.<key>", read by a key
// range so the primary-key index does the work.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { wroteRow } from "./core/write-result.ts";

export const SITE_TEXTS_MODULE = "site-texts";
export const SITE_TEXTS_ROUTE = "/api/site-texts";
export const SITE_TEXTS_ADMIN_ROUTE = "/api/admin/site-texts";
export const SITE_TEXT_PREFIX = "site_text.";
export const MAX_SITE_TEXTS = 500;
export const MAX_SITE_TEXT_CHARS = 1000;
export const FALLBACK_LOCALE = "en";
const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;
const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,119}$/;
// Tabs and newlines are fine; every other control character is refused.
// eslint-disable-next-line no-control-regex
const CONTROL_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const RANGE_END = "\uffff";
// Overrides change rarely; five minutes of caching keeps page loads off D1.
const PUBLIC_CACHE = "public, max-age=300";
const NO_STORE = { "Cache-Control": "no-store" };

export interface SiteText { locale: string; key: string; value: string }

export const siteTextKey = (locale: string, key: string): string => SITE_TEXT_PREFIX + locale + "." + key;

export function parseLocale(raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  return LOCALE_PATTERN.test(value) ? value : null;
}

export function parseTextKey(raw: unknown): string | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  return KEY_PATTERN.test(value) ? value : null;
}

export function parseTextValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > MAX_SITE_TEXT_CHARS || CONTROL_PATTERN.test(value)) return null;
  return value;
}

async function readLocale(db: ForumDb, locale: string): Promise<Record<string, string>> {
  const prefix = SITE_TEXT_PREFIX + locale + ".";
  const { results = [] } = await db.prepare(
    "SELECT key, value FROM site_settings WHERE key >= ? AND key < ? LIMIT ?",
  ).bind(prefix, prefix + RANGE_END, MAX_SITE_TEXTS).all<{ key: string; value: string }>();
  const texts: Record<string, string> = {};
  for (const row of results) {
    const key = String(row.key).slice(prefix.length);
    if (KEY_PATTERN.test(key) && typeof row.value === "string") texts[key] = row.value;
  }
  return texts;
}

async function publicTexts(request: Request, env: Env, url: URL): Promise<Response> {
  await rateLimit(request, env, "read");
  const locale = parseLocale(url.searchParams.get("locale")) ?? FALLBACK_LOCALE;
  const db = forumDb(env);
  const [texts, fallback] = await Promise.all([
    readLocale(db, locale),
    locale === FALLBACK_LOCALE ? Promise.resolve(null) : readLocale(db, FALLBACK_LOCALE),
  ]);
  // json() stamps no-store; this answer is the same for everyone, so it may
  // sit in caches for a few minutes (the desk says so after a save).
  const response = json({ locale, texts, fallback: fallback ?? texts });
  response.headers.set("Cache-Control", PUBLIC_CACHE);
  return response;
}

async function requireOwner(request: Request, env: Env, mutating: boolean): Promise<number> {
  const session = await requireStaff(request, env, mutating);
  if (session.user.role !== "owner") throw new HttpError(403, "only the owner can change the site's text.");
  return Number(session.user.id);
}

async function listTexts(request: Request, env: Env): Promise<Response> {
  await requireOwner(request, env, false);
  await rateLimit(request, env, "read");
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE key >= ? AND key < ? ORDER BY key LIMIT ?",
  ).bind(SITE_TEXT_PREFIX, SITE_TEXT_PREFIX + RANGE_END, MAX_SITE_TEXTS).all<{ key: string; value: string }>();
  const texts: SiteText[] = [];
  for (const row of results) {
    const rest = String(row.key).slice(SITE_TEXT_PREFIX.length);
    const dot = rest.indexOf(".");
    const locale = parseLocale(rest.slice(0, dot));
    const key = parseTextKey(rest.slice(dot + 1));
    if (dot > 0 && locale && key) texts.push({ locale, key, value: String(row.value) });
  }
  return json({ texts }, 200, NO_STORE);
}

// The upsert lands only while there's room, or when the row already exists.
const SAVE_SQL =
  "INSERT INTO site_settings (key, value, updated_at) SELECT ?, ?, ? WHERE " +
  "(SELECT COUNT(*) FROM site_settings WHERE key >= ? AND key < ?) < ? OR " +
  "EXISTS (SELECT 1 FROM site_settings WHERE key = ?) " +
  "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";

async function saveText(request: Request, env: Env): Promise<Response> {
  const ownerId = await requireOwner(request, env, true);
  await assertNotBanned(env, ownerId);
  await rateLimit(request, env, "write", "site-texts:" + ownerId);
  const body = (await readJson(request)) as { locale?: unknown; key?: unknown; value?: unknown } | null;
  const locale = parseLocale(body?.locale);
  const key = parseTextKey(body?.key);
  if (!locale || !key) throw new HttpError(400, "that text name or language doesn't look right.");
  const value = parseTextValue(body?.value);
  if (value === null) throw new HttpError(400, `the new text needs to be 1 to ${MAX_SITE_TEXT_CHARS} characters of plain text.`);
  const rowKey = siteTextKey(locale, key);
  const result = await forumDb(env).prepare(SAVE_SQL).bind(
    rowKey, value, nowSeconds(), SITE_TEXT_PREFIX, SITE_TEXT_PREFIX + RANGE_END, MAX_SITE_TEXTS, rowKey,
  ).run();
  if (!wroteRow(result)) {
    throw new HttpError(409, `you've already changed ${MAX_SITE_TEXTS} texts. reset some first.`);
  }
  return json({ locale, key, value });
}

async function resetText(request: Request, env: Env, url: URL): Promise<Response> {
  const ownerId = await requireOwner(request, env, true);
  await assertNotBanned(env, ownerId);
  await rateLimit(request, env, "write", "site-texts:" + ownerId);
  const locale = parseLocale(url.searchParams.get("locale"));
  const key = parseTextKey(url.searchParams.get("key"));
  if (!locale || !key) throw new HttpError(400, "that text name or language doesn't look right.");
  const result = await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(siteTextKey(locale, key)).run();
  if (!wroteRow(result)) throw new HttpError(404, ERROR_CODES.not_found);
  return json({ ok: true });
}

export async function handleSiteTextRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === SITE_TEXTS_ROUTE) {
    if (method === "GET") return publicTexts(request, env, url);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  if (path !== SITE_TEXTS_ADMIN_ROUTE) return null;
  if (method === "GET") return listTexts(request, env);
  if (method === "PUT") return saveText(request, env);
  if (method === "DELETE") return resetText(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
