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

// Instance branding (v5.19.0, self-hosting part 2): the forum's name, tagline
// and footer live in site_settings (site_name / site_tagline / site_footer).
// GET /api/branding is public (the same copy every page shows); staff save it
// from the admin desk with POST /api/admin/branding. With no row, every
// surface shows the defaults below — the owner's forum exactly as it was.
// The shell receives the stored values as attribute-escaped <meta> tags
// (worker.ts) and the client paints them with textContent only.
import { forumDb, type ForumStatement } from "./core/forum-db.ts";
import { requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";

export const BRANDING_DEFAULTS = Object.freeze({
  name: "Wempo's Forum",
  tagline: "have fun and meet new people!",
  footer: "made by ItsWempo. be chill, be kind, and have fun :3",
});

export const BRANDING_LIMITS = Object.freeze({ name: 60, tagline: 120, footer: 200 });

const SETTING_KEYS = Object.freeze({ name: "site_name", tagline: "site_tagline", footer: "site_footer" });
type BrandingField = keyof typeof SETTING_KEYS;
type Branding = Record<BrandingField, string>;
const FIELDS: readonly BrandingField[] = ["name", "tagline", "footer"];
// One value per field, in FIELDS order.
const brandingOf = (pick: (field: BrandingField) => string): Branding =>
  ({ name: pick("name"), tagline: pick("tagline"), footer: pick("footer") });
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const FIELD_LABELS = Object.freeze({ name: "forum name", tagline: "tagline", footer: "footer" });

// readStoredBranding(env) -> { name, tagline, footer } holding only what the
// owner saved ("" for anything unset). A failed read logs and falls back to
// the defaults: a branding hiccup must never take the page down with it.
export async function readStoredBranding(env: Env): Promise<Branding> {
  const stored: Branding = { name: "", tagline: "", footer: "" };
  if (!env || !forumDb(env)) return stored;
  try {
    const { results } = await forumDb(env).prepare(
      "SELECT key, value FROM site_settings WHERE key IN (?, ?, ?)",
    ).bind(SETTING_KEYS.name, SETTING_KEYS.tagline, SETTING_KEYS.footer).all<{ key: unknown; value: unknown }>();
    const byKey = new Map((results || []).map((row) => [row.key, String(row.value ?? "")]));
    return brandingOf((field) => byKey.get(SETTING_KEYS[field]) || "");
  } catch (error) {
    console.error("Could not read the forum branding; using the defaults:", error);
    return stored;
  }
}

const withDefaults = (stored: Branding): Branding => brandingOf((field) => stored[field] || BRANDING_DEFAULTS[field]);

// readBranding(env) -> the effective copy: saved values over the defaults.
export async function readBranding(env: Env) {
  return withDefaults(await readStoredBranding(env));
}

// siteName(env) -> the forum's effective name (discovery, the 2FA issuer).
export async function siteName(env: Env) {
  return (await readBranding(env)).name;
}

function cleanField(body: Record<string, unknown>, field: BrandingField, words: unknown): string {
  const raw = body[field];
  if (typeof raw !== "string") throw new HttpError(400, `Send the ${FIELD_LABELS[field]} as text.`);
  const value = raw.trim();
  if (CONTROL_CHARACTERS.test(value)) {
    throw new HttpError(400, `The ${FIELD_LABELS[field]} must be a single line of plain text.`);
  }
  if (value.length > BRANDING_LIMITS[field]) {
    throw new HttpError(400, `The ${FIELD_LABELS[field]} must be ${BRANDING_LIMITS[field]} characters or fewer.`);
  }
  return applyWordFilter(value, words);
}

export const settingWrite = (env: Env, key: string, value: string): ForumStatement => forumDb(env).prepare(
  "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
  "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
).bind(key, value, nowSeconds());

// One batch: a value upserts its row, an empty value removes it (default back).
function brandingWrites(env: Env, values: Branding): ForumStatement[] {
  return FIELDS.map((field) => (values[field]
    ? settingWrite(env, SETTING_KEYS[field], values[field])
    : forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(SETTING_KEYS[field])));
}

// The first-run form's forum name (api/session.ts). siteNameField(env, raw) ->
// the cleaned name, "" when it was left out; 400 for a bad one.
export const siteNameField = (env: Env, raw: unknown): string =>
  (raw === undefined ? "" : cleanField({ name: raw }, "name", filterWords(env)));
export const siteNameWrite = (env: Env, name: string): ForumStatement => settingWrite(env, SETTING_KEYS.name, name);

async function saveBranding(request: Request, env: Env) {
  await requireStaff(request, env);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "send the forum name, tagline and footer.");
  }
  const words = filterWords(env);
  const values = brandingOf((field) => cleanField(body, field, words));
  await forumDb(env).batch(brandingWrites(env, values));
  return json({ saved: true, ...(await readBranding(env)) });
}

export async function handleBrandingRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  // `saved` is what the owner stored ("" = default): the desk edits that, so
  // saving an untouched form never pins the English defaults over the
  // translated copy.
  if (path === "/api/branding" && method === "GET") {
    const saved = await readStoredBranding(env);
    return json({ ...withDefaults(saved), saved, defaults: BRANDING_DEFAULTS, limits: BRANDING_LIMITS });
  }
  if (path === "/api/admin/branding" && method === "POST") return saveBranding(request, env);
  return null;
}
