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

// Who owns the forum. There is exactly one owner, and the role only ever
// moves in a single statement, so there is never none and never two.
//
//   GET  /api/ownership            the offer that is waiting, for the two people in it
//   POST /api/ownership/offer      { username, currentPassword, code }  owner -> an admin with 2FA
//   POST /api/ownership/accept     { currentPassword, code }  the old owner becomes an admin
//   POST /api/ownership/cancel     either of them
//   GET  /api/admin/actions?before=   the staff action log, owner only
//   POST /api/auth/owner-recovery  { key, username, password }
//
// Owner recovery is for a lost or stolen owner account. It doesn't exist until
// whoever runs the server sets OWNER_RECOVERY_KEY (32 characters or more), and
// each key works once. It makes that account the only owner with a new
// password, and drops every other way into it: sessions, passkeys, API keys,
// 2FA and the recovery email.
import { requireAdmin, requireCsrf, requireStaff } from "./core/auth.js";
import { equalConstantTime, sha256Hex } from "./core/crypto.js";
import { db, isoTime, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { assertPasswordPolicy } from "./core/password-policy.js";
import { hashPassword, isValidPassword } from "./core/passwords.js";
import { ROLE_ADMIN_DB, ROLE_MEMBER_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { noteStaffAction, readStaffActions } from "./core/staff-log.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { notifyStatement } from "./notifications.js";
import { assertPasswordAndCode } from "./recovery-email.js";
import { removeWebhooksOf } from "./webhook-calls.js";

const OFFER_SECONDS = 7 * 24 * 60 * 60;
const MIN_KEY_LENGTH = 32;
const NO_STORE = Object.freeze({ "Cache-Control": "private, no-store" });

// An admin who can take the forum over: 2FA on, not banned.
const READY_ADMIN = `u.role = '${ROLE_ADMIN_DB}' AND u.totp_enabled = 1 AND NOT ${ACTIVE_BAN_SQL("u.id")}`;

const usernameKey = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");
const person = (id, username) => ({ id: Number(id), username });

const readOffer = (env, userId) => db(env).prepare(
  "SELECT o.*, f.username AS from_name, t.username AS to_name FROM ownership_offers o JOIN users f ON f.id = o.from_id JOIN users t ON t.id = o.to_id " +
    "WHERE o.expires_at > ? AND ? IN (o.from_id, o.to_id)",
).bind(nowSeconds(), userId).first();

async function waiting(request, env) {
  const { user } = await requireStaff(request, env, false);
  const offer = await readOffer(env, user.id);
  return json({
    offer: offer && { from: person(offer.from_id, offer.from_name), to: person(offer.to_id, offer.to_name), expiresAt: isoTime(offer.expires_at) },
  }, 200, NO_STORE);
}

async function offerIt(request, env) {
  const { user } = await requireAdmin(request, env);
  await rateLimit(request, env, "password-change", String(user.id));
  const body = await readJson(request);
  const heir = await db(env).prepare(`SELECT u.id, u.username FROM users u WHERE u.username_key = ? AND ${READY_ADMIN}`).bind(usernameKey(body.username)).first();
  if (!heir) throw new HttpError(400, "pick an admin who has two-factor sign-in on. make them an admin first if they aren't one yet.");
  await assertPasswordAndCode(env, user.id, body);
  const now = nowSeconds();
  await db(env).batch([
    db(env).prepare("INSERT OR REPLACE INTO ownership_offers (id, from_id, to_id, created_at, expires_at) VALUES (1, ?, ?, ?, ?)")
      .bind(user.id, heir.id, now, now + OFFER_SECONDS),
    notifyStatement(db(env), Number(heir.id), `${user.username} wants to hand the forum over to you. open your settings, security tab, to accept or say no.`),
  ]);
  return json({ offer: { from: person(user.id, user.username), to: person(heir.id, heir.username), expiresAt: isoTime(now + OFFER_SECONDS) } }, 201, NO_STORE);
}

async function accept(request, env) {
  const { user } = await requireStaff(request, env);
  await rateLimit(request, env, "password-change", String(user.id));
  const offer = await readOffer(env, user.id);
  if (Number(offer?.to_id) !== user.id) fail(404, "ownership_offer_missing");
  await assertPasswordAndCode(env, user.id, await readJson(request));
  // Everything is asked again in the statement that moves the role. The old
  // owner steps down first: the database allows one owner at a time.
  const stillOffered = "EXISTS (SELECT 1 FROM ownership_offers o JOIN users f ON f.id = o.from_id JOIN users u ON u.id = o.to_id " +
    `WHERE o.to_id = ?1 AND o.from_id = ?2 AND o.expires_at > ?3 AND f.role = '${ROLE_OWNER_DB}' AND ${READY_ADMIN})`;
  const [moved] = await db(env).batch([
    db(env).prepare(
      `UPDATE users SET role = '${ROLE_ADMIN_DB}' WHERE role = '${ROLE_OWNER_DB}' AND ${stillOffered}`,
    ).bind(user.id, Number(offer.from_id), nowSeconds()),
    db(env).prepare(`UPDATE users SET role = '${ROLE_OWNER_DB}' WHERE id = ? AND changes() > 0`).bind(user.id),
    db(env).prepare("INSERT INTO notifications (user_id, created_at, label) SELECT ?, ?, ? WHERE changes() > 0")
      .bind(Number(offer.from_id), nowSeconds(), `${user.username} is the forum's owner now. you're an admin.`),
  ]);
  // The offer itself went with the change of roles (migration 0261).
  if (!wroteRow(moved)) throw new HttpError(409, "that offer isn't open any more. ask the owner for a new one.");
  return json({ role: "owner" }, 200, NO_STORE);
}

async function cancel(request, env) {
  const { user } = await requireStaff(request, env);
  await rateLimit(request, env, "write", String(user.id));
  const gone = await db(env).prepare("DELETE FROM ownership_offers WHERE ? IN (from_id, to_id)").bind(user.id).run();
  if (!wroteRow(gone)) fail(404, "ownership_offer_missing");
  return json({ ok: true }, 200, NO_STORE);
}

async function actions(request, env) {
  await requireAdmin(request, env, false);
  const before = Number(new URL(request.url).searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) throw new HttpError(400, "that page doesn't exist.");
  return json(await readStaffActions(env, before), 200, NO_STORE);
}

// ---- getting back in --------------------------------------------------------------

const OTHER_WAYS_IN = Object.freeze([
  "sessions", "passkeys", "api_keys", "totp_backup_codes", "totp_algorithms", "totp_challenges", "email_tokens", "account_emails", "chat_link_codes",
]);

function recoveryStatements(env, userId, keyHash, { salt, hash, version }) {
  const now = nowSeconds();
  const run = (sql, ...binds) => db(env).prepare(sql).bind(...binds);
  // The new password is there only if this request is the one that used the key.
  const landed = "EXISTS (SELECT 1 FROM users WHERE id = ? AND password_salt = ? AND password_hash = ?)";
  const proof = [userId, salt, hash];
  return [
    run("INSERT OR IGNORE INTO used_recovery_keys (key_hash, used_at) VALUES (?, ?)", keyHash, now),
    run(
      "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?, totp_secret = NULL, totp_pending_secret = NULL, totp_enabled = 0 " +
        "WHERE id = ? AND changes() > 0", salt, hash, version, userId,
    ),
    run(`UPDATE users SET role = '${ROLE_MEMBER_DB}' WHERE role = '${ROLE_OWNER_DB}' AND id <> ? AND ${landed}`, userId, ...proof),
    run(`UPDATE users SET role = '${ROLE_OWNER_DB}' WHERE id = ? AND ${landed}`, userId, ...proof),
    ...OTHER_WAYS_IN.map((table) => run(`DELETE FROM ${table} WHERE user_id = ? AND ${landed}`, userId, ...proof)),
    run(`UPDATE bans SET revoked_at = ?, revocation_reason = 'owner recovery' WHERE user_id = ? AND revoked_at IS NULL AND ${landed}`, now, userId, ...proof),
    run(`DELETE FROM ownership_offers WHERE ${landed}`, ...proof),
  ];
}

async function recover(request, env) {
  const wanted = env.OWNER_RECOVERY_KEY;
  if (typeof wanted !== "string" || wanted.length < MIN_KEY_LENGTH) return null;
  await requireCsrf(request, env);
  await rateLimit(request, env, "setup");
  const { key, username, password } = await readJson(request);
  const keyHash = await sha256Hex(wanted);
  if (typeof key !== "string" || !equalConstantTime(await sha256Hex(key.trim()), keyHash)) throw new HttpError(403, "that recovery key isn't right.");
  if (!isValidPassword(password)) throw new HttpError(400, "password must be 12–128 characters long.");
  await assertPasswordPolicy(env, request, password);
  const member = await db(env).prepare("SELECT id, username FROM users WHERE username_key = ?").bind(usernameKey(username)).first();
  if (!member) fail(404, "member_not_found");
  const [, changed] = await db(env).batch(recoveryStatements(env, Number(member.id), keyHash, await hashPassword(password, env.PASSWORD_PEPPER)));
  if (!wroteRow(changed)) throw new HttpError(409, "that recovery key was already used. set a new one on the server first.");
  await removeWebhooksOf(env, Number(member.id));
  noteStaffAction(request, member.id);
  return json({ recovered: true, username: member.username }, 200, NO_STORE);
}

export const handleOwnershipRoutes = routesFrom([
  { path: /^\/api\/ownership$/, GET: waiting },
  { path: /^\/api\/ownership\/offer$/, POST: offerIt },
  { path: /^\/api\/ownership\/accept$/, POST: accept },
  { path: /^\/api\/ownership\/cancel$/, POST: cancel },
  { path: /^\/api\/admin\/actions$/, GET: actions },
  { path: /^\/api\/auth\/owner-recovery$/, POST: recover },
]);
