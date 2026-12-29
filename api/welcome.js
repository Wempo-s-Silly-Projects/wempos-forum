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

// Welcome banner and welcome message (Discourse's welcome banner and
// send_welcome_message). The banner shows to guests and to members in their
// first N days; the message is one notification sent at sign-up.
import { db, nowSeconds } from "./core/db.js";
import { readSession } from "./core/auth.js";
import { fail } from "./core/errors.js";
import { json, rateLimit } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { getNumberSetting, getSetting } from "./core/settings.js";
import { notifyStatement } from "./notifications.js";

export const WELCOME_MODULE = "welcome";
export const WELCOME_LABEL_PREFIX = "welcome:";
const DAY_SECONDS = 24 * 60 * 60;

/** Joined less than `days` days ago. */
export function isNewMember(createdAt, days, now = nowSeconds()) {
  const joined = Number(createdAt);
  if (!Number.isFinite(joined) || !Number.isInteger(days) || days <= 0) return false;
  return now - joined < days * DAY_SECONDS;
}

async function readWelcome(request, env) {
  await rateLimit(request, env, "read");
  const none = json({ banner: null }, 200, { "Cache-Control": "no-store" });
  if (!(await getSetting(env, "enable_welcome_banner", request))) return none;
  const viewer = await readSession(request, env).then((session) => session?.user ?? null, () => null);
  if (viewer) {
    const days = await getNumberSetting(env, "welcome_banner_new_member_days", request);
    const row = await db(env).prepare("SELECT created_at FROM users WHERE id = ? LIMIT 1").bind(viewer.id).first();
    if (!isNewMember(row?.created_at ?? null, days)) return none;
  }
  const text = String((await getSetting(env, "welcome_banner_text", request)) ?? "");
  return json({ banner: { text, name: viewer ? String(viewer.username ?? "") : null } }, 200, { "Cache-Control": "no-store" });
}

/** Sends the welcome notification. Never throws: a failed send must not break sign-up. */
export async function sendWelcomeMessage(env, userId, request = null) {
  try {
    if (!(await isModuleOn(env, WELCOME_MODULE, request))) return false;
    if (!(await getSetting(env, "send_welcome_message", request))) return false;
    const text = String((await getSetting(env, "welcome_message_text", request)) ?? "");
    await notifyStatement(db(env), Number(userId), WELCOME_LABEL_PREFIX + text).run();
    return true;
  } catch {
    return false;
  }
}

/** GET /api/welcome. */
export async function handleWelcomeRoutes(request, env, url, path, method) {
  if (path !== "/api/welcome") return null;
  if (method !== "GET") fail(405, "method_not_supported");
  return readWelcome(request, env);
}
