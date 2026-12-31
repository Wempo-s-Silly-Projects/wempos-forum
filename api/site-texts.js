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

// Customise UI text (module site-texts): the owner replaces any interface
// string for one language, and the page merges it over its locale file.
//
//   GET    /api/site-texts?locale=xx         { locale, texts, fallback }, public
//   GET    /api/admin/site-texts             { texts: [{ locale, key, value }] }
//   PUT    /api/admin/site-texts             { locale, key, value }
//   DELETE /api/admin/site-texts?locale=&key=
//
// Values are plain text and the page paints them with textContent, never as
// HTML. One site_settings row each, "site_text.<locale>.<key>", read by key
// range so the primary key does the work.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";

const PREFIX = "site_text.";
const RANGE_END = "\uffff";
export const MAX_SITE_TEXTS = 500;
export const MAX_SITE_TEXT_CHARS = 1000;
const FALLBACK_LOCALE = "en";
const LOCALE = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;
const TEXT_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,119}$/;
// Tabs and line breaks are fine; every other control character isn't.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTER = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
// The answer is the same for everyone and rarely changes.
const PUBLIC_CACHE = Object.freeze({ "Cache-Control": "public, max-age=300" });

const matching = (pattern, raw) => {
  const value = typeof raw === "string" ? raw.trim() : "";
  return pattern.test(value) ? value : null;
};

const textsInRange = (env, prefix) => rows(db(env).prepare(
  "SELECT key, value FROM site_settings WHERE key >= ? AND key < ? ORDER BY key LIMIT ?",
).bind(prefix, prefix + RANGE_END, MAX_SITE_TEXTS));

async function textsFor(env, locale) {
  const prefix = `${PREFIX}${locale}.`;
  const found = (await textsInRange(env, prefix)).map(({ key, value }) => [key.slice(prefix.length), value]);
  return Object.fromEntries(found.filter(([key]) => TEXT_KEY.test(key)));
}

async function publicTexts(request, env, url) {
  await rateLimit(request, env, "read");
  const locale = matching(LOCALE, url.searchParams.get("locale")) ?? FALLBACK_LOCALE;
  const reading = textsFor(env, locale);
  const [texts, fallback] = await Promise.all([reading, locale === FALLBACK_LOCALE ? reading : textsFor(env, FALLBACK_LOCALE)]);
  return json({ locale, texts, fallback }, 200, PUBLIC_CACHE);
}

async function requireOwner(request, env, mutating) {
  const { user } = await requireStaff(request, env, mutating);
  if (user.role !== "owner") throw new HttpError(403, "only the owner can change the site's text.");
  return Number(user.id);
}

async function listTexts(request, env) {
  await requireOwner(request, env, false);
  await rateLimit(request, env, "read");
  const texts = (await textsInRange(env, PREFIX)).map(({ key, value }) => {
    const [locale, ...rest] = key.slice(PREFIX.length).split(".");
    return { locale, key: rest.join("."), value };
  });
  return json({ texts: texts.filter(({ locale, key }) => LOCALE.test(locale) && TEXT_KEY.test(key)) });
}

async function requireOwnerWrite(request, env) {
  const ownerId = await requireOwner(request, env, true);
  await assertNotBanned(env, ownerId);
  await rateLimit(request, env, "write", "site-texts:" + ownerId);
}

function whichText(rawLocale, rawKey) {
  const [locale, key] = [matching(LOCALE, rawLocale), matching(TEXT_KEY, rawKey)];
  if (!locale || !key) throw new HttpError(400, "that text name or language doesn't look right.");
  return { locale, key, row: `${PREFIX}${locale}.${key}` };
}

async function saveText(request, env) {
  await requireOwnerWrite(request, env);
  const body = await readJson(request);
  const { locale, key, row } = whichText(body.locale, body.key);
  const value = typeof body.value === "string" ? body.value.trim() : "";
  if (!value || value.length > MAX_SITE_TEXT_CHARS || CONTROL_CHARACTER.test(value)) {
    throw new HttpError(400, `the new text needs to be 1 to ${MAX_SITE_TEXT_CHARS} characters of plain text.`);
  }
  // Lands while there's room, or when that text was already changed.
  const saved = await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM site_settings WHERE key = ?1) " +
      "OR (SELECT COUNT(*) FROM site_settings WHERE key >= ?4 AND key < ?5) < ?6 " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(row, value, nowSeconds(), PREFIX, PREFIX + RANGE_END, MAX_SITE_TEXTS).run();
  if (!wroteRow(saved)) throw new HttpError(409, `you've already changed ${MAX_SITE_TEXTS} texts. reset some first.`);
  return json({ locale, key, value });
}

async function resetText(request, env, url) {
  await requireOwnerWrite(request, env);
  const { row } = whichText(url.searchParams.get("locale"), url.searchParams.get("key"));
  if (!wroteRow(await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(row).run())) fail(404, "not_found");
  return json({ ok: true });
}

const ROUTES = Object.freeze({
  "/api/site-texts": { GET: publicTexts },
  "/api/admin/site-texts": { GET: listTexts, PUT: saveText, DELETE: resetText },
});

export function handleSiteTextRoutes(request, env, url, path, method) {
  const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : null;
  if (!route) return null;
  return Object.hasOwn(route, method) ? route[method](request, env, url) : fail(405, "method_not_supported");
}
