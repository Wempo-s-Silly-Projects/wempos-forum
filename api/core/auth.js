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

// Sessions and identity: cookie sessions (only SHA-256 token hashes are
// stored), CSRF and same-origin checks, the role gates, ban and banned-network
// checks, the keyed IP hash and the publishing gate.
import ipaddr from "ipaddr.js";
import { db, nowSeconds, wroteRow } from "./db.js";
import { HttpError, fail } from "./errors.js";
import { cookieValue, sessionCookie } from "./cookies.js";
import { equalConstantTime, hex, randomToken, sha256Hex } from "./crypto.js";
import { isGuestToken, newGuestToken, readGuestToken } from "./guest-token.js";
import { APP_COUNT_SQL, APP_SIGN_IN_MODULE, MOST_APPS, appSessionSeconds, assertNotWebsiteOnly, describeApp, isAppToken, newAppToken, noteAppUse } from "./app-sessions.js";
import { isModuleOn } from "./modules.js";
import { isAdminOrOwner, publicRole, ROLE_MEMBER_DB } from "./roles.js";
import { noteStaffAction } from "./staff-log.js";
import { assertFactsReady } from "./member-facts.js";
import { assertKidCanPublish } from "./kid-limits.js";
import { carriesKey, keySession } from "./key-access.js";

export const SESSION_COOKIE = "__Host-wempo_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,50}$/;
export const PASSWORD_JUST_CHANGED = "your password just changed. sign in again with the new one.";
const encoder = new TextEncoder();

const ACTIVE_BAN_WHERE = "user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)";

// What has to be true at the moment a session is inserted: no active ban, and
// for a sign-in, still the password that was there when it was checked.
function sessionConditions(userId, now, requireUnbanned, passwordHash) {
  const conditions = [
    ...(requireUnbanned ? [{ sql: `NOT EXISTS (SELECT 1 FROM bans WHERE ${ACTIVE_BAN_WHERE})`, binds: [userId, now] }] : []),
    ...(passwordHash ? [{ sql: "EXISTS (SELECT 1 FROM users WHERE id = ? AND password_hash = ?)", binds: [userId, passwordHash] }] : []),
  ];
  return { sql: conditions.map(({ sql }) => ` AND ${sql}`).join(""), binds: conditions.flatMap(({ binds }) => binds) };
}

// IP bans: the caller's network, never stored raw. The hash is keyed with
// PASSWORD_PEPPER (HMAC-SHA-256) so rows can't be reversed against a list of
// addresses; a missing pepper (tests, local dev) falls back to a plain digest.
// The key is the NETWORK: IPv6 keys on its /64 (one subscriber allocation, so
// rotating the interface bits doesn't walk out of a ban); IPv4 and
// IPv4-mapped IPv6 key on the dotted address. Junk folds to "unknown".
const IPV6_BAN_PREFIX_HEXTETS = 4;

const rawRequestIp = (request) => request.headers.get("CF-Connecting-IP") || "unknown";

export function networkKey(rawIp) {
  if (!ipaddr.isValid(rawIp)) return "unknown";
  const address = ipaddr.process(rawIp);
  if (address.kind() === "ipv4") return address.toString();
  return "v6/64:" + address.toNormalizedString().split(":").slice(0, IPV6_BAN_PREFIX_HEXTETS).join(":");
}

async function hashIpKey(key, env) {
  const data = encoder.encode("wempo-forum-ip:" + key);
  if (!env?.PASSWORD_PEPPER) return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
  const hmac = await crypto.subtle.importKey("raw", encoder.encode(env.PASSWORD_PEPPER), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", hmac, data)));
}

export const requestIpHash = (request, env) => hashIpKey(networkKey(rawRequestIp(request)), env);

// The network hash plus the legacy full-address hash, so IPv6 ban rows from
// before the /64 change keep refusing. Deduped (IPv4 keys equal their legacy form).
export function requestIpHashCandidates(request, env) {
  const raw = rawRequestIp(request);
  return Promise.all([...new Set([networkKey(raw), raw])].map((key) => hashIpKey(key, env)));
}

// Refuses session creation from a banned network. Checked BEFORE the password
// so the answer gives nothing away. The join keeps it to ACTIVE bans even if
// rows outlive the ban.
export async function assertNetworkNotBanned(request, env) {
  const hashes = await requestIpHashCandidates(request, env);
  const row = await db(env).prepare(
    "SELECT 1 FROM banned_ips bi JOIN bans b ON b.id = bi.ban_id WHERE bi.ip_hash IN (?, ?) AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > ?) LIMIT 1",
  ).bind(hashes[0], hashes[1] ?? hashes[0], nowSeconds()).first();
  if (row) throw new HttpError(403, "this network is banned from the forum.");
}

function sessionUser(row) {
  if (row.user_id === null || row.username === null) return null;
  return {
    id: Number(row.user_id),
    username: row.username,
    role: publicRole(row.role ?? ""),
    bio: row.bio || "",
    avatarStatus: row.avatar_status || null,
    avatarUrl: row.avatar_mime ? `/api/avatars/${row.user_id}?v=${row.avatar_version}` : null,
    totpEnabled: Number(row.totp_enabled) === 1,
    joinedAt: row.created_at ? new Date(Number(row.created_at) * 1000).toISOString() : null,
  };
}

// Requests that share one look at the session: { found: Promise }.
const lookups = new WeakMap();

/** `read` is a request a page made for itself, with its own visitor's cookies: they look the session up once. */
export function shareSessionLookup(page, read) {
  const lookup = lookups.get(page) ?? {};
  lookups.set(page, lookup).set(read, lookup);
}

/**
 * The caller's session, or null. Only the __Host- cookie counts: a sibling
 * subdomain can set a bare cookie, so honouring one would let it plant a
 * session (login CSRF). A request that brings an API key is that key's member
 * and nobody else, whatever cookie comes along.
 */
export function readSession(request, env) {
  if (carriesKey(request)) return keySession(request, env);
  const lookup = lookups.get(request);
  if (!lookup) return findSession(request, env);
  lookup.found ??= findSession(request, env);
  return lookup.found;
}

async function findSession(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token || !SESSION_TOKEN_PATTERN.test(token)) return null;
  if (isGuestToken(token)) return readGuestToken(env, token, SESSION_TTL_SECONDS);
  const isApp = isAppToken(token);
  // Switching the module off ends every app at once.
  if (isApp && !(await isModuleOn(env, APP_SIGN_IN_MODULE, request))) return null;
  const row = await db(env).prepare(
    "SELECT s.token_hash, s.user_id, s.csrf_token, s.expires_at, " +
      "u.username, u.role, u.bio, u.avatar_status, u.avatar_mime, u.avatar_updated_at, u.avatar_version, " +
      `u.totp_enabled, u.created_at${isApp ? ", a.id, a.app, a.device, a.desk, a.last_used_at" : ""} FROM sessions s ` +
      `LEFT JOIN users u ON u.id = s.user_id ${isApp ? "JOIN app_sessions a ON a.token_hash = s.token_hash " : ""}` +
      "WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1",
  ).bind(await sha256Hex(token), nowSeconds()).first();
  if (!row) return null;
  const session = { tokenHash: row.token_hash, csrfToken: row.csrf_token, expiresAt: Number(row.expires_at), user: sessionUser(row) };
  if (!isApp) return session;
  await noteAppUse(env, row);
  const app = describeApp(row);
  return { ...session, app, user: session.user && { ...session.user, role: appRole(session.user.role, app.desk) } };
}

/** Without the admin tools, staff are plain members in their app. */
export const appRole = (role, hasDesk) => (hasDesk ? role : publicRole(ROLE_MEMBER_DB));

// Member approval (Discourse's must-approve-users, migration 0112). Discourse's
// advisories GHSA-p63q-jp48-h8xh and GHSA-x7jh-mx5q-6f9q were sign-ins that
// skipped the check, so it lives in createSession: every signed-in session is
// minted there. The table is only read while the module is on.
export const MEMBER_APPROVAL_MODULE = "must-approve-users";
export const PENDING_APPROVAL_MESSAGE = "your account is waiting for an admin to approve it. check back soon!";
export const NOT_APPROVED_MESSAGE = "an admin didn't approve this account.";

/** "pending", "rejected" or null. */
export async function approvalHold(env, userId, request = null) {
  if (!(await isModuleOn(env, MEMBER_APPROVAL_MODULE, request))) return null;
  const row = await db(env).prepare("SELECT status FROM user_approvals WHERE user_id = ? LIMIT 1").bind(Number(userId)).first();
  return row?.status === "pending" || row?.status === "rejected" ? row.status : null;
}

export async function assertApproved(env, userId, request = null) {
  const hold = await approvalHold(env, userId, request);
  if (!hold) return;
  const message = hold === "pending" ? PENDING_APPROVAL_MESSAGE : NOT_APPROVED_MESSAGE;
  const code = hold === "pending" ? "account_pending_approval" : "account_not_approved";
  throw new HttpError(403, message, { payload: { error: message, code, approval: hold } });
}

// Remember which network a member signed in from (keyed hash only). A
// tracking failure never blocks sign-in.
async function rememberNetwork(request, env, userId) {
  try {
    await db(env).prepare(
      "INSERT INTO known_ips (ip_hash, user_id, last_seen) VALUES (?, ?, ?) " +
        "ON CONFLICT(ip_hash, user_id) DO UPDATE SET last_seen = excluded.last_seen",
    ).bind(await requestIpHash(request, env), Number(userId), nowSeconds()).run();
  } catch {
    // best effort
  }
}

const SESSION_RAN_OUT = "your session ran out. reload the page and sign in again.";

// A used unstored guest token leaves a marker row, so it can't sign anybody in
// again. "used:" keeps the marker from ever being read as a session.
const usedGuestKey = (tokenHash) => "used:" + tokenHash;

async function wasGuestTokenUsed(env, tokenHash) {
  return Boolean(await db(env).prepare("SELECT 1 FROM sessions WHERE token_hash = ? LIMIT 1").bind(usedGuestKey(tokenHash)).first());
}

/**
 * Did this request's guest cookie already sign somebody in? If that answer got
 * lost on the way, the browser still holds the used cookie.
 */
export const isUsedGuest = async (request, env, session) =>
  !session.user && isGuestToken(cookieValue(request, SESSION_COOKIE)) && wasGuestTokenUsed(env, session.tokenHash);

/** The two ways a guest session is still unused, and how each is used up. */
async function guestBeingUsed(request, env, tokenHash, now) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!isGuestToken(token)) {
    const isThere = "EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND user_id IS NULL AND expires_at > ?)";
    return {
      unusedSql: isThere,
      binds: [tokenHash, now],
      useUp: (newHash) => db(env).prepare("DELETE FROM sessions WHERE token_hash = ? AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)")
        .bind(tokenHash, newHash),
      isUsed: async () => !(await db(env).prepare(`SELECT 1 WHERE ${isThere}`).bind(tokenHash, now).first()),
    };
  }
  const guest = await readGuestToken(env, token, SESSION_TTL_SECONDS, now);
  if (guest?.tokenHash !== tokenHash) throw new HttpError(401, SESSION_RAN_OUT);
  return {
    unusedSql: "NOT EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)",
    binds: [usedGuestKey(tokenHash)],
    useUp: (newHash) => db(env).prepare(
      "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) SELECT ?, NULL, ?, ?, ? " +
        "WHERE EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?) ON CONFLICT DO NOTHING",
    ).bind(usedGuestKey(tokenHash), randomToken(24), now, guest.expiresAt, newHash),
    isUsed: () => wasGuestTokenUsed(env, tokenHash),
  };
}

const SIGNED_IN_ELSEWHERE = "this sign-in finished in another tab. reload to keep going.";

// A guest session is a one-time capability: it's used up in the same batch
// that inserts the signed-in session, and the insert only happens while it's
// still unused. Two tabs racing can't both rotate the same guest cookie; the
// loser gets a 409 instead of overwriting the winner's cookie.
async function rotateGuestSession(request, env, fields, oldTokenHash, conditions) {
  const { tokenHash, userId, csrfToken, now, expiresAt } = fields;
  const guest = await guestBeingUsed(request, env, oldTokenHash, now);
  const insert = db(env).prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) SELECT ?, ?, ?, ?, ? WHERE ${guest.unusedSql}${conditions.sql}`,
  ).bind(tokenHash, userId, csrfToken, now, expiresAt, ...guest.binds, ...conditions.binds);
  const [inserted] = await db(env).batch([insert, guest.useUp(tokenHash)]);
  if (wroteRow(inserted)) return true;
  if (await guest.isUsed()) throw new HttpError(409, SIGNED_IN_ELSEWHERE);
  return false;
}

async function assertSamePassword(env, userId, passwordHash) {
  const same = await db(env).prepare("SELECT 1 FROM users WHERE id = ? AND password_hash = ?").bind(userId, passwordHash).first();
  if (!same) throw new HttpError(401, PASSWORD_JUST_CHANGED);
}

/**
 * Mints a session (a guest one when userId is null) and returns
 * { tokenHash, csrfToken, setCookie }, or null when requireUnbanned refused it.
 * A sign-in also passes the stored password hash from when it was checked, and
 * gets a 401 when the password changed since then.
 */
export async function createSession(request, env, userId = null, oldTokenHash = null, requireUnbanned = false, passwordHash = null) {
  if (userId !== null) {
    await assertApproved(env, userId, request);
    await rememberNetwork(request, env, userId);
  }
  const now = nowSeconds();
  const guestToken = userId === null && !oldTokenHash ? newGuestToken(env, now) : null;
  if (guestToken) {
    const { tokenHash, csrfToken } = await readGuestToken(env, guestToken, SESSION_TTL_SECONDS, now);
    return { tokenHash, csrfToken, setCookie: sessionCookie(SESSION_COOKIE, guestToken, SESSION_TTL_SECONDS) };
  }
  const token = randomToken();
  const fields = { tokenHash: await sha256Hex(token), userId, csrfToken: randomToken(24), now, expiresAt: now + SESSION_TTL_SECONDS };
  const conditions = sessionConditions(userId, now, requireUnbanned, passwordHash);
  const isIn = oldTokenHash
    ? await rotateGuestSession(request, env, fields, oldTokenHash, conditions)
    : wroteRow(await db(env).prepare(
      `INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) SELECT ?, ?, ?, ?, ? WHERE 1${conditions.sql}`,
    ).bind(fields.tokenHash, userId, fields.csrfToken, now, fields.expiresAt, ...conditions.binds).run());
  if (!isIn) {
    if (passwordHash) await assertSamePassword(env, userId, passwordHash);
    return null;
  }
  await db(env).prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now).run();
  return { tokenHash: fields.tokenHash, csrfToken: fields.csrfToken, setCookie: sessionCookie(SESSION_COOKIE, token, SESSION_TTL_SECONDS) };
}

/**
 * The session an app gets for a yes on the website (its row in
 * app_signin_codes), or null when that yes is gone: used, taken back, or its
 * website session ended. Also null for a banned member or one app too many.
 * All in one go, so a yes makes one session at most and none after it's taken back.
 */
export async function createAppSession(request, env, { user_id: userId, app, device, desk, challenge, code_hash: codeHash, session_hash: sessionHash }) {
  await assertApproved(env, userId, request);
  const now = nowSeconds();
  const token = newAppToken();
  const lifetime = appSessionSeconds(desk);
  const [tokenHash, csrfToken, expiresAt] = [await sha256Hex(token), randomToken(24), now + lifetime];
  const conditions = sessionConditions(userId, now, true, null);
  const [inserted, made] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) SELECT ?, ?, ?, ?, ? " +
        "WHERE EXISTS (SELECT 1 FROM app_signin_codes WHERE challenge = ? AND code_hash = ?) " +
        "AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND user_id = ? AND expires_at > ?) " +
        `AND ${APP_COUNT_SQL} < ?${conditions.sql}`,
    ).bind(tokenHash, userId, csrfToken, now, expiresAt, challenge, codeHash, sessionHash, userId, now, userId, now, MOST_APPS, ...conditions.binds),
    db(env).prepare(
      "INSERT INTO app_sessions (token_hash, user_id, app, device, desk, created_at, last_used_at) SELECT ?, ?, ?, ?, ?, ?, ? " +
        "WHERE EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?) RETURNING id",
    ).bind(tokenHash, userId, app, device, desk, now, now, tokenHash),
    db(env).prepare("DELETE FROM app_signin_codes WHERE challenge = ? AND code_hash = ?").bind(challenge, codeHash),
  ]);
  if (!wroteRow(inserted)) return null;
  await rememberNetwork(request, env, userId);
  return {
    csrfToken, setCookie: sessionCookie(SESSION_COOKIE, token, lifetime),
    app: describeApp({ id: made.results[0].id, app, device, desk, expires_at: expiresAt }),
  };
}

// Fetch Metadata: only same-origin and a user-started "none" pass; cross-site
// and same-site (a sibling subdomain) are refused. Without the header (older
// browsers, scripts) the Origin check still has to match exactly. Token
// routes (the Accounts relay, MCP) never call this.
const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);
const ORIGIN_UNVERIFIED = "this request got blocked because we couldn't check where it came from. reload the page and try again.";

export function assertSameOrigin(request) {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null && !ALLOWED_FETCH_SITES.has(fetchSite.trim().toLowerCase())) throw new HttpError(403, ORIGIN_UNVERIFIED);
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) throw new HttpError(403, ORIGIN_UNVERIFIED);
}

// Another site can make a browser send its cookies, never somebody's key, so a
// request with a key has nothing to prove here.
async function requireKeySession(request, env) {
  const session = await keySession(request, env);
  if (!session) throw new HttpError(401, "sign in to do that!");
  return session;
}

export async function requireCsrf(request, env) {
  if (carriesKey(request)) return requireKeySession(request, env);
  assertSameOrigin(request);
  const session = await readSession(request, env);
  if (!session) throw new HttpError(401, SESSION_RAN_OUT);
  if (!equalConstantTime(request.headers.get("X-CSRF-Token") || "", session.csrfToken)) {
    throw new HttpError(403, "your security token is out of date. reload the page and try again.");
  }
  // Refused here, before a used cookie can make an account or spend an invite.
  if (await isUsedGuest(request, env, session)) throw new HttpError(401, SESSION_RAN_OUT);
  assertNotWebsiteOnly(request, session);
  return session;
}

/**
 * For making an account or finishing a sign-in, before anything is stored:
 * someone who is already signed in can't get a second session out of it.
 */
export function assertStillGuest(session) {
  if (session.user) throw new HttpError(409, SIGNED_IN_ELSEWHERE);
}

export async function requireGuestCsrf(request, env) {
  const session = await requireCsrf(request, env);
  assertStillGuest(session);
  return session;
}

/** A signed-in write: same origin, CSRF token, a member. */
export async function requireUser(request, env) {
  const session = await requireCsrf(request, env);
  if (!session.user) throw new HttpError(401, "sign in to do that!");
  return session;
}

/** A signed-in read: no CSRF check. */
export async function requireSignedInRead(request, env) {
  const session = await readSession(request, env);
  if (!session?.user) throw new HttpError(401, "sign in to do that!");
  return session;
}

// Roles are read at request time, so a demotion takes effect on the next
// request with no session reset.
/**
 * Required staff 2FA (Stage 8): a staff account (admin or owner) without an
 * authenticator app turned on can't use admin tools or change its password.
 * The 2FA setup routes are member routes, so nobody is locked out: they turn
 * 2FA on and everything unlocks. A passkey doesn't count here; only TOTP does.
 */
export function assertStaffTwoFactor(user) {
  if (isAdminOrOwner(user?.role) && !user.totpEnabled) fail(403, "staff_2fa_required");
}

/** Before staff change something that isn't theirs through a member route: the 2FA rule, and a line in the staff log. */
export function actAsStaff(request, user) {
  assertStaffTwoFactor(user);
  noteStaffAction(request, user.id);
}

async function requireRole(request, env, mutating, allowed, message) {
  const session = mutating ? await requireUser(request, env) : await requireSignedInRead(request, env);
  if (!allowed.includes(session.user.role)) throw new HttpError(403, message);
  if (mutating) actAsStaff(request, session.user);
  else assertStaffTwoFactor(session.user);
  return session;
}

/** Admins and the owner. Writes (the default) also pass the CSRF check. */
export const requireStaff = (request, env, mutating = true, refusal = "only admins can do that.") =>
  requireRole(request, env, mutating, ["owner", "admin"], refusal);

/** The owner only. */
export const requireAdmin = (request, env, mutating = true) =>
  requireRole(request, env, mutating, ["owner"], "only the owner can do that.");

export async function assertNotBanned(env, userId) {
  const ban = await db(env).prepare(`SELECT id FROM bans WHERE ${ACTIVE_BAN_WHERE} LIMIT 1`).bind(userId, nowSeconds()).first();
  if (ban) throw new HttpError(403, "this account is banned right now.");
}

// An active, unread warning blocks publishing and contacting others. Ordinary
// interaction (reactions, votes, follows), safety tools and reading stay
// allowed. Lifted by "i understand" or an approved appeal.
export const WARNING_UNACKNOWLEDGED_MESSAGE =
  "you've got a warning to read first. open it and tap \"i understand\" to keep posting.";

export async function assertNoUnackedWarning(env, userId) {
  const warning = await db(env).prepare(
    "SELECT public_id FROM mod_cases WHERE user_id = ? AND outcome = 'warning' AND status = 'active' AND acknowledged_at IS NULL LIMIT 1",
  ).bind(userId).first();
  if (warning) throw new HttpError(403, WARNING_UNACKNOWLEDGED_MESSAGE);
}

const SILENCE_MODULE_ID = "user-silence";

/** Throws 403 while a silence is active (and its module is on). */
export async function assertNotSilenced(env, userId) {
  const row = await db(env).prepare(
    "SELECT expires_at FROM user_silences WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? LIMIT 1",
  ).bind(userId, nowSeconds()).first();
  // A leftover row means nothing while the module is off.
  if (!row || !(await isModuleOn(env, SILENCE_MODULE_ID))) return;
  const until = new Date(Number(row.expires_at) * 1000).toISOString().slice(0, 16).replace("T", " ") + " utc";
  throw new HttpError(403, `you're silenced until ${until}. you can still read and react, but you can't post right now.`);
}

/**
 * The publishing gate: not banned, no unread warning, not silenced, the
 * member facts check done (no age hold), and not a paused kid account.
 */
export async function assertCanPublish(env, userId) {
  await assertNotBanned(env, userId);
  await assertNoUnackedWarning(env, userId);
  await assertNotSilenced(env, userId);
  await assertFactsReady(env, userId);
  await assertKidCanPublish(env, userId);
}
