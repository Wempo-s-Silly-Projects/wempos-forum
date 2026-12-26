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

// Auto-translate off switch (2026-12-20, owner OK): a signed-in member's
// account copy of "don't send posts to the AI translator for me". Guests
// keep the same choice in their browser only (src/client/auto-translate-pref.ts);
// this route just lets the choice follow a member to other devices, and
// /api/session carries it as user.autoTranslate. It switches off AI
// translation only, nothing else.
//
// Storage: one site_settings row per member who turned it off,
// "translate_off.<userId>" (like hide_profile.<userId>), so no migration.
// No row = on, the default. Account deletion removes the row.
import { forumDb } from "./forum-db.ts";
import { requireSignedInRead, requireUser } from "./auth.ts";
import { HttpError, json, rateLimit, readJson } from "./http.ts";
import { nowSeconds } from "./crypto.ts";

export const AUTO_TRANSLATE_OFF_PREFIX = "translate_off.";
export const AUTO_TRANSLATE_PATH = "/api/me/auto-translate";

/** Is auto-translate on for this member? Never throws: a failed read means on. */
export async function readAutoTranslate(env: Pick<Env, "FORUM_DB">, userId: unknown): Promise<boolean> {
  try {
    const row = await forumDb(env).prepare("SELECT 1 AS off FROM site_settings WHERE key = ? LIMIT 1")
      .bind(AUTO_TRANSLATE_OFF_PREFIX + Number(userId)).first();
    return !row;
  } catch {
    return true;
  }
}

// GET/PUT /api/me/auto-translate. GET answers { on }; PUT { on: true|false }
// stores it (signed in, CSRF, write-rate-limited).
export async function handleAutoTranslateRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== AUTO_TRANSLATE_PATH || (method !== "GET" && method !== "PUT")) return null;
  // Reads skip the CSRF check like every signed-in GET; the write keeps it.
  const session = method === "GET" ? await requireSignedInRead(request, env) : await requireUser(request, env);
  const userId = Number(session.user.id);
  if (method === "GET") return json({ on: await readAutoTranslate(env, userId) });
  await rateLimit(request, env, "write", String(userId));
  const body = await readJson(request);
  if (typeof body.on !== "boolean") throw new HttpError(400, "send on as true or false.");
  const db = forumDb(env);
  if (body.on) {
    await db.prepare("DELETE FROM site_settings WHERE key = ?").bind(AUTO_TRANSLATE_OFF_PREFIX + userId).run();
  } else {
    await db.prepare(
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(AUTO_TRANSLATE_OFF_PREFIX + userId, String(nowSeconds()), nowSeconds()).run();
  }
  return json({ on: body.on });
}
