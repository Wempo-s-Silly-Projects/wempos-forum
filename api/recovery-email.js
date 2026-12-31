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

// The optional recovery email and "forgot password?".
//
// - Adding an address takes the password (and 2FA code), a ticked box, and
//   opening the 24-hour link. Until then the old address stays.
// - "Forgot" always answers the same, so it never says whether an account or
//   an address exists. One address may sit on several accounts.
// - Links work once and only their SHA-256 is stored. A reset signs the
//   account out everywhere but keeps passkeys, 2FA and backup codes: a stolen
//   inbox must not strip the stronger factors.
// - A kid account can't add one: the only address it has is the parent's
//   (docs/kid-accounts.md). One that's already there can still be removed.
//   Their reset links and the notice after a reset go to the parent.
// - A new password, however it's set, clears every link still waiting.
// - A capped send answers exactly like a real one. Nobody else, staff
//   included, ever sees the address.
import { assertStaffTwoFactor, requireCsrf, requireSignedInRead, requireUser } from "./core/auth.js";
import { randomToken, sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, scalar, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { assertNotKidAccount, isKidAccount, NOT_KID_SQL } from "./core/kid-limits.js";
import { mailConfigured, sendMail } from "./core/mailer.js";
import { assertPasswordPolicy } from "./core/password-policy.js";
import { hashPassword, isValidPassword, verifyPassword } from "./core/passwords.js";
import { noticeMail, resetMail, verifyMail } from "./core/recovery-mails.js";
import { publicRole } from "./core/roles.js";
import { revealTotpSecret } from "./core/totp-secret-box.js";
import { kidResetLetter, kidResetDoneLetter } from "./kids/letters.js";
import { openEmail, userRow } from "./kids/sealed-email.js";
import { siteName } from "./branding.js";
import { codeAnswer, verifyCodeAnswer } from "./twofa.js";
import { removeWebhooksOf } from "./webhook-calls.js";

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
export const TOKEN_TTL_SECONDS = Object.freeze({ verify: DAY, reset: 30 * 60 });
export const MAILS_PER_ACCOUNT_HOUR = 3;
export const MAILS_PER_ACCOUNT_DAY = 6;
// The mail provider's free plan sends 100 a day; the log warns before that.
const SITE_DAILY_WARNING = 80;
const SEND_LOG_SECONDS = 2 * DAY;
const MAX_ACCOUNTS_PER_ADDRESS = 5;
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_PART_LENGTH = 64;
const MAX_ANSWER_LENGTH = 128;
// Bump when the tick-box wording changes: rows say which one was agreed to.
export const RECOVERY_CONSENT_VERSION = "2026-12-20";

const LINK_INVALID = "that link expired or was already used. ask for a new one.";
const WRONG_PASSWORD = "your current password isn't right.";

const privateJson = (data) => json(data, 200, { "Cache-Control": "no-store" });
const iso = (seconds) => new Date(Number(seconds) * 1000).toISOString();

// Plain on purpose: one @, no spaces or brackets, a dot in the domain. The
// verify mail is the real check.
const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]+$/;

/** The address trimmed and lowercased, or "" when it isn't one. */
export function normalizeEmail(value) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length <= MAX_EMAIL_LENGTH && email.indexOf("@") <= MAX_LOCAL_PART_LENGTH && EMAIL_PATTERN.test(email) ? email : "";
}

function requireMail(env) {
  if (!mailConfigured(env)) throw new HttpError(503, "email recovery isn't switched on here yet.");
}

// Mail goes out after the reply, so a matched and an unmatched request take
// the same time. A failure is logged, never shown. Tests have no ctx and wait.
async function afterReply(ctx, task) {
  const logged = task.catch((error) => console.error("recovery mail failed:", error instanceof Error ? error.message : "unknown"));
  if (ctx?.waitUntil) ctx.waitUntil(logged);
  else await logged;
}

// ---- sending ----------------------------------------------------------------

// Takes one of the account's sends before the mail goes out, in one statement,
// so asking many times at once can't beat the caps. Null when they're used up.
async function reserveSend(env, userId, kind) {
  const row = await db(env).prepare(
    "INSERT INTO email_sends (user_id, kind, created_at) SELECT ?1, ?2, ?3 " +
      "WHERE (SELECT COUNT(*) FROM email_sends WHERE user_id = ?1 AND created_at > ?4) < ?5 " +
      "AND (SELECT COUNT(*) FROM email_sends WHERE user_id = ?1 AND created_at > ?6) < ?7 RETURNING id",
  ).bind(userId, kind, nowSeconds(), nowSeconds() - HOUR, MAILS_PER_ACCOUNT_HOUR, nowSeconds() - DAY, MAILS_PER_ACCOUNT_DAY).first();
  return row ? Number(row.id) : null;
}

const giveBackSends = (env, sendIds) =>
  db(env).batch(sendIds.map((id) => db(env).prepare("DELETE FROM email_sends WHERE id = ?").bind(id)));

/** Sends one mail on its reserved sends; a mail that fails gives them back. */
async function sendReserved(env, sendIds, to, mail) {
  if (!(await sendMail(env, { to, ...mail }))) {
    await giveBackSends(env, sendIds);
    return false;
  }
  const today = Number(await scalar(db(env).prepare("SELECT COUNT(*) AS n FROM email_sends WHERE created_at > ?").bind(nowSeconds() - DAY), "n"));
  if (today >= SITE_DAILY_WARNING) console.warn("recovery email: near the mail provider's daily quota", today);
  return true;
}

async function sendNotice(env, { userId, to, username, notice }) {
  const send = await reserveSend(env, userId, "notice");
  if (send) await sendReserved(env, [send], to, noticeMail(await siteName(env), username, notice));
}

/**
 * A fresh link token. It replaces any older one with the same purpose. With a
 * session, null when that one ended in the meantime (a reset, a sign-out).
 */
async function mintToken(env, userId, purpose, email = null, sessionHash = null) {
  const token = randomToken(32);
  const now = nowSeconds();
  const [, stored] = await db(env).batch([
    db(env).prepare(
      "DELETE FROM email_tokens WHERE user_id = ? AND purpose = ? " +
        "AND (? IS NULL OR EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND user_id = ?))",
    ).bind(userId, purpose, sessionHash, sessionHash, userId),
    db(env).prepare(
      "INSERT INTO email_tokens (token_hash, user_id, purpose, email, consent_version, created_at, expires_at) SELECT ?, ?, ?, ?, ?, ?, ? " +
        "WHERE ? IS NULL OR EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND user_id = ?)",
    ).bind(
      await sha256Hex(token), userId, purpose, email, purpose === "verify" ? RECOVERY_CONSENT_VERSION : null,
      now, now + TOKEN_TTL_SECONDS[purpose], sessionHash, sessionHash, userId,
    ),
  ]);
  return wroteRow(stored) ? token : null;
}

// ---- the settings card ------------------------------------------------------

async function readRecoveryEmail(env, userId) {
  const [saved, pending] = await Promise.all([
    db(env).prepare("SELECT email, verified_at, consent_version FROM account_emails WHERE user_id = ? LIMIT 1").bind(userId).first(),
    db(env).prepare(
      "SELECT email, expires_at FROM email_tokens WHERE user_id = ? AND purpose = 'verify' AND expires_at > ? LIMIT 1",
    ).bind(userId, nowSeconds()).first(),
  ]);
  return {
    email: saved ? String(saved.email) : null,
    verifiedAt: saved ? iso(saved.verified_at) : null,
    consentVersion: saved ? String(saved.consent_version) : null,
    pending: pending ? { email: String(pending.email), expiresAt: iso(pending.expires_at) } : null,
  };
}

/** The member's own export: their address, or null when there's none. */
export async function recoveryEmailForExport(env, userId) {
  const data = await readRecoveryEmail(env, userId);
  return data.email || data.pending ? data : null;
}

/** The password, and a 2FA code when 2FA is on. */
export async function assertPasswordAndCode(env, userId, { currentPassword, code: rawCode }) {
  const typed = typeof currentPassword === "string" && currentPassword.length <= MAX_ANSWER_LENGTH ? currentPassword : "";
  const row = typed && (await db(env).prepare(
    "SELECT u.totp_enabled, u.totp_secret, u.password_salt, u.password_hash, u.password_version, a.algorithm FROM users u " +
      "LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first());
  if (!row || !(await verifyPassword(typed, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, WRONG_PASSWORD);
  }
  if (Number(row.totp_enabled) !== 1 || !row.totp_secret) return;
  const code = codeAnswer(rawCode);
  if (!code) throw new HttpError(400, "type the 6-digit code from your authenticator app, or a backup code.");
  const { secret } = await revealTotpSecret(env, userId, "totp_secret", row.totp_secret);
  if (!(await verifyCodeAnswer(db(env), userId, secret, code, row.algorithm))) {
    throw new HttpError(401, "that code isn't right, so nothing was changed.");
  }
}

async function readCard(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read", String(user.id));
  const userId = Number(user.id);
  const [saved, kid] = await Promise.all([readRecoveryEmail(env, userId), isKidAccount(db(env), userId)]);
  return privateJson({ available: mailConfigured(env), canAdd: !kid, twoFactor: Boolean(user.totpEnabled), ...saved });
}

async function addEmail(request, env, url) {
  const { user, tokenHash } = await requireUser(request, env);
  const userId = Number(user.id);
  await assertNotKidAccount(env, userId);
  const body = await readJson(request);
  requireMail(env);
  const email = normalizeEmail(body.email);
  if (!email) throw new HttpError(400, "that doesn't look like an email address.");
  if (body.consent !== true) throw new HttpError(400, "tick the box to say we can use this address for resets and security notices.");
  await rateLimit(request, env, "password-change", String(userId));
  await assertPasswordAndCode(env, userId, body);
  const send = await reserveSend(env, userId, "verify");
  if (!send) throw new HttpError(429, "that's a lot of emails for one day. try again tomorrow.", { headers: { "Retry-After": "86400" } });
  const token = await mintToken(env, userId, "verify", email, tokenHash);
  if (!token) {
    await giveBackSends(env, [send]);
    throw new HttpError(401, "your session ran out. reload the page and sign in again.");
  }
  const mail = verifyMail(await siteName(env), user.username, `${url.origin}/signin#verify=${token}`);
  if (!(await sendReserved(env, [send], email, mail))) {
    await db(env).prepare("DELETE FROM email_tokens WHERE token_hash = ?").bind(await sha256Hex(token)).run();
    throw new HttpError(502, "couldn't send the email right now. try again in a bit.");
  }
  return privateJson({ pending: { email } });
}

async function removeEmail(request, env, ctx) {
  const { user } = await requireUser(request, env);
  const userId = Number(user.id);
  const body = await readJson(request);
  await rateLimit(request, env, "password-change", String(userId));
  await assertPasswordAndCode(env, userId, body);
  const [removed] = await db(env).batch([
    db(env).prepare("DELETE FROM account_emails WHERE user_id = ? RETURNING email").bind(userId),
    db(env).prepare("DELETE FROM email_tokens WHERE user_id = ?").bind(userId),
  ]);
  const to = removed.results?.[0]?.email;
  if (to) await afterReply(ctx, sendNotice(env, { userId, to, username: user.username, notice: "removed" }));
  return privateJson({ removed: true });
}

// ---- links from the mails ---------------------------------------------------

// The guest routes ride the sign-in gate: same origin plus the guest
// session's CSRF token, so another site can't fire them for a visitor.
async function requireGuestPost(request, env) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "login");
}

const linkInvalid = () => new HttpError(400, LINK_INVALID);

async function tokenHashFrom({ token }) {
  if (typeof token !== "string" || !token || token.length > MAX_ANSWER_LENGTH) throw linkInvalid();
  return sha256Hex(token);
}

async function confirmEmail(request, env, ctx) {
  await requireGuestPost(request, env);
  const tokenHash = await tokenHashFrom(await readJson(request));
  const now = nowSeconds();
  const claimed = await db(env).prepare(
    "DELETE FROM email_tokens WHERE token_hash = ? AND purpose = 'verify' AND expires_at > ? RETURNING user_id, email, consent_version",
  ).bind(tokenHash, now).first();
  if (!claimed?.email) throw linkInvalid();
  const userId = Number(claimed.user_id);
  const email = String(claimed.email);
  const old = await db(env).prepare(
    "SELECT e.email, u.username FROM users u LEFT JOIN account_emails e ON e.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
  if (!old) throw linkInvalid();
  await db(env).prepare(
    "INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, consent_version = excluded.consent_version, verified_at = excluded.verified_at",
  ).bind(userId, email, String(claimed.consent_version || RECOVERY_CONSENT_VERSION), now, now).run();
  if (old.email && old.email !== email) {
    await afterReply(ctx, sendNotice(env, { userId, to: String(old.email), username: String(old.username), notice: "changed" }));
  }
  return privateJson({ verified: true, email });
}

async function findResetTargets(env, identity) {
  const select = "SELECT u.id, u.username, e.email FROM account_emails e JOIN users u ON u.id = e.user_id WHERE " + `${NOT_KID_SQL("u")} AND `;
  if (!identity.includes("@")) return rows(db(env).prepare(select + "u.username_key = ? LIMIT 1").bind(identity.toLowerCase()));
  const email = normalizeEmail(identity);
  return email ? rows(db(env).prepare(select + "e.email = ? ORDER BY u.id LIMIT ?").bind(email, MAX_ACCOUNTS_PER_ADDRESS)) : [];
}

/** The parent's address when this is a kid account, or null. It's sealed, so it can only be found by the kid's username. */
async function parentEmail(env, userId) {
  const kid = await db(env).prepare("SELECT parent_email FROM kid_accounts WHERE user_id = ?").bind(userId).first();
  return kid ? openEmail(env, userRow(userId), kid.parent_email) : null;
}

async function sendKidResetLink(env, origin, username) {
  const kid = await db(env).prepare("SELECT u.id, u.username FROM users u JOIN kid_accounts k ON k.user_id = u.id WHERE u.username_key = ?")
    .bind(username.toLowerCase()).first();
  if (!kid) return false;
  const userId = Number(kid.id);
  const to = await parentEmail(env, userId);
  const send = to && (await reserveSend(env, userId, "reset"));
  if (send) {
    const link = `${origin}/signin#reset=${await mintToken(env, userId, "reset")}`;
    await sendReserved(env, [send], to, kidResetLetter({ site: await siteName(env), username: kid.username, link }));
  }
  return true;
}

async function sendResetLinks(env, origin, identity) {
  if (await sendKidResetLink(env, origin, identity)) return;
  const targets = [];
  for (const target of await findResetTargets(env, identity)) {
    const send = await reserveSend(env, Number(target.id), "reset");
    if (send) targets.push({ ...target, send });
  }
  if (!targets.length) return;
  const entries = await Promise.all(targets.map(async ({ id, username }) =>
    ({ username, link: `${origin}/signin#reset=${await mintToken(env, Number(id), "reset")}` })));
  await sendReserved(env, targets.map(({ send }) => send), String(targets[0].email), resetMail(await siteName(env), entries));
}

async function forgotPassword(request, env, url, ctx) {
  await requireGuestPost(request, env);
  requireMail(env);
  const { identity: raw } = await readJson(request);
  const identity = typeof raw === "string" ? raw.trim() : "";
  if (!identity || identity.length > MAX_EMAIL_LENGTH) throw new HttpError(400, "type your username or your recovery email.");
  await rateLimit(request, env, "login", "forgot:" + identity.toLowerCase());
  await afterReply(ctx, sendResetLinks(env, url.origin, identity));
  return privateJson({ ok: true });
}

async function tellAboutReset(env, { userId, username, email }) {
  const parent = await parentEmail(env, userId);
  if (!parent) return email ? sendNotice(env, { userId, to: String(email), username, notice: "reset" }) : undefined;
  const send = await reserveSend(env, userId, "notice");
  if (send) await sendReserved(env, [send], parent, kidResetDoneLetter({ site: await siteName(env), username }));
}

async function resetPassword(request, env, ctx) {
  await requireGuestPost(request, env);
  const body = await readJson(request);
  const tokenHash = await tokenHashFrom(body);
  if (!isValidPassword(body.password)) throw new HttpError(400, "password must be 12–128 characters long.");
  await assertPasswordPolicy(env, request, body.password);
  const live = "FROM email_tokens WHERE token_hash = ? AND purpose = 'reset' AND expires_at > ?";
  const member = await db(env).prepare(
    `SELECT u.id, u.username, u.role, u.totp_enabled, e.email FROM users u LEFT JOIN account_emails e ON e.user_id = u.id WHERE u.id = (SELECT user_id ${live})`,
  ).bind(tokenHash, nowSeconds()).first();
  if (!member) throw linkInvalid();
  // Like every password change: staff need 2FA first. Checked before the link
  // is spent, so it still works once 2FA is on.
  assertStaffTwoFactor({ role: publicRole(member.role), totpEnabled: Number(member.totp_enabled) === 1 });
  const { salt, hash, version } = await hashPassword(body.password, env.PASSWORD_PEPPER);
  const userId = Number(member.id);
  // Spending the link is what makes it work once: two at a time, one wins.
  if (!wroteRow(await db(env).prepare("DELETE " + live).bind(tokenHash, nowSeconds()).run())) throw linkInvalid();
  const [changed] = await db(env).batch([
    db(env).prepare("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ?").bind(salt, hash, version, userId),
    db(env).prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    db(env).prepare("DELETE FROM api_keys WHERE user_id = ?").bind(userId),
    db(env).prepare("DELETE FROM email_tokens WHERE user_id = ?").bind(userId),
    db(env).prepare("DELETE FROM totp_challenges WHERE user_id = ?").bind(userId),
    db(env).prepare("DELETE FROM ownership_offers WHERE from_id = ?").bind(userId),
  ]);
  if (!wroteRow(changed)) throw linkInvalid();
  await removeWebhooksOf(env, userId);
  await afterReply(ctx, tellAboutReset(env, { userId, username: String(member.username), email: member.email }));
  return privateJson({ reset: true });
}

// ---- upkeep and routes ------------------------------------------------------

/** The daily sweep: expired links and old send counts. */
export async function pruneEmailTokens(env) {
  const now = nowSeconds();
  await db(env).batch([
    db(env).prepare("DELETE FROM email_tokens WHERE expires_at <= ?").bind(now),
    db(env).prepare("DELETE FROM email_sends WHERE created_at <= ?").bind(now - SEND_LOG_SECONDS),
  ]);
}

export function handleRecoveryEmailRoutes(request, env, url, path, method, ctx) {
  switch (`${method} ${path}`) {
    case "GET /api/auth/recovery": return privateJson({ available: mailConfigured(env) });
    case "GET /api/me/email": return readCard(request, env);
    case "POST /api/me/email": return addEmail(request, env, url);
    case "DELETE /api/me/email": return removeEmail(request, env, ctx);
    case "POST /api/auth/email/verify": return confirmEmail(request, env, ctx);
    case "POST /api/auth/password/forgot": return forgotPassword(request, env, url, ctx);
    case "POST /api/auth/password/reset": return resetPassword(request, env, ctx);
    default: return null;
  }
}
