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

// Signing in to the forum's own apps through the browser (module app-sign-in).
// The whole trip is in docs/native-clients.md. In short: the app opens
// /app-signin, the member says yes there, and the app trades the code it gets
// for a session of its own. PKCE (RFC 7636, S256) ties the code to the app that
// asked: a code alone is worth nothing.
//
//   GET    /api/app-signin          -> { version }: this forum has it
//   POST   /api/app-signin/approve  the page's yes -> { to } or { code, expiresAt }
//   POST   /api/app-signin/redeem   { verifier, code } -> { user, csrfToken, app } and the cookie
//   GET    /api/me/apps             the member's signed-in apps
//   DELETE /api/me/apps/<id>        signs one out
import { APP_NAMES, appReturnAddress, readAppRequest } from "../public/js/shared/app-signin.js";
import { appRole, assertNetworkNotBanned, assertNotBanned, assertStaffTwoFactor, createAppSession, requireSignedInRead, requireUser } from "./core/auth.js";
import { declaredClient } from "./core/altcha.js";
import { base64Url, equalConstantTime, randomToken, sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { isKidAccount } from "./core/kid-limits.js";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.js";
import { isAdminOrOwner, publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { noteStaffAction } from "./core/staff-log.js";
import { publicUser, userById } from "./core/shapers.js";
import { LABEL_MAX, notifyStatement } from "./notifications.js";
import { APP_COUNT_SQL, MOST_APPS } from "./core/app-sessions.js";
import { assertPasswordAndCode } from "./recovery-email.js";
import { assertNoActiveBan } from "./session.js";

const VERSION = 1;
const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });
const SENT_CODE_SECONDS = 2 * 60;
const TYPED_CODE_SECONDS = 5 * 60;
const MOST_TRIES = 5;
const VERIFIER = /^[A-Za-z0-9_-]{43}$/;
const MAX_CODE_CHARS = 64;
// 32 letters and digits that don't look alike, so a random byte picks evenly.
const TYPED_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const TYPED_CHARS = 10;

const iso = (seconds) => new Date(Number(seconds) * 1000).toISOString();
const wrong = () => new HttpError(400, "that code isn't right. check it and try again.", { code: "app_code_wrong" });
const gone = () => new HttpError(400, "that sign-in ran out or was already used. start again in the app.", { code: "app_code_gone" });

function typedCode() {
  const letters = [...crypto.getRandomValues(new Uint8Array(TYPED_CHARS))].map((byte) => TYPED_LETTERS[byte & 31]).join("");
  return `${letters.slice(0, 5)}-${letters.slice(5)}`;
}

/** A typed code however it was typed. A sent one is left alone: it's never this short. */
const plainCode = (code) => {
  const letters = code.replace(/[\s-]/g, "");
  return letters.length === TYPED_CHARS ? letters.toUpperCase() : code;
};

async function challengeOf(verifier) {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

/** The admin tools in an app take a staff account, two-step sign-in, and the password and a code right now. */
async function assertMayGiveDesk(request, env, user, body) {
  if (!isAdminOrOwner(user.role)) throw new HttpError(403, "only admins and the owner can use the admin tools in an app.");
  assertStaffTwoFactor(user);
  await rateLimit(request, env, "password-change", String(user.id));
  await assertPasswordAndCode(env, user.id, { currentPassword: body.currentPassword, code: body.code });
  noteStaffAction(request, user.id);
}

async function approve(request, env) {
  const { user, tokenHash } = await requireUser(request, env);
  await rateLimit(request, env, "write", `app-signin:${user.id}`);
  const body = await readJson(request);
  const ask = readAppRequest((name) => (typeof body?.[name] === "string" ? body[name] : null));
  if (!ask) throw new HttpError(400, "the app's sign-in link is broken. start again in the app.");
  await assertNotBanned(env, user.id);
  if (ask.isTyped && await isKidAccount(db(env), user.id)) {
    throw new HttpError(403, "your account can't sign in to an app with a code. use an app on this device instead.");
  }
  if (ask.wantsDesk) await assertMayGiveDesk(request, env, user, body);

  const code = ask.isTyped ? typedCode() : randomToken(32);
  const now = nowSeconds();
  const expiresAt = now + (ask.isTyped ? TYPED_CODE_SECONDS : SENT_CODE_SECONDS);
  // One yes for each thing an app asks: saying it again gives no second code.
  const [, stored] = await db(env).batch([
    db(env).prepare("DELETE FROM app_signin_codes WHERE expires_at <= ?").bind(now),
    db(env).prepare(
      "INSERT INTO app_signin_codes (challenge, code_hash, session_hash, user_id, app, device, desk, expires_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? " +
        `WHERE ${APP_COUNT_SQL} < ? ` +
        "ON CONFLICT (challenge) DO NOTHING",
    ).bind(ask.challenge, await sha256Hex(plainCode(code)), tokenHash, user.id, ask.app, ask.device, ask.wantsDesk ? 1 : 0, expiresAt, user.id, now, MOST_APPS),
  ]);
  if (!wroteRow(stored)) {
    throw new HttpError(409, `that didn't work. start again in the app. and if ${MOST_APPS} apps are signed in already, sign one out in settings first.`);
  }
  return json(ask.isTyped ? { code, expiresAt: iso(expiresAt) } : { to: appReturnAddress(ask, { code }) }, 200, NO_STORE);
}

/** They said yes as staff with two-step sign-in on; that has to be so when the app picks it up too. */
async function assertStillStaff(env, userId) {
  const row = await db(env).prepare("SELECT role, totp_enabled FROM users WHERE id = ? LIMIT 1").bind(userId).first();
  const role = publicRole(row?.role ?? "");
  if (!isAdminOrOwner(role)) throw gone();
  assertStaffTwoFactor({ role, totpEnabled: Number(row.totp_enabled) === 1 });
}

/** The waiting yes this app may have, with one of its tries spent. */
async function takeTry(env, verifier, code) {
  if (!VERIFIER.test(verifier) || !code || code.length > MAX_CODE_CHARS) throw wrong();
  // Counted before the code is looked at, so guesses sent all at once still count.
  const waiting = await db(env).prepare(
    "UPDATE app_signin_codes SET tries = tries + 1 WHERE challenge = ? AND tries < ? AND expires_at > ? RETURNING *",
  ).bind(await challengeOf(verifier), MOST_TRIES, nowSeconds()).first();
  if (!waiting) throw gone();
  if (!equalConstantTime(await sha256Hex(plainCode(code)), waiting.code_hash)) throw Number(waiting.tries) < MOST_TRIES ? wrong() : gone();
  return waiting;
}

/** The app picks its device's name, so a long one gets cut, never the warning after it. */
function noticeText({ app, device, desk }) {
  const text = (where) => `${APP_NAMES[app]}${where} just signed in to your account${desk ? ", with admin tools" : ""}. wasn't you? sign it out in settings > security and change your password.`;
  const named = (name) => text(` (it calls itself "${name}")`);
  if (!device) return text("");
  if (named(device).length <= LABEL_MAX) return named(device);
  const letters = [...device];
  while (letters.length > 0 && named(`${letters.join("")}…`).length > LABEL_MAX) letters.pop();
  return named(`${letters.join("")}…`);
}

async function redeem(request, env) {
  // Only a browser sends this one, and no page has any business here.
  if (request.headers.has("Sec-Fetch-Site") || !declaredClient(request)) throw new HttpError(403, "this address is only for the forum's apps.");
  await rateLimit(request, env, "login");
  await assertNetworkNotBanned(request, env);
  const body = await readJson(request);
  const [verifier, code] = [body?.verifier, body?.code].map((value) => (typeof value === "string" ? value.trim() : ""));
  const waiting = await takeTry(env, verifier, code);
  const userId = Number(waiting.user_id);
  const hasDesk = Number(waiting.desk) === 1;

  await assertNoActiveBan(env, userId);
  await assertMaintenanceLoginAllowed(env, userId);
  const user = await userById(env, userId);
  if (!user) throw gone();
  if (hasDesk) await assertStillStaff(env, userId);
  const session = await createAppSession(request, env, waiting);
  if (!session) throw gone();
  await notifyStatement(db(env), userId, noticeText({ ...waiting, desk: hasDesk })).run();
  const shown = publicUser(user);
  return json({ user: { ...shown, role: appRole(shown.role, hasDesk) }, csrfToken: session.csrfToken, app: session.app }, 200, { ...NO_STORE, "Set-Cookie": session.setCookie });
}

async function listApps(request, env) {
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", String(session.user.id));
  const found = await rows(db(env).prepare(
    "SELECT a.id, a.app, a.device, a.desk, a.created_at, a.last_used_at FROM app_sessions a JOIN sessions s ON s.token_hash = a.token_hash " +
      "WHERE a.user_id = ? AND s.expires_at > ? ORDER BY a.id DESC LIMIT ?",
  ).bind(session.user.id, nowSeconds(), MOST_APPS * 2));
  return json({
    apps: found.map((row) => ({
      id: Number(row.id), name: row.app, device: row.device, desk: Number(row.desk) === 1,
      createdAt: iso(row.created_at), lastUsedAt: iso(row.last_used_at), current: Number(row.id) === session.app?.id,
    })),
  }, 200, NO_STORE);
}

async function signOutApp(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", `app-signin:${user.id}`);
  const ended = await db(env).prepare(
    "DELETE FROM sessions WHERE token_hash = (SELECT token_hash FROM app_sessions WHERE id = ? AND user_id = ?)",
  ).bind(Number(id), user.id).run();
  if (!wroteRow(ended)) fail(404, "not_found");
  return json({ ok: true }, 200, NO_STORE);
}

export const handleAppSignInRoutes = routesFrom([
  { path: /^\/api\/app-signin$/, GET: () => json({ version: VERSION }, 200, NO_STORE), strict: true },
  { path: /^\/api\/app-signin\/approve$/, POST: approve, strict: true },
  { path: /^\/api\/app-signin\/redeem$/, POST: redeem, strict: true },
  { path: /^\/api\/me\/apps$/, GET: listApps, strict: true },
  { path: /^\/api\/me\/apps\/([1-9][0-9]{0,14})$/, DELETE: signOutApp, strict: true },
]);
