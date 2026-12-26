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

// Session, credentials, and first-owner setup routes. (The avatar GET reader
// moved out with the avatar lifecycle in plan 3 — it registers on the
// profiles group from api/avatars.ts.)
import { forumDb, type ForumResult } from "./core/forum-db.ts";
import { unreadCount } from "./notifications.ts";
import { applyWordFilter, containsFilteredWord, normalizeUsernameForFilter } from "./filter.ts";
import { deskFilterWords, filterWords } from "./filterstore.ts";
import {
  createSession, assertNetworkNotBanned, MEMBER_APPROVAL_MODULE, PENDING_APPROVAL_MESSAGE, readSession, requireCsrf,
  requireUser, type SessionUser,
} from "./core/auth.ts";
import { isModuleOn } from "./core/modules.ts";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.ts";
import { sessionCookie } from "./core/cookies.ts";
import { equalConstantTime, nowSeconds, sha256Hex } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, securityHeaders } from "./core/http.ts";
import {
  hashPassword, isValidPassword, isValidPasswordPepper, isValidSetupSecret, upgradeStalePasswordHash, verifyPassword,
} from "./core/passwords.ts";
import { assertPasswordPolicy } from "./core/password-policy.ts";
import { mailConfigured } from "./core/mailer.ts";
import { assertUsernameRules } from "./core/username-rules.ts";
import { giveSignupSlotBack, takeSignupSlot } from "./core/signup-ip-cap.ts";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.ts";
import { isValidUsername, publicUser, SOCIAL_SELECT_COLUMNS, userByUsernameKey } from "./core/shapers.ts";
import { issueTotpChallenge } from "./twofa.ts";
import { invitedBy } from "./invites.ts";
import { blockFilterSql } from "./core/blocks.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";
import { accountsV2Status, readAccountVersion } from "./core/accounts-v2.ts";
import { cleanValue, forgetSettingStates, getSetting, settingByKey, storedKey } from "./core/site-settings.ts";
import { settingWrite, siteNameField, siteNameWrite } from "./branding.ts";
import { applyDefaultHideProfile } from "./core/hidden-profile.ts";
import { readAutoTranslate } from "./core/auto-translate-pref.ts";
import { giveInviteUseBack, takeInviteUse } from "./invite-codes.ts";
import { sendWelcomeMessage } from "./welcome.ts";
import { consentRegionReply, readSignupConsent, storeSignupConsent } from "./core/signup-consent.ts";
import { assertNationalMinimumAge } from "./core/national-minimum-ages.ts";
import { assertSignupCountryOpen, closedToUkMember } from "./core/uk-block.ts";
import { assertOldEnough, KID_CONSENT_MESSAGE, kidConsentEligible } from "./core/age-check.ts";
import { kidAccountsActive } from "./core/kid-switch.ts";
import { readFactsStatus, readSignupFacts, storeMemberFacts } from "./core/member-facts.ts";
import { wroteRow } from "./core/write-result.ts";

// Onboarding cards (v5.96.0 Part D): for an account's first 9 days (days
// 0..8) the session carries the few facts the home page's cards decide from:
// the member's own post count, whether their profile is still the default
// (no avatar, accent or flair), and the pinned Start-here thread in General
// (a public root by an unbanned author, never across a block pair, whose
// first line says "start here"). Nothing new is stored.
const ONBOARDING_WINDOW_SECONDS = 9 * 24 * 60 * 60;
const ONBOARDING_SQL =
  "SELECT u.avatar_mime, u.profile_accent, u.flair, " +
  "(SELECT COUNT(*) FROM account_emails e WHERE e.user_id = u.id) AS recovery_emails, " +
  "(SELECT COUNT(*) FROM posts mine WHERE mine.author_id = u.id) AS post_count, " +
  "(SELECT p.id FROM posts p WHERE p.parent_id IS NULL AND p.board = 'general' AND p.visibility = 'public' " +
  "AND p.pinned_at IS NOT NULL " +
  "AND lower(substr(p.body, 1, instr(p.body || char(10), char(10)))) LIKE '%start here%' " +
  "AND NOT " + ACTIVE_BAN_SQL("p.author_id") + blockFilterSql("p.author_id") +
  " ORDER BY p.pinned_at DESC, p.id DESC LIMIT 1) AS start_here_id " +
  "FROM users u WHERE u.id = ? LIMIT 1";

async function onboardingFacts(env: Env, user: SessionUser) {
  const joined = Date.parse(user.joinedAt ?? "");
  if (!Number.isFinite(joined) || nowSeconds() - joined / 1000 >= ONBOARDING_WINDOW_SECONDS) return undefined;
  const row = await forumDb(env).prepare(ONBOARDING_SQL).bind(user.id, user.id, user.id).first();
  if (!row) return undefined;
  return {
    postCount: Number(row.post_count) || 0,
    profileDefault: !row.avatar_mime && !row.profile_accent && !row.flair,
    startHereId: row.start_here_id === null || row.start_here_id === undefined ? null : Number(row.start_here_id),
    // The one "add a recovery email?" nudge (newcomer.ts): only sent while
    // the forum can send mail, true until the member adds an address.
    ...(mailConfigured(env) ? { needsRecoveryEmail: !(Number(row.recovery_emails) > 0) } : {}),
  };
}

const DUMMY_SALT = "00000000000000000000000000000000";
const DUMMY_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

async function setupRequired(env: Env) {
  // Stored vocabulary (v3.1): ROLE_OWNER_DB is the pre-rename 'admin'.
  const row = await forumDb(env).prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
  return !row;
}

// Accounts v2: every account created from here on (first owner and new
// sign-ups) is born v2; only rows that predate migration 0102 are legacy.
type NewCredentials = { readonly username: string; readonly usernameKey: string; readonly password: string };

export async function storeUser(
  env: Env, credentials: NewCredentials, role = "member", holdForApproval = false,
): Promise<Readonly<Record<string, unknown>>> {
  // role arrives in the PUBLIC vocabulary; users.role stores the frozen
  // pre-rename values, so translate on the way in (v3.1 rename).
  const storedRole = role === "owner" ? ROLE_OWNER_DB : role === "admin" ? ROLE_ADMIN_DB : role;
  const password = await hashPassword(credentials.password, env.PASSWORD_PEPPER);
  const now = nowSeconds();
  try {
    // First-owner setup is a one-time privilege boundary. Keep the "no owner
    // exists" check inside the INSERT itself so two concurrent setup requests
    // cannot both pass setupRequired() and create separate owners. The SQL
    // literal is the STORED owner value ('admin'), not the public 'owner'.
    const insert = role === "owner"
      ? forumDb(env).prepare(
        "INSERT INTO users (username, username_key, password_salt, password_hash, password_version, role, bio, created_at, " +
          "account_version, accounts_v2_at) " +
          "SELECT ?, ?, ?, ?, ?, ?, '', ?, 2, ? WHERE NOT EXISTS " +
          "(SELECT 1 FROM users WHERE role = 'admin')",
      ).bind(credentials.username, credentials.usernameKey, password.salt, password.hash, password.version, storedRole, now, now)
      : forumDb(env).prepare(
        "INSERT INTO users (username, username_key, password_salt, password_hash, password_version, role, bio, created_at, " +
          "account_version, accounts_v2_at) VALUES (?, ?, ?, ?, ?, ?, '', ?, 2, ?)",
      ).bind(credentials.username, credentials.usernameKey, password.salt, password.hash, password.version, storedRole, now, now);
    // Member approval (E3): the pending row rides the same batch as the
    // account, so there is never an unapproved account without its hold.
    // The owner's first-time setup is never held.
    let result: ForumResult<unknown>;
    if (holdForApproval && role !== "owner") {
      const [made] = await forumDb(env).batch([
        insert,
        forumDb(env).prepare(
          "INSERT INTO user_approvals (user_id, status, created_at) " +
            "SELECT id, 'pending', ? FROM users WHERE username_key = ?",
        ).bind(now, credentials.usernameKey),
      ]);
      if (!made) throw new Error("the new account batch returned no result");
      result = made;
    } else {
      result = await insert.run();
    }
    if (role === "owner" && !wroteRow(result)) {
      throw new HttpError(409, "First-time setup has already been completed.");
    }
    const row = await forumDb(env).prepare(
      "SELECT id, username, username_key, password_salt, password_hash, role, bio, " +
        SOCIAL_SELECT_COLUMNS +
        "avatar_status, avatar_mime, avatar_updated_at, avatar_version " +
        "FROM users WHERE id = ? LIMIT 1",
    ).bind(Number(result.meta.last_row_id)).first();
    if (!row) throw new Error("the new account row could not be read back");
    return row;
  } catch (error) {
    const existing = await userByUsernameKey(env, credentials.usernameKey);
    if (existing) throw new HttpError(409, "that username's already taken. try another one!");
    throw error;
  }
}

// Usernames must survive the word filter untouched: unlike bios (and post
// bodies), a username is never worth masking, so ANY alteration (masking,
// removal, case-insensitive match) rejects registration with a generic
// message that never hints at the private word list. An unset or empty
// FILTERED_WORDS secret is a strict no-op here, exactly like the posts flow.
// The whole-word check plus the collapsed/leet-normalized substring
// check: "p_e_n_i_s" and "pen1s" don't survive either (v2.5 fix). Then the
// username rules (Discourse-parity D10): length window and reserved names.
// Shared with kid account setup (api/kid-accounts.ts).
export async function assertNewUsernameAllowed(env: Env, request: Request, username: string): Promise<void> {
  if (applyWordFilter(username, filterWords(env)) !== username ||
      containsFilteredWord(normalizeUsernameForFilter(username), deskFilterWords(env))) {
    throw new HttpError(400, "that username isn't allowed.");
  }
  await assertUsernameRules(env, request, username);
}

export function validateNewCredentials(body: Readonly<Record<string, unknown>>) {
  const username = typeof body.username === "string" ? body.username.trim() : "";
  if (!isValidUsername(username)) {
    throw new HttpError(400, "username must be 3–24 characters and use only letters, numbers, and underscores.");
  }
  if (!isValidPassword(body.password)) {
    throw new HttpError(400, "password must be 12–128 characters long.");
  }
  return { username, usernameKey: username.toLowerCase(), password: body.password };
}

// __Host- wave: the clear rides the prefixed name; Secure is unconditional
// with it.
function expiredCookie() {
  return sessionCookie("__Host-wempo_session", "", 0);
}

async function sessionFacts(env: Env, userId: number | string) {
  const status = await readFactsStatus(forumDb(env), userId);
  return { missing: status.missing, held: status.held };
}

async function handleSessionRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/session" && method === "GET") {
    const existing = await readSession(request, env);
    if (existing) {
      // Guest-shaped sessions carry no user and must not report a count.
      if (!existing.user) {
        return json({ user: existing.user, csrfToken: existing.csrfToken }, 200);
      }
      // The UK block: enough to sign in, export and delete, and nothing that
      // comes from other members (who invited them, what's unread, a post to
      // start with). api/core/uk-block.ts.
      const closed = await closedToUkMember(env, request);
      // Invite links (v5.34): the welcome card's "Invited by @user" line —
      // null unless the inviter is still unbanned and not block-paired.
      return json({
        user: {
          ...existing.user,
          invitedBy: closed ? null : await invitedBy(env, existing.user.id),
          onboarding: closed ? undefined : await onboardingFacts(env, existing.user),
          // Accounts v2: version + deadline for the countdown banner.
          accountsV2: accountsV2Status(await readAccountVersion(env, existing.user.id)),
          // Auto-translate off switch: the account copy, so a new device follows it.
          autoTranslate: await readAutoTranslate(env, existing.user.id),
          // Member facts quick check (0131): only what's missing + the lock
          // flag, never the answers themselves.
          facts: await sessionFacts(env, existing.user.id),
        },
        csrfToken: existing.csrfToken,
        unreadNotifications: closed ? 0 : await unreadCount(env, existing.user.id, existing.user.role),
      }, 200);
    }
    await rateLimit(request, env, "guest-session");
    const created = await createSession(request, env);
    if (!created) throw new Error("could not start a guest session");
    return json({ user: null, csrfToken: created.csrfToken }, 200, { "Set-Cookie": created.setCookie });
  }
  return null;
}

async function handleSetupStatusRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/setup/status" && method === "GET") {
    return json({
      required: await setupRequired(env),
      secretConfigured: isValidSetupSecret(env.SETUP_SECRET),
      passwordSecurityConfigured: isValidPasswordPepper(env.PASSWORD_PEPPER),
      selfHosted: env.SELF_HOSTED === "true",
    });
  }
  return null;
}

// The forum's name and language from the first-run form, checked before the
// owner is made. Both are optional and can be changed in the admin panel.
function firstRunWrites(env: Env, body: Record<string, unknown>) {
  const name = siteNameField(env, body.siteName);
  const entry = settingByKey("default_locale");
  const locale = entry && body.locale !== undefined ? String(cleanValue(entry, body.locale)) : "";
  return [
    ...(name ? [siteNameWrite(env, name)] : []),
    ...(locale ? [settingWrite(env, storedKey("default_locale"), locale)] : []),
  ];
}

async function handleFirstAdminSetupRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/setup" && method === "POST") {
    const guest = await requireCsrf(request, env);
    await rateLimit(request, env, "setup");
    if (!(await setupRequired(env))) throw new HttpError(409, "First-time setup has already been completed.");
    if (!isValidSetupSecret(env.SETUP_SECRET)) {
      throw new HttpError(503, "first-time setup is locked. set SETUP_SECRET in the server's settings first (Cloudflare: wrangler secret put; your own server: it's made at install).");
    }
    const body = await readJson(request);
    const credentials = validateNewCredentials(body);
    // The filter covers EVERYTHING — the first owner's username runs the same
    // identity check as registration (masked form intact + normalized form
    // clean), so the setup path can't mint a filtered-word owner name.
    if (applyWordFilter(credentials.username, filterWords(env)) !== credentials.username ||
        containsFilteredWord(normalizeUsernameForFilter(credentials.username), deskFilterWords(env))) {
      throw new HttpError(400, "that username isn't allowed.");
    }
    const suppliedKey = typeof body.setupKey === "string" ? body.setupKey : "";
    const expectedKeyHash = await sha256Hex(env.SETUP_SECRET);
    const suppliedKeyHash = await sha256Hex(suppliedKey);
    if (!equalConstantTime(suppliedKeyHash, expectedKeyHash)) {
      throw new HttpError(403, "the setup secret is not correct.");
    }
    // Saved before the owner is made: if this fails, the form can be sent again.
    const writes = firstRunWrites(env, body);
    if (writes.length > 0) {
      await forumDb(env).batch(writes);
      forgetSettingStates(request);
    }
    let user;
    try {
      user = await storeUser(env, credentials, "owner");
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (!(await setupRequired(env))) {
        throw new HttpError(409, "First-time setup has already been completed.");
      }
      throw error;
    }
    const session = await createSession(request, env, Number(user.id), guest.tokenHash);
    if (!session) throw new Error("could not start the owner's session");
    return json({ user: publicUser(user), csrfToken: session.csrfToken }, 201, { "Set-Cookie": session.setCookie });
  }
  return null;
}

async function handleRegistrationRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  // Which consent boxes the sign-up form shows (split by country, 0107).
  if (path === "/api/auth/consent" && method === "GET") {
    return json(consentRegionReply(request), 200, { "Cache-Control": "private, no-store" });
  }
  if (path === "/api/auth/register" && method === "POST") {
    const guest = await requireCsrf(request, env);
    await rateLimit(request, env, "register");
    // IP bans (v3.1): no new accounts from a banned network — before any
    // credential work, so the response carries no oracle.
    await assertNetworkNotBanned(request, env);
    // Nobody joins a brand-new forum before its owner does.
    if (await setupRequired(env)) throw new HttpError(403, "This forum isn't open yet: its owner still has to set it up.");
    const body = await readJson(request);
    const credentials = validateNewCredentials(body);
    // Sign-up consent (0107): checked before anything is counted or made.
    const consent = readSignupConsent(body, request);
    // The UK block: no new accounts with GB picked, wherever they come from.
    await assertSignupCountryOpen(env, request, consent.country);
    // Age screen (COPPA, 2026-12-20): before anything is counted or made.
    // The answer is checked here and never stored or logged.
    try {
      assertOldEnough(body, [consent.country, consent.detectedCountry]);
    } catch (error) {
      // Kids with a parent's consent (0132, owner switch, OFF by default):
      // only when the switch is fully on does a U.S. 9-12 answer get the
      // "ask a grown-up" code instead of the plain refusal. Nothing is made.
      const countries = [consent.country, consent.detectedCountry];
      if (error instanceof HttpError && error.status === 403 && kidConsentEligible(body, countries) &&
          await kidAccountsActive(env, request)) {
        throw new HttpError(403, KID_CONSENT_MESSAGE, {}, { error: KID_CONSENT_MESSAGE, code: "kid_consent_needed" });
      }
      throw error;
    }
    // National laws with a minimum age for social networks (owner switch, OFF
    // by default). New accounts only.
    if (await getSetting(env, "national_minimum_age_enforced", request)) {
      assertNationalMinimumAge(body, [consent.country, consent.detectedCountry]);
    }
    // Member facts (0131): country (required now), U.S. state, age group.
    // Only the group is kept; the birth answer above is never stored.
    const facts = readSignupFacts(body, consent.country, consent.detectedCountry);
    await assertNewUsernameAllowed(env, request, credentials.username);
    // Password policy (Discourse-parity E5): before anything is counted.
    await assertPasswordPolicy(env, request, credentials.password);
    // New accounts per network (E6): one counted slot, given back on failure.
    const signupSlot = await takeSignupSlot(env, request);
    if (signupSlot === false) {
      throw new HttpError(429, "too many new accounts from your network today. try again tomorrow.");
    }
    // invite_only (Discourse-parity E2): one use of a staff-made code, taken
    // atomically; given back if the account can't be made after all.
    let inviteKey = null;
    let user;
    // must_approve_users (E3): an invite code doesn't skip approval
    // (Discourse GHSA-p63q-jp48-h8xh was exactly that).
    const holdForApproval = await isModuleOn(env, MEMBER_APPROVAL_MODULE, request);
    try {
      if (await getSetting(env, "invite_only", request)) {
        inviteKey = await takeInviteUse(env, body.inviteCode);
        if (!inviteKey) throw new HttpError(403, "you need a working invite code to join right now.");
      }
      user = await storeUser(env, credentials, "member", holdForApproval);
      await storeSignupConsent(env, Number(user.id), consent);
      await storeMemberFacts(env, Number(user.id), facts);
    } catch (error) {
      if (inviteKey) await giveInviteUseBack(env, inviteKey);
      await giveSignupSlotBack(env, signupSlot);
      throw error;
    }
    // Welcome message (Discourse-parity D11): one notification, never fatal.
    await sendWelcomeMessage(env, Number(user.id), request);
    // Discourse default_hide_profile (G15): never fatal either.
    await applyDefaultHideProfile(env, Number(user.id), request);
    // Held for approval: the account exists, but no signed-in session yet.
    if (holdForApproval) {
      return json({ user: null, approval: "pending", message: PENDING_APPROVAL_MESSAGE }, 202);
    }
    const session = await createSession(request, env, Number(user.id), guest.tokenHash, true);
    if (!session) throw new HttpError(403, "this account is banned right now.");
    return json({ user: publicUser(user), csrfToken: session.csrfToken }, 201, { "Set-Cookie": session.setCookie });
  }
  return null;
}

async function handleLoginRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  // IP bans (v3.1): sign-in from a banned network is refused up front, before
  // any password work (no oracle, no PBKDF2 burn).
  if (path === "/api/auth/login" && method === "POST") {
    await assertNetworkNotBanned(request, env);
  }
  const db = forumDb(env);
  if (path === "/api/auth/login" && method === "POST") {
    const guest = await requireCsrf(request, env);
    await rateLimit(request, env, "login");
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!isValidUsername(username) || password.length < 1 || password.length > 128) {
      throw new HttpError(400, "enter your username and password.");
    }
    await rateLimit(request, env, "login", "account:" + username.toLowerCase());
    const user = await userByUsernameKey(env, username.toLowerCase());
    const valid = await verifyPassword(
      password,
      user ? user.password_salt : DUMMY_SALT,
      user ? user.password_hash : DUMMY_HASH,
      env.PASSWORD_PEPPER,
      user ? user.password_version : 1,
    );
    if (!user || !valid) throw new HttpError(401, "that username or password isn't right.");
    // Re-hash an older-version password now that it is known to be right
    // (0130). Best effort: a failure is logged and the sign-in carries on.
    await upgradeStalePasswordHash(db, user, password, env.PASSWORD_PEPPER);
    // The ban screen payload is only readable with verified credentials; the
    // generic 401 above already answered invalid ones without touching this row.
    // Bans surface BEFORE the 2FA branch — a banned 2FA member must see the
    // ban screen without any code work (requireUnbanned keeps re-checking on
    // the session step, so a ban landing after this point still blocks it).
    const bannedMessage = "this account is banned right now.";
    const activeBan = await db.prepare(
      "SELECT b.reason, b.expires_at, c.public_id AS case_public_id FROM bans b " +
        "LEFT JOIN mod_cases c ON c.id = b.case_id WHERE b.user_id = ? AND b.revoked_at IS NULL " +
        "AND (b.expires_at IS NULL OR b.expires_at > ?) LIMIT 1",
    ).bind(Number(user.id), nowSeconds()).first();
    if (activeBan) {
      throw new HttpError(403, bannedMessage, {}, {
        error: bannedMessage,
        banned: true,
        reason: activeBan.reason,
        expiresAt: activeBan.expires_at === null || activeBan.expires_at === undefined
          ? null
          : Number(activeBan.expires_at),
        // Moderation v4: the case behind the ban, so the ban screen can name it.
        caseId: activeBan.case_public_id || null,
      });
    }
    await assertMaintenanceLoginAllowed(env, Number(user.id));
    // Two-factor (v4.0.1) sits between the ban check and the session mint:
    // members with 2FA on get a short-lived single-use challenge
    // instead (the plaintext rides this response, only its SHA-256 is
    // stored) and no cookie is set — POST /api/auth/totp finishes sign-in.
    const hasTotp = await db.prepare(
      "SELECT totp_secret FROM users WHERE id = ? AND totp_enabled = 1 AND totp_secret IS NOT NULL LIMIT 1",
    ).bind(Number(user.id)).first();
    if (hasTotp) {
      const challenge = await issueTotpChallenge(db, Number(user.id));
      return json({ totpRequired: true, challenge }, 200);
    }
    const session = await createSession(request, env, Number(user.id), guest.tokenHash, true);
    if (!session) throw new HttpError(403, "this account is banned right now.");
    return json({ user: publicUser(user), csrfToken: session.csrfToken }, 200, { "Set-Cookie": session.setCookie });
  }
  return null;
}

async function handleLogoutRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/auth/logout" && method === "POST") {
    const session = await requireUser(request, env);
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(session.tokenHash).run();
    return new Response(null, {
      status: 204,
      headers: securityHeaders(new Headers({ "Cache-Control": "no-store", "Set-Cookie": expiredCookie() })),
    });
  }
  return null;
}

// The footer version stamp. Both values come from the deployment itself
// (wrangler [vars] and the deploy script's --var), never from user input, so
// they are echoed back verbatim; unset vars fall back to empty strings and
// the frontend renders the corresponding part as nothing.
async function handleVersionRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/version" && method === "GET") {
    return json({
      version: typeof env.VERSION === "string" ? env.VERSION : "",
      commit: typeof env.COMMIT_SHA === "string" ? env.COMMIT_SHA : "",
    });
  }
  // Which migrations the live database has, by name (NAME-PRESENCE), so a
  // release check can see a missing one from outside. The names are public:
  // they are the file names in migrations/.
  if (path === "/api/version/schema" && method === "GET") {
    await rateLimit(request, env, "read");
    const { results } = await forumDb(env).prepare("SELECT name FROM d1_migrations ORDER BY name").all<{ name: unknown }>();
    return json({ migrations: results.map((row) => String(row.name)) });
  }
  return null;
}

async function handleAuthRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const handlers = [handleSessionRoute, handleSetupStatusRoute, handleVersionRoute, handleFirstAdminSetupRoute, handleRegistrationRoute, handleLoginRoute, handleLogoutRoute];
  for (const handler of handlers) {
    const response = await handler(request, env, url, path, method);
    if (response) return response;
  }
  return null;
}

export { handleAuthRoutes };
