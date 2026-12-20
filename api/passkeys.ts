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

// Batch F: passkeys (WebAuthn) as an ADDITIONAL sign-in method, verified by
// @simplewebauthn/server (MIT, Web Crypto — runs on workerd). Passwords and
// Wempo Accounts sign-in stay exactly as they were.
//
//   POST   /api/me/passkeys/options  registration options (current password re-proof)
//   POST   /api/me/passkeys          verify + store a new passkey
//   GET    /api/me/passkeys          list (names and dates only)
//   DELETE /api/me/passkeys/:id      remove one of your own
//   POST   /api/auth/passkey/options sign-in options (guest session)
//   POST   /api/auth/passkey         verify + mint the forum session
//
// Every ceremony challenge is stored as its SHA-256, bound to the session
// that asked for it, and claimed by ONE guarded DELETE before verification —
// a replayed, expired, or foreign-session challenge matches nothing. Passkeys
// are discoverable and user-verified (device PIN/biometric), so a passkey
// sign-in is itself multi-factor and does not ask for the TOTP code.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { PASSKEY_CHALLENGE_TTL_SECONDS, PASSKEY_MAX_PER_USER, PASSKEY_NAME_MAX_LENGTH } from "../constants.ts";
import { assertNetworkNotBanned, createSession, requireCsrf, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds, sha256Hex } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { verifyPassword } from "./core/passwords.ts";
import { codeAnswer, verifyCodeAnswer } from "./twofa.ts";
import { revealTotpSecret } from "./core/totp-secret-box.ts";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.ts";
import { publicUser, userByUsernameKey } from "./core/shapers.ts";
import { siteName } from "./branding.ts";

const EXPIRED_REGISTRATION = "This passkey request has expired. Start again.";
const EXPIRED_SIGN_IN = "This passkey sign-in has expired. Try again.";
const UNRECOGNISED = "That passkey was not recognised.";
const TRANSPORTS: ReadonlySet<string> = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);

// The ceremony body as this file reads it: the credential id, and the
// clientDataJSON / userHandle fields of its inner response. Every other field
// is left to @simplewebauthn, which validates the whole response at runtime
// (type, base64url fields, attestation/assertion) and throws on bad input;
// the verify calls below turn that throw into a 400/401.
type CeremonyResponse = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly response: { readonly clientDataJSON?: unknown; readonly userHandle?: unknown };
};

// Stored transports column ("usb,nfc") as the library's list; omitted when empty.
const storedTransports = (value: unknown): { transports?: string[] } =>
  value ? { transports: String(value).split(",") } : {};

function base64urlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function decodeUserHandle(handle: string): string {
  try {
    return new TextDecoder().decode(base64urlToBytes(handle));
  } catch {
    return "";
  }
}

function bytesToBase64url(bytes: Iterable<number>): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// The relying party is the forum's own host; the expected origin is the
// request's own origin (assertSameOrigin already pinned it for mutations).
function relyingParty(url: URL) {
  return { rpID: url.hostname, origin: url.origin };
}

// The challenge the browser signed, read from clientDataJSON — only a lookup
// key for the claim; the library re-checks it against the claimed value.
function signedChallenge(response: CeremonyResponse): string {
  try {
    const clientData = JSON.parse(new TextDecoder().decode(base64urlToBytes(String(response.response.clientDataJSON))));
    return typeof clientData.challenge === "string" && clientData.challenge.length <= 256 ? clientData.challenge : "";
  } catch {
    return "";
  }
}

function readCeremonyResponse(body: Readonly<Record<string, unknown>> | null | undefined): CeremonyResponse | null {
  const response = body && typeof body.response === "object" && body.response ? body.response as Readonly<Record<string, unknown>> : null;
  if (!response || typeof response.id !== "string" || response.id.length > 1024 || !response.response) return null;
  return response as CeremonyResponse;
}

async function storeChallenge(db: ForumDb, challenge: string, purpose: string, sessionHash: unknown, userId: unknown): Promise<void> {
  await db.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= ?").bind(nowSeconds()).run();
  await db.prepare(
    "INSERT INTO webauthn_challenges (challenge_hash, purpose, session_hash, user_id, expires_at) VALUES (?, ?, ?, ?, ?)",
  ).bind(await sha256Hex(challenge), purpose, sessionHash, userId, nowSeconds() + PASSKEY_CHALLENGE_TTL_SECONDS).run();
}

async function claimChallenge(db: ForumDb, challenge: string, purpose: string, sessionHash: unknown, userId: unknown): Promise<boolean> {
  if (!challenge) return false;
  const userClause = userId === null ? "user_id IS NULL" : "user_id = ?";
  const binds = [await sha256Hex(challenge), purpose, sessionHash, ...(userId === null ? [] : [userId]), nowSeconds()];
  const claimed = await db.prepare(
    "DELETE FROM webauthn_challenges WHERE challenge_hash = ? AND purpose = ? AND session_hash = ? AND " +
      userClause + " AND expires_at > ?",
  ).bind(...binds).run();
  return Number(claimed.meta?.changes) === 1;
}

function shapePasskey(row: Readonly<Record<string, unknown>>) {
  return {
    id: Number(row.id),
    name: row.name,
    createdAt: Number(row.created_at),
    lastUsedAt: row.last_used_at === null || row.last_used_at === undefined ? null : Number(row.last_used_at),
  };
}

async function registrationOptions(request: Request, env: Env, url: URL) {
  const db = forumDb(env);
  const session = await requireUser(request, env);
  await rateLimit(request, env, "totp", "user:" + session.user.id);
  const body = await readJson(request);
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  if (currentPassword.length < 1 || currentPassword.length > 128) {
    throw new HttpError(400, "enter your current password to add a passkey.");
  }
  const row = await db.prepare(
    "SELECT u.password_salt, u.password_hash, u.password_version, u.totp_enabled, u.totp_secret, a.algorithm FROM users u " +
      "LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(session.user.id).first();
  if (!row || !(await verifyPassword(currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
    throw new HttpError(401, "your current password isn't right.");
  }
  // A passkey signs in on its own, so adding one must clear the same bar as
  // turning 2FA off: a member with 2FA on also proves the second factor
  // (authenticator code or an unburned backup code), as backup-code
  // generation does.
  if (Number(row.totp_enabled) === 1 && row.totp_secret) {
    const code = codeAnswer(body.code);
    if (!code) {
      throw new HttpError(400, "type the 6-digit code from your authenticator app, or a backup code.");
    }
    const liveSecret = (await revealTotpSecret(env, session.user.id, "totp_secret", row.totp_secret)).secret;
    if (!(await verifyCodeAnswer(db, session.user.id, liveSecret, code, row.algorithm))) {
      throw new HttpError(401, "that code isn't right, so nothing was changed.");
    }
  }
  const existing = (await db.prepare("SELECT credential_id, transports FROM passkeys WHERE user_id = ?")
    .bind(session.user.id).all()).results ?? [];
  if (existing.length >= PASSKEY_MAX_PER_USER) {
    throw new HttpError(409, "you've hit the passkey limit. remove one first.");
  }
  const { rpID } = relyingParty(url);
  const options = await generateRegistrationOptions({
    rpName: await siteName(env),
    rpID,
    userName: session.user.username,
    userID: new TextEncoder().encode(String(session.user.id)),
    attestationType: "none",
    timeout: PASSKEY_CHALLENGE_TTL_SECONDS * 1000,
    excludeCredentials: existing.map((passkey: Readonly<Record<string, unknown>>) => ({
      id: String(passkey.credential_id),
      ...storedTransports(passkey.transports),
    })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await storeChallenge(db, options.challenge, "register", session.tokenHash, session.user.id);
  return json(options);
}

async function registrationVerify(request: Request, env: Env, url: URL) {
  const db = forumDb(env);
  const session = await requireUser(request, env);
  await rateLimit(request, env, "totp", "user:" + session.user.id);
  const body = await readJson(request);
  const response = readCeremonyResponse(body);
  if (!response) throw new HttpError(400, EXPIRED_REGISTRATION);
  const requestedName = typeof body.name === "string" ? body.name.trim() : "";
  const name = requestedName.substring(0, PASSKEY_NAME_MAX_LENGTH) || "Passkey";
  const challenge = signedChallenge(response);
  if (!(await claimChallenge(db, challenge, "register", session.tokenHash, session.user.id))) {
    throw new HttpError(400, EXPIRED_REGISTRATION);
  }
  const { rpID, origin } = relyingParty(url);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: response as unknown as RegistrationResponseJSON, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    });
  } catch {
    verification = null;
  }
  if (!verification?.verified || !verification.registrationInfo) {
    throw new HttpError(400, "couldn't verify that passkey, so nothing was changed.");
  }
  const { credential } = verification.registrationInfo;
  const transports = (credential.transports ?? []).filter((transport) => TRANSPORTS.has(transport)).join(",");
  const at = nowSeconds();
  // The cap is checked again in the same statement as the save, so two
  // registrations racing each other can't both slip past it.
  const inserted = await db.prepare(
    "INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, name, created_at) " +
      "SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id = ?1) < ?8 " +
      "ON CONFLICT(credential_id) DO NOTHING",
  ).bind(session.user.id, credential.id, bytesToBase64url(credential.publicKey), Number(credential.counter) || 0,
    transports, name, at, PASSKEY_MAX_PER_USER).run();
  if (Number(inserted.meta?.changes) !== 1) {
    const taken = await db.prepare("SELECT 1 FROM passkeys WHERE credential_id = ? LIMIT 1").bind(credential.id).first();
    throw new HttpError(409, taken ? "that passkey is already registered." : "you've hit the passkey limit. remove one first.");
  }
  const row = await db.prepare("SELECT id, name, created_at, last_used_at FROM passkeys WHERE credential_id = ? LIMIT 1")
    .bind(credential.id).first();
  if (!row) throw new Error("the new passkey row could not be read back");
  return json({ passkey: shapePasskey(row) }, 201);
}

async function signInOptions(request: Request, env: Env, url: URL) {
  await assertNetworkNotBanned(request, env);
  const guest = await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const { rpID } = relyingParty(url);
  const options = await generateAuthenticationOptions({
    rpID, userVerification: "required", timeout: PASSKEY_CHALLENGE_TTL_SECONDS * 1000,
  });
  await storeChallenge(forumDb(env), options.challenge, "login", guest.tokenHash, null);
  return json(options);
}

async function signInVerify(request: Request, env: Env, url: URL) {
  const db = forumDb(env);
  await assertNetworkNotBanned(request, env);
  const guest = await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const response = readCeremonyResponse(await readJson(request));
  if (!response) throw new HttpError(401, EXPIRED_SIGN_IN);
  const challenge = signedChallenge(response);
  if (!(await claimChallenge(db, challenge, "login", guest.tokenHash, null))) {
    throw new HttpError(401, EXPIRED_SIGN_IN);
  }
  const passkey = await db.prepare(
    "SELECT p.id, p.user_id, p.credential_id, p.public_key, p.counter, p.transports, u.username_key " +
      "FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ? LIMIT 1",
  ).bind(response.id).first();
  if (!passkey) throw new HttpError(401, UNRECOGNISED);
  const userId = Number(passkey.user_id);
  // A discoverable passkey names its account; it must be the row's owner.
  const handle = response.response.userHandle;
  if (typeof handle === "string" && handle) {
    if (decodeUserHandle(handle) !== String(userId)) throw new HttpError(401, UNRECOGNISED);
  }
  await rateLimit(request, env, "login", "user:" + userId);
  const { rpID, origin } = relyingParty(url);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: response as unknown as AuthenticationResponseJSON, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      credential: {
        id: String(passkey.credential_id),
        publicKey: base64urlToBytes(String(passkey.public_key)),
        counter: Number(passkey.counter) || 0,
        ...storedTransports(passkey.transports),
      },
    });
  } catch {
    verification = null;
  }
  if (!verification?.verified) throw new HttpError(401, UNRECOGNISED);
  await db.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?")
    .bind(Number(verification.authenticationInfo.newCounter) || 0, nowSeconds(), passkey.id).run();
  const user = await userByUsernameKey(env, String(passkey.username_key));
  if (!user) throw new HttpError(401, UNRECOGNISED);
  await assertMaintenanceLoginAllowed(env, userId);
  // requireUnbanned: createSession refuses a banned member atomically.
  const session = await createSession(request, env, userId, guest.tokenHash, true);
  if (!session) throw new HttpError(403, "this account is banned right now.");
  return json({ user: publicUser(user), csrfToken: session.csrfToken }, 200, { "Set-Cookie": session.setCookie });
}

export async function handlePasskeyRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/me/passkeys/options" && method === "POST") return registrationOptions(request, env, url);
  if (path === "/api/me/passkeys" && method === "POST") return registrationVerify(request, env, url);
  if (path === "/api/me/passkeys" && method === "GET") {
    const session = await requireSignedInRead(request, env);
    const rows = (await forumDb(env).prepare(
      "SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at, id",
    ).bind(session.user.id).all()).results ?? [];
    return json({ passkeys: rows.map(shapePasskey) });
  }
  const removeMatch = path.match(/^\/api\/me\/passkeys\/([0-9]{1,12})$/);
  if (removeMatch && method === "DELETE") {
    const session = await requireUser(request, env);
    const removed = await forumDb(env).prepare("DELETE FROM passkeys WHERE id = ? AND user_id = ?")
      .bind(Number(removeMatch[1]), session.user.id).run();
    if (Number(removed.meta?.changes) !== 1) throw new HttpError(404, "couldn't find that.");
    return json({ removed: true });
  }
  if (path === "/api/auth/passkey/options" && method === "POST") return signInOptions(request, env, url);
  if (path === "/api/auth/passkey" && method === "POST") return signInVerify(request, env, url);
  return null;
}
