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

// The forum's name, tagline and footer. Empty means the built-in default;
// admins edit them, and the word filter runs over what they save.
import { db, nowSeconds, saveSettingRow } from "./core/db.js";
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";

export const BRANDING_DEFAULTS = Object.freeze({
  name: "Wempo's Forum",
  tagline: "have fun and meet new people!",
  footer: "made by ItsWempo. be chill, be kind, and have fun :3",
});
export const BRANDING_LIMITS = Object.freeze({ name: 60, tagline: 120, footer: 200 });

const SETTING_KEYS = Object.freeze({ name: "site_name", tagline: "site_tagline", footer: "site_footer" });
const FIELDS = Object.freeze(["name", "tagline", "footer"]);
const FIELD_LABELS = Object.freeze({ name: "forum name", tagline: "tagline", footer: "footer" });
// Any C0 control character or DEL (U+0000-U+001F, U+007F).
const hasControlCharacter = (text) => [...text].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f);
const brandingOf = (pick) => Object.fromEntries(FIELDS.map((field) => [field, pick(field)]));

/** What the owner saved ("" where nothing is). A failed read means the defaults. */
export async function readStoredBranding(env) {
  const stored = brandingOf(() => "");
  if (!env?.FORUM_DB) return stored;
  try {
    const { results } = await db(env).prepare("SELECT key, value FROM site_settings WHERE key IN (?, ?, ?)")
      .bind(SETTING_KEYS.name, SETTING_KEYS.tagline, SETTING_KEYS.footer).all();
    const byKey = new Map((results || []).map((row) => [row.key, String(row.value ?? "")]));
    return brandingOf((field) => byKey.get(SETTING_KEYS[field]) || "");
  } catch (error) {
    console.error("couldn't read the forum branding; using the defaults:", error?.name ?? "error");
    return stored;
  }
}

const withDefaults = (stored) => brandingOf((field) => stored[field] || BRANDING_DEFAULTS[field]);

export const readBranding = async (env) => withDefaults(await readStoredBranding(env));
export const siteName = async (env) => (await readBranding(env)).name;

function cleanField(body, field, words) {
  const raw = body[field];
  const label = FIELD_LABELS[field];
  if (typeof raw !== "string") throw new HttpError(400, `Send the ${label} as text.`);
  const value = raw.trim();
  if (hasControlCharacter(value)) throw new HttpError(400, `The ${label} must be a single line of plain text.`);
  if (value.length > BRANDING_LIMITS[field]) throw new HttpError(400, `The ${label} must be ${BRANDING_LIMITS[field]} characters or fewer.`);
  return applyWordFilter(value, words);
}

/** For the first-run form (session.js). */
export const cleanSiteName = (env, raw) => cleanField({ name: raw }, "name", filterWords(env));
export const saveSiteName = (env, name) => saveSettingRow(db(env), SETTING_KEYS.name, name);

async function saveBranding(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "send the forum name, tagline and footer.");
  const words = filterWords(env);
  const values = brandingOf((field) => cleanField(body, field, words));
  const at = nowSeconds();
  // An empty field drops its row, so the default shows again.
  await db(env).batch(FIELDS.map((field) => (values[field]
    ? saveSettingRow(db(env), SETTING_KEYS[field], values[field], at)
    : db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(SETTING_KEYS[field]))));
  return json({ saved: true, ...(await readBranding(env)) });
}

/** GET /api/branding (anyone) and POST /api/admin/branding (admins). */
export async function handleBrandingRoutes(request, env, url, path, method) {
  if (path === "/api/branding" && method === "GET") {
    const saved = await readStoredBranding(env);
    return json({ ...withDefaults(saved), saved, defaults: BRANDING_DEFAULTS, limits: BRANDING_LIMITS });
  }
  if (path === "/api/admin/branding" && method === "POST") return saveBranding(request, env);
  return null;
}
