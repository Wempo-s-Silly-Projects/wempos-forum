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

// Welcome banner + welcome message (Discourse-parity D11): Discourse's
// enable_welcome_banner and send_welcome_message, rebuilt for this forum (no
// Discourse code). Off by default (the "welcome" module).
//   - The banner shows on home to guests and to members inside their first
//     welcome_banner_new_member_days days, never to established members.
//     Members dismiss it in their own browser (public/js/welcome-banner.js).
//   - The message is one label-only notification at sign-up.
// Built against Discourse's advisories:
//   - GHSA-5mm6-j5vq-6884: the member's name went into the banner as HTML.
//     Here the server sends plain text and the name separately; the client
//     paints both with textContent only.
//   - GHSA-5f4f-35fx-gqhq: banner data reached guests on login-required
//     sites. /api/welcome is not on the guest allow-list
//     (api/core/login-required.ts), so those guests get 403.
//   - GHSA-8v26-9f7h-jc8x: members set banners by mass assignment. The text
//     here is a site setting, written only through the staff settings desk.
import { forumDb } from "./core/forum-db.ts";
import { readSession } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { getNumberSetting, getSetting } from "./core/site-settings.ts";
import { notifyStatement } from "./notifications.ts";

export const WELCOME_MODULE = "welcome";
// Label-only notification rows carry this prefix; the client swaps an empty
// rest for its own translated welcome line (public/js/notifications.js).
export const WELCOME_LABEL_PREFIX = "welcome:";
const DAY_SECONDS = 24 * 60 * 60;

// isNewMember(createdAt, days, now) -> true while the account is inside its
// first `days` days. 0 days means members never count as new.
export function isNewMember(createdAt: unknown, days: number, now: number = nowSeconds()): boolean {
  const joined = Number(createdAt);
  if (!Number.isFinite(joined) || !Number.isInteger(days) || days <= 0) return false;
  return now - joined < days * DAY_SECONDS;
}

async function joinedAt(env: Env, userId: unknown): Promise<unknown> {
  const row = await forumDb(env).prepare("SELECT created_at FROM users WHERE id = ? LIMIT 1").bind(userId).first();
  return row?.created_at ?? null;
}

async function readWelcome(request: Request, env: Env) {
  await rateLimit(request, env, "read");
  const none = json({ banner: null }, 200, { "Cache-Control": "no-store" });
  if (!(await getSetting(env, "enable_welcome_banner", request))) return none;
  // A broken session read is a guest view, never an error.
  const viewer = await readSession(request, env).then((session) => session?.user ?? null, () => null);
  if (viewer) {
    const days = await getNumberSetting(env, "welcome_banner_new_member_days", request);
    if (!isNewMember(await joinedAt(env, viewer.id), days)) return none;
  }
  const text = String(await getSetting(env, "welcome_banner_text", request) ?? "");
  const banner = { text, name: viewer ? String(viewer.username ?? "") : null };
  return json({ banner }, 200, { "Cache-Control": "no-store" });
}

// sendWelcomeMessage(env, userId, request): one notification for a brand-new
// member, when the module and send_welcome_message are both on. Never throws:
// a missing welcome note must not fail a sign-up that already happened.
export async function sendWelcomeMessage(env: Env, userId: number, request: Request | null = null): Promise<boolean> {
  try {
    if (!(await isModuleOn(env, WELCOME_MODULE, request))) return false;
    if (!(await getSetting(env, "send_welcome_message", request))) return false;
    const text = String(await getSetting(env, "welcome_message_text", request) ?? "");
    await notifyStatement(forumDb(env), Number(userId), WELCOME_LABEL_PREFIX + text).run();
    return true;
  } catch {
    return false;
  }
}

export async function handleWelcomeRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== "/api/welcome") return null;
  if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
  return readWelcome(request, env);
}
