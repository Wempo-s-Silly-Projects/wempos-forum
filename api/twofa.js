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

// Two-factor sign-in (TOTP) and its settings. Turning it on needs the
// current password and then a real code, so a typo'd secret can't lock
// anyone out. Each time step is spent once (a code can't be replayed), and
// backup codes burn on use. Seeds are sealed at rest (totp-secret-box.js).
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { assertNetworkNotBanned, assertStillGuest, createSession, requireCsrf, requireUser } from "./core/auth.js";
import { randomToken, sha256Hex } from "./core/crypto.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { verifyPassword } from "./core/passwords.js";
import { publicUser, userByUsernameKey } from "./core/shapers.js";
import { generateTotpSecret, normalizeTotpAlgorithm, otpauthUri, totpMatchStep, verifyTotpCode } from "./core/totp.js";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.js";
import { revealTotpSecret, sealTotpSecret } from "./core/totp-secret-box.js";
import { siteName } from "./branding.js";

const CHALLENGE_TTL_SECONDS = 5 * 60;
const BACKUP_CODE_COUNT = 10;
const BACKUP_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
// Older backup codes were 8 URL-safe characters; they still work until used.
const LEGACY_BACKUP_CODE = /^[A-Za-z0-9_-]{8}$/;

const CODE_PROMPT = "type the 6-digit code from your authenticator app, or a backup code.";
const WRONG_CODE = "that code isn't right, so nothing was changed.";
const RAN_OUT = "this verification ran out. sign in again.";

/** A trimmed code from the body, or "" for anything that isn't a sane string. */
export const codeAnswer = (value) => (typeof value === "string" && value.length <= 128 ? value.trim() : "");

const isSixDigitCode = (value) => typeof value === "string" && /^\d{6}$/.test(value.trim());

/** "abcde-fghij" or "ABCDEFGHIJ" -> "ABCDEFGHIJ"; null when it isn't a backup code. */
export function normalizeBackupCode(value) {
  if (typeof value !== "string") return null;
  const compact = value.replace(/[\s-]/g, "").toUpperCase();
  return /^[A-Z2-7]{10}$/.test(compact) ? compact : null;
}

function mintBackupCode() {
  const chars = Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => BACKUP_ALPHABET[byte & 31]);
  return chars.slice(0, 5).join("") + "-" + chars.slice(5).join("");
}

// Each step counts once: the stored step only ever moves forward.
async function claimTotpStep(database, userId, step) {
  const claimed = await database.prepare(
    "INSERT INTO totp_used_steps (user_id, last_step) VALUES (?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET last_step = excluded.last_step WHERE excluded.last_step > totp_used_steps.last_step",
  ).bind(userId, step).run();
  return wroteRow(claimed);
}

/** Checks an authenticator code (spending its step) or burns a backup code. */
export async function verifyCodeAnswer(database, userId, secret, code, algorithm) {
  if (isSixDigitCode(code)) {
    if (typeof secret !== "string" || secret === "") return false;
    const step = await totpMatchStep(secret, code, nowSeconds(), normalizeTotpAlgorithm(algorithm));
    return step !== null && claimTotpStep(database, userId, step);
  }
  const backup = LEGACY_BACKUP_CODE.test(code) ? code : normalizeBackupCode(code);
  if (!backup) return false;
  const burned = await database.prepare("DELETE FROM totp_backup_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL")
    .bind(userId, await sha256Hex(backup)).run();
  return wroteRow(burned);
}

/**
 * Mints the short-lived token the password step hands to the code step, or
 * null when the password isn't the one that was checked any more.
 */
export async function issueTotpChallenge(database, userId, passwordHash) {
  const token = randomToken(24);
  const now = nowSeconds();
  const added = await database.prepare("INSERT INTO totp_challenges (token_hash, user_id, created_at, expires_at) " +
    "SELECT ?, id, ?, ? FROM users WHERE id = ? AND password_hash = ?")
    .bind(await sha256Hex(token), now, now + CHALLENGE_TTL_SECONDS, userId, passwordHash).run();
  return wroteRow(added) ? token : null;
}

// A signed-in 2FA settings call: CSRF, the totp limiter, the JSON body.
async function settingsCall(request, env) {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "totp", "user:" + session.user.id);
  return { session, body: await readJson(request) };
}

async function passwordGate(env, body, userId, columns, prompt) {
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  if (currentPassword.length < 1 || currentPassword.length > 128) throw new HttpError(400, prompt);
  const row = await db(env).prepare(
    `SELECT ${columns}, u.password_salt, u.password_hash, u.password_version FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1`,
  ).bind(userId).first();
  if (!row) throw new HttpError(404, "your account could not be found.");
  if (!(await verifyPassword(currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  return row;
}

async function codeGate(env, userId, body, row) {
  const code = codeAnswer(body.code);
  if (!code) throw new HttpError(400, CODE_PROMPT);
  const { secret } = await revealTotpSecret(env, userId, "totp_secret", row.totp_secret);
  if (!(await verifyCodeAnswer(db(env), userId, secret, code, row.algorithm))) throw new HttpError(401, WRONG_CODE);
}

async function startSetup(request, env) {
  const { session, body } = await settingsCall(request, env);
  const userId = session.user.id;
  const row = await passwordGate(env, body, userId, "u.totp_enabled, u.totp_secret", "enter your current password to start two-factor setup.");
  if (Number(row.totp_enabled) === 1 && row.totp_secret) throw new HttpError(409, "two-factor authentication is already on. turn it off first.");
  const algorithm = normalizeTotpAlgorithm(body.algorithm);
  const secret = generateTotpSecret();
  await db(env).batch([
    db(env).prepare("UPDATE users SET totp_pending_secret = ? WHERE id = ?").bind(await sealTotpSecret(env, userId, secret), userId),
    db(env).prepare(
      "INSERT INTO totp_algorithms (user_id, algorithm, created_at) SELECT id, ?, ? FROM users WHERE id = ? AND totp_enabled = 0 " +
        "ON CONFLICT(user_id) DO UPDATE SET algorithm = excluded.algorithm, created_at = excluded.created_at",
    ).bind(algorithm, nowSeconds(), userId),
  ]);
  return json({ secret, otpauth: otpauthUri(secret, await siteName(env), session.user.username, algorithm) });
}

async function confirmSetup(request, env) {
  const { session, body } = await settingsCall(request, env);
  const userId = session.user.id;
  if (!isSixDigitCode(body.code)) throw new HttpError(400, "enter the 6-digit code from your authenticator app.");
  const row = await db(env).prepare(
    "SELECT u.totp_pending_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id " +
      "WHERE u.id = ? AND u.totp_pending_secret IS NOT NULL LIMIT 1",
  ).bind(userId).first();
  if (!row) throw new HttpError(400, "start the two-factor setup first — there is no pending secret.");
  const pending = await revealTotpSecret(env, userId, "totp_pending_secret", row.totp_pending_secret);
  if (!pending.secret || !(await verifyTotpCode(pending.secret, body.code.trim(), nowSeconds(), normalizeTotpAlgorithm(row.algorithm)))) {
    throw new HttpError(401, WRONG_CODE);
  }
  // Guarded on the exact pending box, so a second tab can't finish twice.
  const result = await db(env).prepare(
    "UPDATE users SET totp_secret = totp_pending_secret, totp_pending_secret = NULL, totp_enabled = 1 " +
      "WHERE id = ? AND totp_enabled = 0 AND totp_pending_secret = ?",
  ).bind(userId, pending.stored).run();
  if (!wroteRow(result)) throw new HttpError(409, "two-factor setup already finished in another tab.");
  return json({ totpEnabled: true });
}

async function disableTotp(request, env) {
  const { session, body } = await settingsCall(request, env);
  const userId = session.user.id;
  if (!codeAnswer(body.code)) throw new HttpError(400, CODE_PROMPT);
  const row = await db(env).prepare(
    "SELECT u.totp_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id " +
      "WHERE u.id = ? AND u.totp_enabled = 1 AND u.totp_secret IS NOT NULL LIMIT 1",
  ).bind(userId).first();
  if (!row) throw new HttpError(409, "two-factor authentication isn't on.");
  await codeGate(env, userId, body, row);
  await db(env).batch([
    db(env).prepare("UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = 0 WHERE id = ?").bind(userId),
    db(env).prepare("DELETE FROM totp_backup_codes WHERE user_id = ?").bind(userId),
    db(env).prepare("DELETE FROM totp_algorithms WHERE user_id = ?").bind(userId),
  ]);
  return json({ totpEnabled: false });
}

// New backup codes replace the old set. With 2FA on, a code is needed too.
async function generateBackups(request, env) {
  const { session, body } = await settingsCall(request, env);
  const userId = session.user.id;
  const row = await passwordGate(env, body, userId, "u.totp_enabled, u.totp_secret, a.algorithm", "enter your current password to generate new backup codes.");
  if (Number(row.totp_enabled) === 1 && row.totp_secret) await codeGate(env, userId, body, row);
  const codes = Array.from({ length: BACKUP_CODE_COUNT }, mintBackupCode);
  const now = nowSeconds();
  const inserts = await Promise.all(codes.map(async (raw) =>
    db(env).prepare("INSERT INTO totp_backup_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)").bind(userId, await sha256Hex(normalizeBackupCode(raw)), now)));
  await db(env).batch([db(env).prepare("DELETE FROM totp_backup_codes WHERE user_id = ?").bind(userId), ...inserts]);
  return json({ codes });
}

// The code step of sign-in: the guest session from the password step, the
// challenge token, and a code. The challenge is spent only after the code
// checks out, and the new session is minted only while the member is unbanned.
async function signInWithCode(request, env) {
  const guest = await requireCsrf(request, env);
  await assertNetworkNotBanned(request, env);
  await rateLimit(request, env, "totp", "");
  const body = await readJson(request);
  const token = typeof body.challenge === "string" ? body.challenge : "";
  const code = codeAnswer(body.code);
  if (!token || token.length > 128 || !code) throw new HttpError(400, CODE_PROMPT);
  const now = nowSeconds();
  await db(env).prepare("DELETE FROM totp_challenges WHERE expires_at <= ?").bind(now).run();
  const tokenHash = await sha256Hex(token);
  const challenge = await db(env).prepare("SELECT user_id FROM totp_challenges WHERE token_hash = ? AND expires_at > ? LIMIT 1").bind(tokenHash, now).first();
  if (!challenge) throw new HttpError(401, RAN_OUT);
  const userId = Number(challenge.user_id);
  await rateLimit(request, env, "totp", "user:" + userId);
  const keyRow = await db(env).prepare(
    "SELECT u.username_key, u.password_hash, u.totp_enabled, u.totp_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
  if (!keyRow || Number(keyRow.totp_enabled) !== 1 || !keyRow.totp_secret) throw new HttpError(401, RAN_OUT);
  const user = await userByUsernameKey(env, String(keyRow.username_key));
  if (!user) throw new HttpError(401, RAN_OUT);
  await assertMaintenanceLoginAllowed(env, userId);
  assertStillGuest(guest);
  const { secret } = await revealTotpSecret(env, userId, "totp_secret", keyRow.totp_secret);
  if (!(await verifyCodeAnswer(db(env), userId, secret, code, keyRow.algorithm))) throw new HttpError(401, "that code isn't right.");
  const consumed = await db(env).prepare("DELETE FROM totp_challenges WHERE token_hash = ? AND expires_at > ?").bind(tokenHash, nowSeconds()).run();
  if (!wroteRow(consumed)) throw new HttpError(401, RAN_OUT);
  const session = await createSession(request, env, userId, guest.tokenHash, true, keyRow.password_hash);
  if (!session) throw new HttpError(403, "this account is banned right now.");
  return json({ user: publicUser(user), csrfToken: session.csrfToken }, 200, { "Set-Cookie": session.setCookie });
}

const ROUTES = Object.freeze({
  "/api/me/totp/setup": startSetup,
  "/api/me/totp/confirm": confirmSetup,
  "/api/me/totp/disable": disableTotp,
  "/api/me/totp/backups/generate": generateBackups,
  "/api/auth/totp": signInWithCode,
});

/** POST-only 2FA routes. */
export function handleTotpRoutes(request, env, url, path, method) {
  const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : null;
  return route && method === "POST" ? route(request, env) : null;
}
