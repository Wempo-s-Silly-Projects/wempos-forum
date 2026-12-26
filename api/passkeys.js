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

// Passkeys (WebAuthn). Adding one needs the current password (and a 2FA code
// when 2FA is on). Every ceremony's challenge is stored hashed, bound to the
// session that asked for it, and spent exactly once. Signing in with a
// passkey needs user verification, so it stands in for password + 2FA.
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { assertNetworkNotBanned, createSession, requireCsrf, requireGuestCsrf, requireSignedInRead, requireUser } from "./core/auth.js";
import { sha256Hex } from "./core/crypto.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { verifyPassword } from "./core/passwords.js";
import { revealTotpSecret } from "./core/totp-secret-box.js";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.js";
import { publicUser, userByUsernameKey } from "./core/shapers.js";
import { codeAnswer, verifyCodeAnswer } from "./twofa.js";
import { siteName } from "./branding.js";

export const PASSKEY_CHALLENGE_TTL_SECONDS = 5 * 60;
export const PASSKEY_MAX_PER_USER = 10;
export const PASSKEY_NAME_MAX_LENGTH = 64;

const EXPIRED_REGISTRATION = "This passkey request has expired. Start again.";
const EXPIRED_SIGN_IN = "This passkey sign-in has expired. Try again.";
const UNRECOGNISED = "That passkey was not recognised.";
const AT_LIMIT = "you've hit the passkey limit. remove one first.";
const TRANSPORTS = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);

const storedTransports = (value) => (value ? { transports: String(value).split(",") } : {});

function base64urlToBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function bytesToBase64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeUserHandle(handle) {
  try {
    return new TextDecoder().decode(base64urlToBytes(handle));
  } catch {
    return "";
  }
}

// The relying party is the host the request came to, so beta, previews and
// the live site each keep their own passkeys.
const relyingParty = (url) => ({ rpID: url.hostname, origin: url.origin });

// The challenge the authenticator signed, read from clientDataJSON, so the
// stored copy can be found and spent before the (slower) signature check.
function signedChallenge(response) {
  try {
    const clientData = JSON.parse(new TextDecoder().decode(base64urlToBytes(String(response.response.clientDataJSON))));
    return typeof clientData.challenge === "string" && clientData.challenge.length <= 256 ? clientData.challenge : "";
  } catch {
    return "";
  }
}

function readCeremonyResponse(body) {
  const response = body && typeof body.response === "object" && body.response ? body.response : null;
  if (!response || typeof response.id !== "string" || response.id.length > 1024 || !response.response) return null;
  return response;
}

async function storeChallenge(env, challenge, purpose, sessionHash, userId) {
  await db(env).prepare("DELETE FROM webauthn_challenges WHERE expires_at <= ?").bind(nowSeconds()).run();
  await db(env).prepare("INSERT INTO webauthn_challenges (challenge_hash, purpose, session_hash, user_id, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256Hex(challenge), purpose, sessionHash, userId, nowSeconds() + PASSKEY_CHALLENGE_TTL_SECONDS).run();
}

async function claimChallenge(env, challenge, purpose, sessionHash, userId) {
  if (!challenge) return false;
  const userClause = userId === null ? "user_id IS NULL" : "user_id = ?";
  const binds = [await sha256Hex(challenge), purpose, sessionHash, ...(userId === null ? [] : [userId]), nowSeconds()];
  const claimed = await db(env).prepare(
    "DELETE FROM webauthn_challenges WHERE challenge_hash = ? AND purpose = ? AND session_hash = ? AND " + userClause + " AND expires_at > ?",
  ).bind(...binds).run();
  return wroteRow(claimed);
}

const shapePasskey = (row) => ({
  id: Number(row.id),
  name: row.name,
  createdAt: Number(row.created_at),
  lastUsedAt: row.last_used_at === null || row.last_used_at === undefined ? null : Number(row.last_used_at),
});

// Password always; a 2FA code too when 2FA is on.
async function assertStepUp(env, session, body) {
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  if (currentPassword.length < 1 || currentPassword.length > 128) throw new HttpError(400, "enter your current password to add a passkey.");
  const row = await db(env).prepare(
    "SELECT u.password_salt, u.password_hash, u.password_version, u.totp_enabled, u.totp_secret, a.algorithm FROM users u " +
      "LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(session.user.id).first();
  if (!row || !(await verifyPassword(currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  if (Number(row.totp_enabled) !== 1 || !row.totp_secret) return;
  const code = codeAnswer(body.code);
  if (!code) throw new HttpError(400, "type the 6-digit code from your authenticator app, or a backup code.");
  const { secret } = await revealTotpSecret(env, session.user.id, "totp_secret", row.totp_secret);
  if (!(await verifyCodeAnswer(db(env), session.user.id, secret, code, row.algorithm))) throw new HttpError(401, "that code isn't right, so nothing was changed.");
}

async function registrationOptions(request, env, url) {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "totp", "user:" + session.user.id);
  await assertStepUp(env, session, await readJson(request));
  const existing = (await db(env).prepare("SELECT credential_id, transports FROM passkeys WHERE user_id = ?").bind(session.user.id).all()).results ?? [];
  if (existing.length >= PASSKEY_MAX_PER_USER) throw new HttpError(409, AT_LIMIT);
  const options = await generateRegistrationOptions({
    rpName: await siteName(env),
    rpID: relyingParty(url).rpID,
    userName: session.user.username,
    userID: new TextEncoder().encode(String(session.user.id)),
    attestationType: "none",
    timeout: PASSKEY_CHALLENGE_TTL_SECONDS * 1000,
    excludeCredentials: existing.map((passkey) => ({ id: String(passkey.credential_id), ...storedTransports(passkey.transports) })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await storeChallenge(env, options.challenge, "register", session.tokenHash, session.user.id);
  return json(options);
}

async function verifyOrNull(verify, options) {
  try {
    return await verify(options);
  } catch {
    return null;
  }
}

// The insert itself re-checks the per-member limit, so two tabs can't sneak past it.
async function storeNewPasskey(env, userId, credential, name) {
  const transports = (credential.transports ?? []).filter((transport) => TRANSPORTS.has(transport)).join(",");
  const inserted = await db(env).prepare(
    "INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, name, created_at) " +
      "SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id = ?1) < ?8 " +
      "ON CONFLICT(credential_id) DO NOTHING",
  ).bind(userId, credential.id, bytesToBase64url(credential.publicKey), Number(credential.counter) || 0, transports, name, nowSeconds(), PASSKEY_MAX_PER_USER).run();
  if (!wroteRow(inserted)) {
    const taken = await db(env).prepare("SELECT 1 FROM passkeys WHERE credential_id = ? LIMIT 1").bind(credential.id).first();
    throw new HttpError(409, taken ? "that passkey is already registered." : AT_LIMIT);
  }
  const row = await db(env).prepare("SELECT id, name, created_at, last_used_at FROM passkeys WHERE credential_id = ? LIMIT 1").bind(credential.id).first();
  if (!row) throw new Error("the new passkey row could not be read back");
  return row;
}

async function registrationVerify(request, env, url) {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "totp", "user:" + session.user.id);
  const body = await readJson(request);
  const response = readCeremonyResponse(body);
  if (!response) throw new HttpError(400, EXPIRED_REGISTRATION);
  const name = (typeof body.name === "string" ? body.name.trim() : "").substring(0, PASSKEY_NAME_MAX_LENGTH) || "Passkey";
  const challenge = signedChallenge(response);
  if (!(await claimChallenge(env, challenge, "register", session.tokenHash, session.user.id))) throw new HttpError(400, EXPIRED_REGISTRATION);
  const { rpID, origin } = relyingParty(url);
  const verification = await verifyOrNull(verifyRegistrationResponse, {
    response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
  });
  if (!verification?.verified || !verification.registrationInfo) throw new HttpError(400, "couldn't verify that passkey, so nothing was changed.");
  return json({ passkey: shapePasskey(await storeNewPasskey(env, session.user.id, verification.registrationInfo.credential, name)) }, 201);
}

async function signInOptions(request, env, url) {
  await assertNetworkNotBanned(request, env);
  const guest = await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const options = await generateAuthenticationOptions({ rpID: relyingParty(url).rpID, userVerification: "required", timeout: PASSKEY_CHALLENGE_TTL_SECONDS * 1000 });
  await storeChallenge(env, options.challenge, "login", guest.tokenHash, null);
  return json(options);
}

async function findPasskey(env, response) {
  const passkey = await db(env).prepare(
    "SELECT p.id, p.user_id, p.credential_id, p.public_key, p.counter, p.transports, u.username_key, u.password_hash " +
      "FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ? LIMIT 1",
  ).bind(response.id).first();
  if (!passkey) throw new HttpError(401, UNRECOGNISED);
  // A user handle, when sent, must name the passkey's owner.
  const handle = response.response.userHandle;
  if (typeof handle === "string" && handle && decodeUserHandle(handle) !== String(passkey.user_id)) throw new HttpError(401, UNRECOGNISED);
  return passkey;
}

async function signInVerify(request, env, url) {
  await assertNetworkNotBanned(request, env);
  const guest = await requireGuestCsrf(request, env);
  await rateLimit(request, env, "login");
  const response = readCeremonyResponse(await readJson(request));
  if (!response) throw new HttpError(401, EXPIRED_SIGN_IN);
  const challenge = signedChallenge(response);
  if (!(await claimChallenge(env, challenge, "login", guest.tokenHash, null))) throw new HttpError(401, EXPIRED_SIGN_IN);
  const passkey = await findPasskey(env, response);
  const userId = Number(passkey.user_id);
  await rateLimit(request, env, "login", "user:" + userId);
  const { rpID, origin } = relyingParty(url);
  const verification = await verifyOrNull(verifyAuthenticationResponse, {
    response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: {
      id: String(passkey.credential_id), publicKey: base64urlToBytes(String(passkey.public_key)), counter: Number(passkey.counter) || 0, ...storedTransports(passkey.transports),
    },
  });
  if (!verification?.verified) throw new HttpError(401, UNRECOGNISED);
  await db(env).prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?")
    .bind(Number(verification.authenticationInfo.newCounter) || 0, nowSeconds(), passkey.id).run();
  const user = await userByUsernameKey(env, String(passkey.username_key));
  if (!user) throw new HttpError(401, UNRECOGNISED);
  await assertMaintenanceLoginAllowed(env, userId);
  const session = await createSession(request, env, userId, guest.tokenHash, true, passkey.password_hash);
  if (!session) throw new HttpError(403, "this account is banned right now.");
  return json({ user: publicUser(user), csrfToken: session.csrfToken }, 200, { "Set-Cookie": session.setCookie });
}

async function listPasskeys(request, env) {
  const session = await requireSignedInRead(request, env);
  const rows = (await db(env).prepare("SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at, id").bind(session.user.id).all()).results ?? [];
  return json({ passkeys: rows.map(shapePasskey) });
}

async function removePasskey(request, env, id) {
  const session = await requireUser(request, env);
  const removed = await db(env).prepare("DELETE FROM passkeys WHERE id = ? AND user_id = ?").bind(id, session.user.id).run();
  if (!wroteRow(removed)) throw new HttpError(404, "couldn't find that.");
  return json({ removed: true });
}

/** Passkey settings (/api/me/passkeys...) and passkey sign-in (/api/auth/passkey...). */
export function handlePasskeyRoutes(request, env, url, path, method) {
  if (path === "/api/me/passkeys/options" && method === "POST") return registrationOptions(request, env, url);
  if (path === "/api/me/passkeys" && method === "POST") return registrationVerify(request, env, url);
  if (path === "/api/me/passkeys" && method === "GET") return listPasskeys(request, env);
  const removeMatch = path.match(/^\/api\/me\/passkeys\/([0-9]{1,12})$/);
  if (removeMatch && method === "DELETE") return removePasskey(request, env, Number(removeMatch[1]));
  if (path === "/api/auth/passkey/options" && method === "POST") return signInOptions(request, env, url);
  if (path === "/api/auth/passkey" && method === "POST") return signInVerify(request, env, url);
  return null;
}
