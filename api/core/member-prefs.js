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

// Two per-member switches stored as one site_settings row each, so neither
// needs a migration. No row means the default; account deletion removes both.
//
// Auto-translate off ("translate_off.<id>"): "don't send posts to the AI
// translator for me". Guests keep this in their browser only; the route just
// lets a member's choice follow them, and /api/session carries it.
//
// Hide my profile ("hide_profile.<id>", Discourse's allow_users_to_hide_profile
// and hide_profile): while staff allow it, everyone but staff and the member
// gets only the name, avatar and role. The read gate is in post-flags.js and
// every side door (JSON, recent posts, wall, theme sheet, cakeday chip)
// checks it, after Discourse's GHSA-jwww-46gv-564m (bio in <meta>) and
// GHSA-q83g-cj26-j4x5 (user onebox). Turning the setting off shows every
// profile again; choices stay stored for next time.
import { db, nowSeconds, saveSettingRow } from "./db.js";
import { requireSignedInRead, requireUser } from "./auth.js";
import { dropGuestCopiesStatement } from "./edge-cache.js";
import { HttpError } from "./errors.js";
import { json, rateLimit, readJson } from "./http.js";
import { getSetting } from "./settings.js";
import { HIDE_PROFILE_PREFIX } from "./post-flags.js";

export { HIDE_PROFILE_PREFIX };
export const AUTO_TRANSLATE_OFF_PREFIX = "translate_off.";
export const AUTO_TRANSLATE_PATH = "/api/me/auto-translate";
export const HIDE_PROFILE_PATH = "/api/me/hide-profile";

const flagKey = (prefix, userId) => prefix + Number(userId);

async function readFlag(env, prefix, userId) {
  return Boolean(await db(env).prepare("SELECT 1 AS flag FROM site_settings WHERE key = ? LIMIT 1").bind(flagKey(prefix, userId)).first());
}

function flagStatement(env, prefix, userId, on) {
  if (!on) return db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(flagKey(prefix, userId));
  const now = nowSeconds();
  return saveSettingRow(db(env), flagKey(prefix, userId), String(now), now);
}

/** Is auto-translate on for this member? A failed read means on. */
export async function readAutoTranslate(env, userId) {
  try {
    return !(await readFlag(env, AUTO_TRANSLATE_OFF_PREFIX, userId));
  } catch {
    return true;
  }
}

/**
 * Discourse's default_hide_profile: a new member starts with the row the
 * toggle writes. Never fatal: a failed write just means the profile starts shown.
 */
export async function applyDefaultHideProfile(env, userId, request = null) {
  try {
    if (!(await getSetting(env, "default_hide_profile", request))) return false;
    const now = nowSeconds();
    await db(env).prepare("INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)")
      .bind(flagKey(HIDE_PROFILE_PREFIX, userId), String(now), now).run();
    return true;
  } catch {
    return false;
  }
}

// Reads skip the CSRF check like every signed-in GET; writes keep it and
// count against the write rate limit.
async function prefSession(request, env, method) {
  const session = method === "GET" ? await requireSignedInRead(request, env) : await requireUser(request, env);
  if (method !== "GET") await rateLimit(request, env, "write", String(session.user.id));
  return Number(session.user.id);
}

async function readBoolean(request, field) {
  const body = await readJson(request);
  if (typeof body[field] !== "boolean") throw new HttpError(400, `send ${field} as true or false.`);
  return body[field];
}

/** GET/PUT /api/me/auto-translate: { on }. */
export async function handleAutoTranslateRoutes(request, env, url, path, method) {
  if (path !== AUTO_TRANSLATE_PATH || (method !== "GET" && method !== "PUT")) return null;
  const userId = await prefSession(request, env, method);
  if (method === "GET") return json({ on: await readAutoTranslate(env, userId) });
  const on = await readBoolean(request, "on");
  await flagStatement(env, AUTO_TRANSLATE_OFF_PREFIX, userId, !on).run();
  return json({ on });
}

/** GET/PUT /api/me/hide-profile: { allowed, hidden }. Banned members may still hide. */
export async function handleHideProfileRoutes(request, env, url, path, method) {
  if (path !== HIDE_PROFILE_PATH || (method !== "GET" && method !== "PUT")) return null;
  const userId = await prefSession(request, env, method);
  const allowed = await getSetting(env, "allow_users_to_hide_profile", request);
  if (method === "GET") return json({ allowed, hidden: await readFlag(env, HIDE_PROFILE_PREFIX, userId) });
  const hidden = await readBoolean(request, "hidden");
  if (hidden && !allowed) throw new HttpError(403, "hiding profiles isn't turned on here.");
  // Together or not at all: nobody hears they're hidden while an old copy of
  // the member list still shows them.
  await db(env).batch([flagStatement(env, HIDE_PROFILE_PREFIX, userId, hidden), dropGuestCopiesStatement(db(env))]);
  return json({ allowed, hidden });
}
