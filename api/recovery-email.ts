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

// Optional recovery email (2026-12-20). Wempo: "we are going to collect
// emails now for password recovery". Design reviewed with ChatGPT the same
// day (/mnt/project-files/chatgpt-desk/2026-12-20-recovery-email-review.md):
//
// - A member adds an address in Settings > Account with their password (and
//   2FA code when it's on), after ticking an unchecked box that says we'll
//   only use it for resets and security notices. It only counts once the
//   24-hour link in the verify mail is opened; until then the old address (if
//   any) stays in place.
// - "Forgot password?" takes a username or an address and ALWAYS answers the
//   same way, whether or not anything matched, so it never reveals an account
//   or an address. The same address may sit on several accounts (adding one
//   never says "already in use"); the reset mail then lists one link per
//   account. Links are single use, 30 minutes, and stored only as SHA-256.
// - A reset sets the new password and signs the account out everywhere. It
//   keeps passkeys, 2FA and backup codes, and 2FA is still asked at sign-in:
//   a hijacked inbox must not strip the stronger factors.
// - Quiet caps: the login limiter per network and per typed identity, plus 3
//   mails an hour / 6 a day per account. A capped request answers exactly like
//   a sent one. No hard site-wide cap; a warning is logged near the
//   provider's daily quota and a refused send fails softly.
// - Never shown to other members or staff, never marketing. In the export;
//   gone with the account (accountDeletionStatements + FK cascade).
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { requireCsrf, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds, randomToken, sha256Hex } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { hashPassword, isValidPassword, verifyPassword } from "./core/passwords.ts";
import { assertPasswordPolicy } from "./core/password-policy.ts";
import { revealTotpSecret } from "./core/totp-secret-box.ts";
import { mailConfigured, sendMail } from "./core/mailer.ts";
import { codeAnswer, verifyCodeAnswer } from "./twofa.ts";
import { siteName } from "./branding.ts";
import { canConsentAlone } from "./core/eu-consent-ages.ts";
import { readMemberFacts } from "./core/member-facts.ts";
import { visitorCountry } from "./core/signup-consent.ts";
import { getSetting } from "./core/site-settings.ts";
import { executionContextFor } from "./search-index.ts";
import { wroteRow } from "./core/write-result.ts";

export const VERIFY_TTL_SECONDS = 24 * 60 * 60;
export const RESET_TTL_SECONDS = 30 * 60;
export const MAILS_PER_ACCOUNT_HOUR = 3;
export const MAILS_PER_ACCOUNT_DAY = 6;
// Resend's free plan sends 100 a day; warn in the logs before it bites.
const SITE_DAILY_WARNING = 80;
const MAX_ACCOUNTS_PER_ADDRESS = 5;
const MAX_EMAIL_LENGTH = 254;
const MAX_LOCAL_PART_LENGTH = 64;
const SEND_LOG_DAYS = 2;
// Bump when the tick-box wording changes, so stored rows say which one was
// agreed to (en.json recoveryEmail.consent).
export const RECOVERY_CONSENT_VERSION = "2026-12-20";

const NO_STORE = { "Cache-Control": "no-store" };
const LINK_INVALID = "that link expired or was already used. ask for a new one.";
const EMAIL_UNAVAILABLE = "email recovery isn't switched on here yet.";
const FORGOT_REPLY = { ok: true };

type MailKind = "verify" | "reset" | "notice";
type Notice = "changed" | "removed" | "reset";

// Deliberately plain: one @, no spaces or brackets, a dot in the domain.
// The verify mail is the real check.
const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]+$/;

export function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) return "";
  const local = email.slice(0, email.indexOf("@"));
  return local.length <= MAX_LOCAL_PART_LENGTH ? email : "";
}

function requireMail(env: Env): void {
  if (!mailConfigured(env)) throw new HttpError(503, EMAIL_UNAVAILABLE);
}

// The recovery email is optional and rests on its own consent box, so with
// eu_consent_age_enforced on (OFF by default) the member has to be old enough
// to agree alone where they live (api/core/eu-consent-ages.ts). The answer is
// the same as "not switched on here": it never mentions an age. Addresses that
// are already saved stay, and can always be removed.
async function mayAgreeAlone(request: Request, env: Env, userId: number): Promise<boolean> {
  if (!(await getSetting(env, "eu_consent_age_enforced", request))) return true;
  const facts = await readMemberFacts(forumDb(env), userId);
  return canConsentAlone([facts.country, visitorCountry(request)], facts.ageBracket);
}

// Runs a mail task after the reply when the worker gave us a context, so a
// matched and an unmatched forgot request take the same time. Tests (no
// context) wait for it.
async function afterReply(request: Request, task: Promise<unknown>): Promise<void> {
  const context = executionContextFor(request);
  if (context?.waitUntil) context.waitUntil(task);
  else await task;
}

async function underAccountCaps(db: ForumDb, userId: number): Promise<boolean> {
  const now = nowSeconds();
  const row = await db.prepare(
    "SELECT SUM(created_at > ?) AS hour, COUNT(*) AS day FROM email_sends WHERE user_id = ? AND created_at > ?",
  ).bind(now - 60 * 60, userId, now - 24 * 60 * 60).first();
  return (Number(row?.hour) || 0) < MAILS_PER_ACCOUNT_HOUR && (Number(row?.day) || 0) < MAILS_PER_ACCOUNT_DAY;
}

async function recordSends(db: ForumDb, userIds: readonly number[], kind: MailKind): Promise<void> {
  if (userIds.length === 0) return;
  const now = nowSeconds();
  await db.batch(userIds.map((userId) =>
    db.prepare("INSERT INTO email_sends (user_id, kind, created_at) VALUES (?, ?, ?)").bind(userId, kind, now)));
  const site = await db.prepare("SELECT COUNT(*) AS n FROM email_sends WHERE created_at > ?")
    .bind(now - 24 * 60 * 60).first();
  if ((Number(site?.n) || 0) >= SITE_DAILY_WARNING) {
    console.warn("recovery email: near the mail provider's daily quota", Number(site?.n));
  }
}

async function mintToken(
  db: ForumDb, userId: number, purpose: "verify" | "reset", email: string | null = null,
): Promise<string> {
  const token = randomToken(32);
  const now = nowSeconds();
  const ttl = purpose === "verify" ? VERIFY_TTL_SECONDS : RESET_TTL_SECONDS;
  await db.batch([
    db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = ?").bind(userId, purpose),
    db.prepare(
      "INSERT INTO email_tokens (token_hash, user_id, purpose, email, consent_version, created_at, expires_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(
      await sha256Hex(token), userId, purpose, email,
      purpose === "verify" ? RECOVERY_CONSENT_VERSION : null, now, now + ttl,
    ),
  ]);
  return token;
}

// --- the mails (English for now; plain text, no tokens in subjects) --------

export function verifyMailText(site: string, username: string, link: string) {
  return {
    subject: `confirm your recovery email for ${site}`,
    text: [
      `hi ${username}!`,
      "",
      `someone (hopefully you) added this address as the recovery email for the account "${username}" on ${site}.`,
      "",
      "to confirm it, open this link in the next 24 hours:",
      link,
      "",
      "once it's confirmed, we'll only use this address to send password reset links and important account security notices. never marketing.",
      "",
      "didn't do this? just ignore this email and nothing changes.",
      "",
      `- ${site}`,
    ].join("\n"),
  };
}

export function resetMailText(site: string, entries: readonly { username: string; link: string }[]) {
  const lines = entries.map(({ username, link }) => `${username}:\n${link}`);
  return {
    subject: `reset your password on ${site}`,
    text: [
      "hi!",
      "",
      `someone asked to reset the password on ${site} for ${entries.length === 1 ? "the account" : "the accounts"} below. ` +
        "each link works once, for 30 minutes:",
      "",
      ...lines.flatMap((line) => [line, ""]),
      "a reset signs that account out everywhere. if it uses two-factor sign-in, you'll still need your code.",
      "",
      "didn't ask for this? ignore this email and your password stays the same.",
      "",
      `- ${site}`,
    ].join("\n"),
  };
}

const NOTICE_LINES: Readonly<Record<Notice, string>> = Object.freeze({
  changed: "the recovery email for your account was changed to a different address, so this one won't get reset links anymore.",
  removed: "the recovery email was removed from your account, so this address won't get reset links anymore.",
  reset: "the password for your account was just reset with a link sent to this address, and the account was signed out everywhere.",
});

export function noticeMailText(site: string, username: string, notice: Notice) {
  return {
    subject: `security notice for your ${site} account`,
    text: [
      `hi ${username}!`,
      "",
      NOTICE_LINES[notice],
      "",
      "if that was you, you're all set. if it wasn't, sign in and change your password, or email the forum's contact address from the privacy page.",
      "",
      `- ${site}`,
    ].join("\n"),
  };
}

async function sendNotice(env: Env, userId: number, to: string, username: string, notice: Notice): Promise<void> {
  const db = forumDb(env);
  if (!(await underAccountCaps(db, userId))) return;
  const mail = noticeMailText(await siteName(env), username, notice);
  if (await sendMail(env, { to, ...mail })) await recordSends(db, [userId], "notice");
}

// --- identity check for settings changes --------------------------------------

async function assertPasswordAndCode(env: Env, db: ForumDb, userId: number, body: Record<string, unknown>): Promise<void> {
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  if (currentPassword.length < 1 || currentPassword.length > 128) {
    throw new HttpError(401, "your current password isn't right.");
  }
  const row = await db.prepare(
    "SELECT u.totp_enabled, u.totp_secret, u.password_salt, u.password_hash, u.password_version, a.algorithm FROM users u " +
      "LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
  if (!row || !(await verifyPassword(currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  if (Number(row.totp_enabled) === 1 && row.totp_secret) {
    const code = codeAnswer(body.code);
    if (!code) throw new HttpError(400, "type the 6-digit code from your authenticator app, or a backup code.");
    const liveSecret = (await revealTotpSecret(env, userId, "totp_secret", row.totp_secret)).secret;
    if (!(await verifyCodeAnswer(db, userId, liveSecret, code, row.algorithm))) {
      throw new HttpError(401, "that code isn't right, so nothing was changed.");
    }
  }
}

// --- reads --------------------------------------------------------------------

async function readRecoveryEmail(db: ForumDb, userId: number) {
  const [saved, pending] = await Promise.all([
    db.prepare("SELECT email, verified_at, consent_version FROM account_emails WHERE user_id = ? LIMIT 1").bind(userId).first(),
    db.prepare(
      "SELECT email, expires_at FROM email_tokens WHERE user_id = ? AND purpose = 'verify' AND expires_at > ? LIMIT 1",
    ).bind(userId, nowSeconds()).first(),
  ]);
  return {
    email: saved ? String(saved.email) : null,
    verifiedAt: saved ? new Date(Number(saved.verified_at) * 1000).toISOString() : null,
    consentVersion: saved ? String(saved.consent_version) : null,
    pending: pending
      ? { email: String(pending.email), expiresAt: new Date(Number(pending.expires_at) * 1000).toISOString() }
      : null,
  };
}

// The export's block (api/export.ts): the address, when it was confirmed and
// which wording was agreed to, plus any address still waiting for its link.
export async function recoveryEmailForExport(db: ForumDb, userId: number) {
  const data = await readRecoveryEmail(db, userId);
  return data.email || data.pending ? data : null;
}

// Daily sweep (worker.ts scheduled): expired links and old send counts.
export async function pruneEmailTokens(env: Pick<Env, "FORUM_DB">): Promise<void> {
  const db = forumDb(env);
  const now = nowSeconds();
  await db.batch([
    db.prepare("DELETE FROM email_tokens WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM email_sends WHERE created_at <= ?").bind(now - SEND_LOG_DAYS * 24 * 60 * 60),
  ]);
}

// --- routes -------------------------------------------------------------------

async function handleSettingsRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (method === "GET") {
    const session = await requireSignedInRead(request, env);
    await rateLimit(request, env, "read", String(session.user.id));
    const userId = Number(session.user.id);
    const totp = await db.prepare("SELECT totp_enabled FROM users WHERE id = ? LIMIT 1").bind(userId).first();
    const saved = await readRecoveryEmail(db, userId);
    return json({
      // Off only while there's nothing saved, so a saved address can be removed.
      available: mailConfigured(env) && (saved.email !== null || await mayAgreeAlone(request, env, userId)),
      // The settings form shows its 2FA code box only when it's needed.
      twoFactor: Number(totp?.totp_enabled) === 1,
      ...saved,
    }, 200, NO_STORE);
  }
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  const body = await readJson(request);
  if (method === "POST") {
    requireMail(env);
    if (!(await mayAgreeAlone(request, env, userId))) throw new HttpError(403, EMAIL_UNAVAILABLE);
    const email = normalizeEmail(body.email);
    if (!email) throw new HttpError(400, "that doesn't look like an email address.");
    if (body.consent !== true) throw new HttpError(400, "tick the box to say we can use this address for resets and security notices.");
    await rateLimit(request, env, "password-change", String(userId));
    await assertPasswordAndCode(env, db, userId, body);
    if (!(await underAccountCaps(db, userId))) {
      throw new HttpError(429, "that's a lot of emails for one day. try again tomorrow.");
    }
    const token = await mintToken(db, userId, "verify", email);
    const mail = verifyMailText(await siteName(env), session.user.username, `${url.origin}/signin#verify=${token}`);
    if (!(await sendMail(env, { to: email, ...mail }))) {
      await db.prepare("DELETE FROM email_tokens WHERE token_hash = ?").bind(await sha256Hex(token)).run();
      throw new HttpError(502, "couldn't send the email right now. try again in a bit.");
    }
    await recordSends(db, [userId], "verify");
    return json({ pending: { email } }, 200, NO_STORE);
  }
  if (method === "DELETE") {
    await rateLimit(request, env, "password-change", String(userId));
    await assertPasswordAndCode(env, db, userId, body);
    const saved = await db.prepare("SELECT email FROM account_emails WHERE user_id = ? LIMIT 1").bind(userId).first();
    await db.batch([
      db.prepare("DELETE FROM account_emails WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM email_tokens WHERE user_id = ?").bind(userId),
    ]);
    if (saved) await afterReply(request, sendNotice(env, userId, String(saved.email), session.user.username, "removed"));
    return json({ removed: true }, 200, NO_STORE);
  }
  return null;
}

// The three guest POSTs ride the same gate as sign-in: same origin plus the
// guest session's CSRF token, so another site can't fire them for a visitor.
async function handleVerifyRoute(request: Request, env: Env) {
  const db = forumDb(env);
  await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const body = await readJson(request);
  const token = typeof body.token === "string" && body.token.length <= 128 ? body.token : "";
  if (!token) throw new HttpError(400, LINK_INVALID);
  const now = nowSeconds();
  const claimed = await db.prepare(
    "DELETE FROM email_tokens WHERE token_hash = ? AND purpose = 'verify' AND expires_at > ? " +
      "RETURNING user_id, email, consent_version",
  ).bind(await sha256Hex(token), now).first();
  if (!claimed?.email) throw new HttpError(400, LINK_INVALID);
  const userId = Number(claimed.user_id);
  const email = String(claimed.email);
  const old = await db.prepare(
    "SELECT e.email, u.username FROM users u LEFT JOIN account_emails e ON e.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
  if (!old) throw new HttpError(400, LINK_INVALID);
  await db.prepare(
    "INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, consent_version = excluded.consent_version, " +
      "verified_at = excluded.verified_at",
  ).bind(userId, email, String(claimed.consent_version || RECOVERY_CONSENT_VERSION), now, now).run();
  if (old.email && old.email !== email) {
    await afterReply(request, sendNotice(env, userId, String(old.email), String(old.username), "changed"));
  }
  return json({ verified: true, email }, 200, NO_STORE);
}

type ResetTarget = { readonly id: number; readonly username: string; readonly email: string };

async function findResetTargets(db: ForumDb, identity: string): Promise<ResetTarget[]> {
  const email = identity.includes("@") ? normalizeEmail(identity) : "";
  if (identity.includes("@") && !email) return [];
  const { results } = email
    ? await db.prepare(
      "SELECT u.id, u.username, e.email FROM account_emails e JOIN users u ON u.id = e.user_id " +
        "WHERE e.email = ? ORDER BY u.id LIMIT ?",
    ).bind(email, MAX_ACCOUNTS_PER_ADDRESS).all()
    : await db.prepare(
      "SELECT u.id, u.username, e.email FROM users u JOIN account_emails e ON e.user_id = u.id " +
        "WHERE u.username_key = ? LIMIT 1",
    ).bind(identity.toLowerCase()).all();
  return (results ?? []).map((row) => ({ id: Number(row.id), username: String(row.username), email: String(row.email) }));
}

async function sendResetLinks(env: Env, origin: string, identity: string): Promise<void> {
  const db = forumDb(env);
  const targets = await findResetTargets(db, identity);
  const allowed: ResetTarget[] = [];
  for (const target of targets) {
    if (await underAccountCaps(db, target.id)) allowed.push(target);
  }
  if (allowed.length === 0) return;
  const entries = [];
  for (const target of allowed) {
    entries.push({ username: target.username, link: `${origin}/signin#reset=${await mintToken(db, target.id, "reset")}` });
  }
  const to = allowed[0]?.email ?? "";
  const mail = resetMailText(await siteName(env), entries);
  if (await sendMail(env, { to, ...mail })) await recordSends(db, allowed.map((target) => target.id), "reset");
}

async function handleForgotRoute(request: Request, env: Env, url: URL) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  requireMail(env);
  const body = await readJson(request);
  const identity = typeof body.identity === "string" ? body.identity.trim() : "";
  if (identity.length < 1 || identity.length > MAX_EMAIL_LENGTH) {
    throw new HttpError(400, "type your username or your recovery email.");
  }
  await rateLimit(request, env, "login", "forgot:" + identity.toLowerCase());
  // Same reply whatever happens next; a failure inside is logged, not shown.
  const task = sendResetLinks(env, url.origin, identity).catch((error: unknown) => {
    console.error("password reset mail failed:", error instanceof Error ? error.message : "unknown");
  });
  await afterReply(request, task);
  return json(FORGOT_REPLY, 200, NO_STORE);
}

async function handleResetRoute(request: Request, env: Env) {
  const db = forumDb(env);
  await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const body = await readJson(request);
  const token = typeof body.token === "string" && body.token.length <= 128 ? body.token : "";
  if (!token) throw new HttpError(400, LINK_INVALID);
  if (!isValidPassword(body.password)) throw new HttpError(400, "password must be 12–128 characters long.");
  await assertPasswordPolicy(env, request, body.password);
  const claimed = await db.prepare(
    "DELETE FROM email_tokens WHERE token_hash = ? AND purpose = 'reset' AND expires_at > ? RETURNING user_id",
  ).bind(await sha256Hex(token), nowSeconds()).first();
  if (!claimed) throw new HttpError(400, LINK_INVALID);
  const userId = Number(claimed.user_id);
  const password = await hashPassword(body.password, env.PASSWORD_PEPPER);
  // New password, every session gone, any other reset link gone. Passkeys,
  // 2FA and backup codes stay (see the header).
  const results = await db.batch([
    db.prepare("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ?")
      .bind(password.salt, password.hash, password.version, userId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'reset'").bind(userId),
  ]);
  if (!wroteRow(results[0])) throw new HttpError(400, LINK_INVALID);
  const row = await db.prepare(
    "SELECT u.username, e.email FROM users u JOIN account_emails e ON e.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
  if (row) await afterReply(request, sendNotice(env, userId, String(row.email), String(row.username), "reset"));
  return json({ reset: true }, 200, NO_STORE);
}

export async function handleRecoveryEmailRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/auth/recovery" && method === "GET") {
    return json({ available: mailConfigured(env) }, 200, NO_STORE);
  }
  if (path === "/api/me/email") return handleSettingsRoutes(request, env, url, path, method);
  if (method !== "POST") return null;
  if (path === "/api/auth/email/verify") return handleVerifyRoute(request, env);
  if (path === "/api/auth/password/forgot") return handleForgotRoute(request, env, url);
  if (path === "/api/auth/password/reset") return handleResetRoute(request, env);
  return null;
}
