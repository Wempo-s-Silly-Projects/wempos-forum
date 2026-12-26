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

// v4.0 core leaf: session and identity machinery — cookie sessions (only
// SHA-256 token hashes are stored), CSRF + same-origin enforcement, the
// role gates, active-ban and banned-network checks, and the keyed IP hash.
// Imports only the crypto/http/roles leaves and constants.ts.
import { assertFactsReady } from "./member-facts.ts";
import { assertKidCanPublish } from "./kid-limits.ts";
import { forumDb, type ForumStatement } from "./forum-db.ts";
import ipaddr from "ipaddr.js";
import { SESSION_INSERT_IF_UNBANNED_SQL } from "../../constants.ts";
import { cookieValue, sessionCookie } from "./cookies.ts";
import { equalConstantTime, hex, nowSeconds, randomToken, sha256Hex } from "./crypto.ts";
import { HttpError } from "./http.ts";
import { isModuleOn } from "./modules.ts";
import { isValidPasswordPepper } from "./passwords.ts";
import { publicRole } from "./roles.ts";
import { wroteRow } from "./write-result.ts";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

// PASSWORD_PEPPER is a secret, so the generated Env doesn't list it.
type IpHashEnv = Readonly<Partial<Env>> & { readonly PASSWORD_PEPPER?: string | undefined };
export type AuthEnv = Pick<Env, "FORUM_DB"> & IpHashEnv;

export interface SessionUser {
  id: number;
  username: string;
  role: string;
  bio: string;
  avatarStatus: string | null;
  avatarUrl: string | null;
  totpEnabled: boolean;
  joinedAt: string | null;
}
export interface Session {
  tokenHash: string;
  csrfToken: string;
  expiresAt: number;
  user: SessionUser | null;
}
export type SignedInSession = Session & { user: SessionUser };

// The readSession SELECT, column for column (users columns are NULL when the
// session is a guest's: LEFT JOIN).
interface SessionRow {
  token_hash: string;
  user_id: number | null;
  csrf_token: string;
  expires_at: number;
  username: string | null;
  role: string | null;
  bio: string | null;
  avatar_status: string | null;
  avatar_mime: string | null;
  avatar_updated_at: number | null;
  avatar_version: number | null;
  totp_enabled: number | null;
  created_at: number | null;
}

function hasUser(session: Session): session is SignedInSession {
  return Boolean(session.user);
}

// IP bans (v3.1): the caller's network identity. CF-Connecting-IP is the
// visitor IP behind Cloudflare; it is NEVER stored raw — the hash is keyed
// with PASSWORD_PEPPER (HMAC-SHA-256) so the rows cannot be reversed against
// a plain IP list, and a missing pepper (tests, unconfigured local dev)
// falls back to a plain digest.
//
// v5.74.1: the hashed key is the NETWORK, not the raw address. IPv6 keys on
// the /64 prefix (one subscriber allocation — a device rotates its interface
// bits freely, which made exact-address bans trivial to walk out of); IPv4
// and IPv4-mapped IPv6 key on the dotted address, byte-identical to v3.1 so
// existing IPv4 rows keep matching. Unparseable input folds to "unknown".
const IPV6_BAN_PREFIX_HEXTETS = 4; // 4 × 16 bits = /64

function rawRequestIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

export function networkKey(rawIp: string): string {
  if (!ipaddr.isValid(rawIp)) return "unknown";
  const address = ipaddr.process(rawIp); // folds ::ffff:a.b.c.d to IPv4
  if (address.kind() === "ipv4") return address.toString();
  const prefix = address.toNormalizedString().split(":").slice(0, IPV6_BAN_PREFIX_HEXTETS).join(":");
  return "v6/64:" + prefix;
}

export async function requestIpHash(request: Request, env: IpHashEnv): Promise<string> {
  return hashIpKey(networkKey(rawRequestIp(request)), env);
}

// Ban-gate lookup set: the network-key hash plus, during the v5.74.1
// transition, the legacy full-address hash so pre-v5.74.1 IPv6 ban rows keep
// refusing. Deduped (IPv4 keys equal their legacy form).
export async function requestIpHashCandidates(request: Request, env: IpHashEnv): Promise<string[]> {
  const raw = rawRequestIp(request);
  const keys = [...new Set([networkKey(raw), raw])];
  return Promise.all(keys.map((key) => hashIpKey(key, env)));
}

async function hashIpKey(key: string, env: IpHashEnv): Promise<string> {
  const data = new TextEncoder().encode("wempo-forum-ip:" + key);
  let digest: ArrayBuffer;
  if (env.PASSWORD_PEPPER) {
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(env.PASSWORD_PEPPER),
      { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    digest = await crypto.subtle.sign("HMAC", key, data);
  } else {
    digest = await crypto.subtle.digest("SHA-256", data);
  }
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Session creation from a banned network is refused — the ban-evasion teeth.
// Checked BEFORE credential verification so the response carries no oracle.
export async function assertNetworkNotBanned(request: Request, env: AuthEnv): Promise<void> {
  const ipHashes = await requestIpHashCandidates(request, env);
  // Join bans for the ACTIVE predicate: an expired or revoked ban clears its
  // own rows on unban/appeal-approval, but the join keeps the gate correct
  // even if rows outlive the ban (review finding — blind membership blocked
  // networks whose ban was long gone).
  const now = nowSeconds();
  const row = await forumDb(env).prepare(
    "SELECT 1 FROM banned_ips bi JOIN bans b ON b.id = bi.ban_id " +
      "WHERE bi.ip_hash IN (?, ?) AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > ?) LIMIT 1",
  ).bind(ipHashes[0], ipHashes[1] ?? ipHashes[0], now).first();
  if (row) throw new HttpError(403, "this network is banned from the forum.");
}

// __Host- wave: the minted name carries the cookie prefix and Secure is
// unconditional (the prefix contract requires Secure; browsers treat
// http://localhost as trustworthy, so the wrangler dev flow survives). The
// request parameter stays for caller-shape stability.
function setCookie(request: Request, token: string, maxAge: number = SESSION_TTL_SECONDS): string {
  return sessionCookie("__Host-wempo_session", token, maxAge);
}

// Guest sessions that write nothing (cost work 2026-12-26). A guest who only
// reads used to cost a sessions row (plus its index entries) on the first
// visit. Now, when PASSWORD_PEPPER is set, a guest token is self-describing:
// "g" + the issue time (7 base-36 digits, seconds) + 40 random characters, 48
// in all. A member token is randomToken() = 43 characters, so the two never
// mix. The guest's CSRF token is an HMAC of the cookie keyed with the pepper
// (the signed double-submit pattern): only the server can make it, and only
// a request carrying that exact __Host- cookie can present a matching pair.
// Nothing is stored until the guest signs in: createSession then writes a
// marker row for the guest token in the same batch, so the token stays a
// one-time capability exactly like a stored guest row was. A pepper too short
// for passwords is too short here (the CSRF token is public): such a site
// keeps stored guest rows.
const SESSION_RAN_OUT = "your session ran out. reload the page and sign in again.";
const GUEST_TOKEN_LENGTH = 48;
const GUEST_ISSUED_DIGITS = 7;
const GUEST_RANDOM_BYTES = 30; // 40 base64url characters
const GUEST_CLOCK_SKEW_SECONDS = 300;
const GUEST_TOKEN_PATTERN = /^g[0-9a-z]{7}[A-Za-z0-9_-]{40}$/;

function guestPepper(env: unknown): string | null {
  const pepper = (env as IpHashEnv | null | undefined)?.PASSWORD_PEPPER;
  return isValidPasswordPepper(pepper) ? pepper : null;
}

export function isStatelessGuestToken(token: string): boolean {
  return token.length === GUEST_TOKEN_LENGTH && GUEST_TOKEN_PATTERN.test(token);
}

function guestIssuedAt(token: string): number {
  return Number.parseInt(token.slice(1, 1 + GUEST_ISSUED_DIGITS), 36);
}

async function guestCsrfToken(pepper: string, token: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("wempo-forum-guest-csrf:" + token));
  return hex(new Uint8Array(mac)).slice(0, 40);
}

function mintGuestToken(now: number): string {
  return "g" + now.toString(36).padStart(GUEST_ISSUED_DIGITS, "0") + randomToken(GUEST_RANDOM_BYTES);
}

async function statelessGuestSession(env: unknown, token: string): Promise<Session | null> {
  const pepper = guestPepper(env);
  if (!pepper) return null;
  const issuedAt = guestIssuedAt(token);
  const now = nowSeconds();
  const expiresAt = issuedAt + SESSION_TTL_SECONDS;
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + GUEST_CLOCK_SKEW_SECONDS || expiresAt <= now) return null;
  return { tokenHash: await sha256Hex(token), csrfToken: await guestCsrfToken(pepper, token), expiresAt, user: null };
}

export async function readSession(
  request: Request, env: Pick<Env, "FORUM_DB"> & { readonly PASSWORD_PEPPER?: string | undefined },
): Promise<Session | null> {
  // Only the __Host- cookie counts. The old bare wempo_session fallback is
  // gone (security audit 2026-12-17): a sibling subdomain can set a bare
  // cookie, so honouring it let one plant a session (login CSRF). __Host-
  // cookies can only come from this exact origin.
  const token = cookieValue(request, "__Host-wempo_session");
  if (!token || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
  if (isStatelessGuestToken(token)) return statelessGuestSession(env, token);
  const tokenHash = await sha256Hex(token);
  const row = await forumDb(env).prepare(
    "SELECT s.token_hash, s.user_id, s.csrf_token, s.expires_at, " +
      "u.username, u.role, u.bio, u.avatar_status, u.avatar_mime, u.avatar_updated_at, u.avatar_version, " +
      "u.totp_enabled, u.created_at " +
      "FROM sessions s LEFT JOIN users u ON u.id = s.user_id " +
      "WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1",
  ).bind(tokenHash, nowSeconds()).first<SessionRow>();
  if (!row) return null;

  let user: SessionUser | null = null;
  if (row.user_id !== null && row.username !== null) {
    user = {
      id: Number(row.user_id),
      username: row.username,
      role: publicRole(row.role ?? ""),
      bio: row.bio || "",
      avatarStatus: row.avatar_status || null,
      avatarUrl: row.avatar_mime ? "/api/avatars/" + row.user_id + "?v=" + row.avatar_version : null,
      // Two-factor sign-in (v4.0.1): the account settings panel reads the
      // real state from the session payload. Additive — nothing else in the
      // session shape moves.
      totpEnabled: Number(row.totp_enabled) === 1,
      // Newcomer cards (wave 2026-11-21-20): the member's own join date, the
      // same value their public profile already shows. Additive.
      joinedAt: row.created_at ? new Date(Number(row.created_at) * 1000).toISOString() : null,
    };
  }
  return { tokenHash: row.token_hash, csrfToken: row.csrf_token, expiresAt: Number(row.expires_at), user };
}

// Member approval (Discourse-parity E3, module must-approve-users; migration
// 0112, api/member-approval.ts). Discourse's two advisories here
// (GHSA-p63q-jp48-h8xh, GHSA-x7jh-mx5q-6f9q) were invite and SSO sign-ins
// that skipped the check, so it lives in createSession: every signed-in
// session (password, 2FA, passkey, Accounts SSO, admin-host handoff, sign-up)
// is minted there. The table is only read while the module is on, so a
// database still without 0112 is untouched with the module off.
export const MEMBER_APPROVAL_MODULE = "must-approve-users";
export const PENDING_APPROVAL_MESSAGE = "your account is waiting for an admin to approve it. check back soon!";
export const NOT_APPROVED_MESSAGE = "an admin didn't approve this account.";
export type ApprovalHold = "pending" | "rejected";

export async function approvalHold(
  env: AuthEnv, userId: number | string, request: Request | null = null,
): Promise<ApprovalHold | null> {
  if (!(await isModuleOn(env, MEMBER_APPROVAL_MODULE, request))) return null;
  const row = await forumDb(env).prepare("SELECT status FROM user_approvals WHERE user_id = ? LIMIT 1")
    .bind(Number(userId)).first<{ status: string }>();
  return row?.status === "pending" || row?.status === "rejected" ? row.status : null;
}

export async function assertApproved(env: AuthEnv, userId: number | string, request: Request | null = null): Promise<void> {
  const hold = await approvalHold(env, userId, request);
  if (!hold) return;
  const message = hold === "pending" ? PENDING_APPROVAL_MESSAGE : NOT_APPROVED_MESSAGE;
  // A payload reply skips codedErrorReply's code, so name it here for t().
  const code = hold === "pending" ? "account_pending_approval" : "account_not_approved";
  throw new HttpError(403, message, {}, { error: message, code, approval: hold });
}

export async function createSession(
  request: Request,
  env: AuthEnv,
  userId: number | string | null = null,
  oldTokenHash: string | null = null,
  requireUnbanned: boolean = false,
): Promise<{ tokenHash: string; csrfToken: string; setCookie: string } | null> {
  if (userId !== null) await assertApproved(env, userId, request);
  // A new guest with the pepper set: a stateless token, no row (see above).
  const pepper = guestPepper(env);
  if (userId === null && pepper) {
    const token = mintGuestToken(nowSeconds());
    return {
      tokenHash: await sha256Hex(token),
      csrfToken: await guestCsrfToken(pepper, token),
      setCookie: setCookie(request, token),
    };
  }
  // IP bans (v3.1): remember which network each member signed in from —
  // keyed hash only, best-effort (a tracking failure never blocks sign-in).
  if (userId !== null) {
    try {
      const ipHash = await requestIpHash(request, env);
      await forumDb(env).prepare(
        "INSERT INTO known_ips (ip_hash, user_id, last_seen) VALUES (?, ?, ?) " +
          "ON CONFLICT(ip_hash, user_id) DO UPDATE SET last_seen = excluded.last_seen",
      ).bind(ipHash, Number(userId), nowSeconds()).run();
    } catch {
      /* best-effort tracking */
    }
  }
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const csrfToken = randomToken(24);
  const now = nowSeconds();
  const expiresAt = now + SESSION_TTL_SECONDS;
  // A pre-auth guest session is a one-time capability. Consume it in the
  // same D1 batch that inserts the authenticated session, and make the INSERT
  // conditional on that guest row still existing. D1 serializes batches, so
  // two tabs racing login/SSO/TOTP cannot both rotate the same guest cookie.
  // The loser gets 409 rather than a second Set-Cookie overwriting the winner.
  let insert: ForumStatement;
  if (oldTokenHash && isStatelessGuestToken(cookieValue(request, "__Host-wempo_session") || "")) {
    const statelessGuest = await statelessGuestBeingConsumed(request, env, oldTokenHash);
    // It ran out since requireCsrf looked: never on to the stored-row path.
    if (!statelessGuest) throw new HttpError(401, SESSION_RAN_OUT);
    const signedIn = await consumeStatelessGuest(env, {
      tokenHash, userId, csrfToken, now, expiresAt, requireUnbanned,
      guestHash: oldTokenHash, guestExpiresAt: statelessGuest.expiresAt,
    });
    if (!signedIn) return null;
  } else if (oldTokenHash) {
    const guestPredicate =
      "EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND user_id IS NULL AND expires_at > ?)";
    const banPredicate = requireUnbanned
      ? " AND NOT EXISTS (SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?))"
      : "";
    insert = forumDb(env).prepare(
      "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) " +
        "SELECT ?, ?, ?, ?, ? WHERE " + guestPredicate + banPredicate,
    ).bind(
      tokenHash, userId, csrfToken, now, expiresAt, oldTokenHash, now,
      ...(requireUnbanned ? [userId, now] : []),
    );
    const results = await forumDb(env).batch([
      insert,
      forumDb(env).prepare(
        "DELETE FROM sessions WHERE token_hash = ? AND EXISTS (" +
          "SELECT 1 FROM sessions WHERE token_hash = ?)",
      ).bind(oldTokenHash, tokenHash),
    ]);
    if (!wroteRow(results[0])) {
      const guestStillExists = await forumDb(env).prepare(
        "SELECT 1 FROM sessions WHERE token_hash = ? AND user_id IS NULL AND expires_at > ? LIMIT 1",
      ).bind(oldTokenHash, now).first();
      if (!guestStillExists) {
        throw new HttpError(409, "this sign-in finished in another tab. reload to keep going.");
      }
      return null;
    }
  } else {
    insert = requireUnbanned
      ? forumDb(env).prepare(SESSION_INSERT_IF_UNBANNED_SQL)
        .bind(tokenHash, userId, csrfToken, now, expiresAt, userId, now)
      : forumDb(env).prepare(
        "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      ).bind(tokenHash, userId, csrfToken, now, expiresAt);
    const result = await insert.run();
    if (requireUnbanned && !wroteRow(result)) return null;
  }

  await forumDb(env).prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now).run();
  return { tokenHash, csrfToken, setCookie: setCookie(request, token) };
}

// The guest session being signed in from, when it is a stateless one: the
// request's own cookie, and only when it hashes to the hash the caller holds.
async function statelessGuestBeingConsumed(
  request: Request, env: AuthEnv, guestHash: string,
): Promise<Session | null> {
  const guestToken = cookieValue(request, "__Host-wempo_session");
  if (!guestToken || !isStatelessGuestToken(guestToken)) return null;
  const guest = await statelessGuestSession(env, guestToken);
  return guest && guest.tokenHash === guestHash ? guest : null;
}

interface StatelessSignIn {
  tokenHash: string; userId: number | string | null; csrfToken: string; now: number; expiresAt: number;
  requireUnbanned: boolean; guestHash: string; guestExpiresAt: number;
}

// Signing in from a stateless guest: the new session goes in only while no
// marker row exists for the guest token, and the marker goes in with it
// (one D1 batch, which D1 serializes). The marker is a user-less row that
// expires with the guest token. Its key is not a bare token hash, so no code
// that looks a session up (this one, or an older build after a rollback) can
// take it for one. requireCsrf refuses a used guest before anything happens;
// a second tab racing past that still gets the same 409 as before.
const usedGuestKey = (guestHash: string): string => "used:" + guestHash;

async function guestAlreadyUsed(env: Pick<Env, "FORUM_DB">, guestHash: string): Promise<boolean> {
  return await forumDb(env).prepare("SELECT 1 FROM sessions WHERE token_hash = ? LIMIT 1")
    .bind(usedGuestKey(guestHash)).first() !== null;
}

// Is this request's guest cookie one that already signed someone in? Then
// GET /api/session hands out a new one: if the sign-in answer got lost on the
// way, the browser still holds the old cookie and could never sign in again.
export async function isSpentGuest(request: Request, env: Pick<Env, "FORUM_DB">, session: Session): Promise<boolean> {
  return !hasUser(session) && isStatelessGuestToken(cookieValue(request, "__Host-wempo_session") || "") &&
    await guestAlreadyUsed(env, session.tokenHash);
}

async function consumeStatelessGuest(env: AuthEnv, signIn: StatelessSignIn): Promise<boolean> {
  const { tokenHash, userId, csrfToken, now, expiresAt, requireUnbanned, guestHash, guestExpiresAt } = signIn;
  const banPredicate = requireUnbanned
    ? " AND NOT EXISTS (SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
      "AND (expires_at IS NULL OR expires_at > ?))"
    : "";
  const results = await forumDb(env).batch([
    forumDb(env).prepare(
      "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) " +
        "SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?)" + banPredicate,
    ).bind(tokenHash, userId, csrfToken, now, expiresAt, usedGuestKey(guestHash), ...(requireUnbanned ? [userId, now] : [])),
    forumDb(env).prepare(
      "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) " +
        "SELECT ?, NULL, ?, ?, ? WHERE EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?) " +
        "ON CONFLICT(token_hash) DO NOTHING",
    ).bind(usedGuestKey(guestHash), randomToken(24), now, guestExpiresAt, tokenHash),
  ]);
  if (wroteRow(results[0])) return true;
  if (await guestAlreadyUsed(env, guestHash)) throw new HttpError(409, "this sign-in finished in another tab. reload to keep going.");
  return false;
}

// Fetch Metadata: a browser that sends Sec-Fetch-Site says where the write
// came from. The origin policy below is exact-origin (no sibling subdomain),
// so only same-origin and a user-initiated "none" pass this gate; cross-site
// and same-site are refused outright. An absent header (older browsers,
// non-browser clients) falls through to the Origin check unchanged. Token
// routes (the Accounts relay, MCP) never call this.
const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);

export function assertSameOrigin(request: Request): void {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite !== null && !ALLOWED_FETCH_SITES.has(fetchSite.trim().toLowerCase())) {
    throw new HttpError(403, "this request got blocked because we couldn't check where it came from. reload the page and try again.");
  }
  const origin = request.headers.get("Origin");
  const expected = new URL(request.url).origin;
  if (!origin || origin !== expected) {
    throw new HttpError(403, "this request got blocked because we couldn't check where it came from. reload the page and try again.");
  }
}

export async function requireCsrf(request: Request, env: Pick<Env, "FORUM_DB">): Promise<Session> {
  assertSameOrigin(request);
  const session = await readSession(request, env);
  if (!session) throw new HttpError(401, SESSION_RAN_OUT);
  const supplied = request.headers.get("X-CSRF-Token") || "";
  if (!equalConstantTime(supplied, session.csrfToken)) {
    throw new HttpError(403, "your security token is out of date. reload the page and try again.");
  }
  // A guest cookie that already signed someone in is spent, like the stored
  // guest row it replaced: refused here, before an account, an invite or a
  // one-time code is touched.
  if (await isSpentGuest(request, env, session)) throw new HttpError(401, SESSION_RAN_OUT);
  return session;
}

export async function requireUser(request: Request, env: Pick<Env, "FORUM_DB">): Promise<SignedInSession> {
  const session = await requireCsrf(request, env);
  if (!hasUser(session)) throw new HttpError(401, "sign in to do that!");
  return session;
}

export async function requireSignedInRead(request: Request, env: Pick<Env, "FORUM_DB">): Promise<SignedInSession> {
  const session = await readSession(request, env);
  if (!session || !hasUser(session)) throw new HttpError(401, "sign in to do that!");
  return session;
}

// Moderation gate: staff — the admin tier plus the owner (v3.1 public
// vocabulary; 'moderator' survives only as the STORED role value for the
// admin tier; the pre-rename requiremod spelling was renamed requireStaff
// in the final sweep). Mutating (default) requests go
// through requireUser (same-origin + CSRF); read-only requests skip that.
// Roles are read at request time, so demotions take effect on the next
// readSession without any session invalidation.
export async function requireStaff(
  request: Request, env: Pick<Env, "FORUM_DB">, mutating: boolean = true,
): Promise<SignedInSession> {
  const session = mutating
    ? await requireUser(request, env)
    : await requireSignedInRead(request, env);
  if (session.user.role !== "owner" && session.user.role !== "admin") {
    throw new HttpError(403, "only admins can do that.");
  }
  return session;
}

// Strictly owner-only gate (promote/demote, first-owner-style operations).
export async function requireAdmin(
  request: Request, env: Pick<Env, "FORUM_DB">, mutating: boolean = true,
): Promise<SignedInSession> {
  const session = mutating
    ? await requireUser(request, env)
    : await requireSignedInRead(request, env);
  if (session.user.role !== "owner") throw new HttpError(403, "only the owner can do that.");
  return session;
}

export async function assertNotBanned(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  const activeBan = await forumDb(env).prepare(
    "SELECT id FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
      "AND (expires_at IS NULL OR expires_at > ?) LIMIT 1",
  ).bind(userId, nowSeconds()).first();
  if (activeBan) throw new HttpError(403, "this account is banned right now.");
}

// Moderation v4: an active, unacknowledged warning blocks publishing and
// contacting others (posts, replies, polls, lobby, DMs, group DMs, wall,
// profile text and media, invites, MCP writes). Ordinary interaction
// (reactions, poll votes, follows), safety tools and reading stay allowed.
// Lifted by "I understand" or an approved appeal (which overturns the case).
export const WARNING_UNACKNOWLEDGED_MESSAGE =
  "you've got a warning to read first. open it and tap \"i understand\" to keep posting.";

export async function assertNoUnackedWarning(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  const warning = await forumDb(env).prepare(
    "SELECT public_id FROM mod_cases WHERE user_id = ? AND outcome = 'warning' AND status = 'active' " +
      "AND acknowledged_at IS NULL LIMIT 1",
  ).bind(userId).first();
  if (warning) throw new HttpError(403, WARNING_UNACKNOWLEDGED_MESSAGE);
}

const SILENCE_MODULE_ID = "user-silence";

/** The publishing gate's silence check. Throws 403 while a silence is active. */
export async function assertNotSilenced(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  const row = await forumDb(env).prepare(
    "SELECT expires_at FROM user_silences WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? LIMIT 1",
  ).bind(userId, nowSeconds()).first<{ expires_at: number }>();
  if (!row) return;
  // A lingering row means nothing while the module is off ("off, it doesn't exist").
  if (!(await isModuleOn(env, SILENCE_MODULE_ID))) return;
  const until = new Date(Number(row.expires_at) * 1000).toISOString().slice(0, 16).replace("T", " ") + " utc";
  throw new HttpError(403, `you're silenced until ${until}. you can still read and react, but you can't post right now.`);
}

// The publishing gate: not banned, no unread warning, not silenced (F2),
// the member facts quick check done / no age hold (0131), and not a kid
// account its parent paused (0132).
export async function assertCanPublish(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  await assertNotBanned(env, userId);
  await assertNoUnackedWarning(env, userId);
  await assertNotSilenced(env, userId);
  await assertFactsReady(env, userId);
  // Kid accounts (0132): a parent paused the account, so it reads only.
  await assertKidCanPublish(env, userId);
}
