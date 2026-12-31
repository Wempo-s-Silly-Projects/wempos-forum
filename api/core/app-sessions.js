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

// Sessions that belong to one of the forum's apps (api/app-signin.js makes
// them). Their token has its own shape, so a website session never costs the
// extra look in app_sessions.
import { randomToken } from "./crypto.js";
import { db, nowSeconds } from "./db.js";
import { HttpError } from "./errors.js";
import { isModuleOn } from "./modules.js";

export const APP_SIGN_IN_MODULE = "app-sign-in";
const TOKEN = /^app_[A-Za-z0-9_-]{43}$/;
const DAY = 24 * 60 * 60;
const NOTE_USE_EVERY_SECONDS = 60 * 60;
/** How many apps one member can be signed in to. */
export const MOST_APPS = 20;
export const APP_COUNT_SQL = "(SELECT COUNT(*) FROM app_sessions a JOIN sessions s ON s.token_hash = a.token_hash WHERE a.user_id = ? AND s.expires_at > ?)";
/** An app with the admin tools signs in again every week. */
export const appSessionSeconds = (desk) => (desk ? 7 : 30) * DAY;

export const newAppToken = () => `app_${randomToken(32)}`;
export const isAppToken = (token) => TOKEN.test(token);

// Whatever asks for the password, opens another way in or shuts the person's own
// ways in is for the website: an app never sees a password, and a stolen app
// session can't dig itself in, throw its owner out or make somebody else staff.
const WEBSITE_ONLY = Object.freeze([
  /^PATCH \/api\/me\/password$/, /^POST \/api\/me\/delete$/, /^(?:POST|DELETE) \/api\/me\/email$/, /^POST \/api\/me\/totp\//,
  /^(?:POST|DELETE) \/api\/me\/passkeys(?:\/|$)/, /^POST \/api\/me\/accounts-v2\/upgrade$/, /^POST \/api\/ownership\//,
  /^POST \/api\/me\/sessions\/sign-out-others$/, /^POST \/api\/admin\/users\/[^/]+\/promote$/,
  /^POST \/api\/api-keys$/, /^POST \/api\/webhooks$/, /^POST \/api\/app-signin\/approve$/,
]);

/** Refuses an app's session what only the website may do. */
export function assertNotWebsiteOnly(request, session) {
  if (!session.app) return;
  const asked = `${request.method} ${new URL(request.url).pathname}`;
  if (!WEBSITE_ONLY.some((pattern) => pattern.test(asked))) return;
  throw new HttpError(403, "that only works on the website. open the forum in your browser, sign in there and do it in settings.", { code: "app_session_not_allowed" });
}

/** The app a session belongs to, as the API says it. */
export const describeApp = ({ id, app, device, desk, expires_at: end }) => ({
  id: Number(id), name: app, device, desk: Number(desk) === 1, expiresAt: new Date(Number(end) * 1000).toISOString(),
});

/**
 * Takes back every yes no app has picked up yet, for somebody who secures their
 * account. Call it before their sessions go: an app that's just quicker than
 * this has a session by then, and loses that one with the others.
 */
export async function dropWaitingCodes(request, env, userId) {
  // Off: nobody can pick one up, and this may be a database without the table.
  if (!(await isModuleOn(env, APP_SIGN_IN_MODULE, request))) return;
  await db(env).prepare("DELETE FROM app_signin_codes WHERE user_id = ?").bind(userId).run();
}

/** Keeps "last used" about an hour right, so using an app isn't a write each time. */
export async function noteAppUse(env, { id, last_used_at: last }) {
  const now = nowSeconds();
  if (now - Number(last) < NOTE_USE_EVERY_SECONDS) return;
  await db(env).prepare("UPDATE app_sessions SET last_used_at = ? WHERE id = ?").bind(now, id).run()
    .catch((error) => console.error("couldn't note that an app was used:", error instanceof Error ? error.message : "unknown"));
}
