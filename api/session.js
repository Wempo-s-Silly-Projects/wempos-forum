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

// Sessions and accounts' front door: the session read (with a guest session
// for visitors), first-time owner setup, sign-up, sign-in and sign-out.
import { db, nowSeconds, saveSettingRow, wroteRow } from "./core/db.js";
import { assertAltchaSolution } from "./core/altcha.js";
import { unreadCount } from "./notifications.js";
import { applyWordFilter, containsFilteredWord, normalizeUsernameForFilter } from "./filter.js";
import { deskFilterWords, filterWords } from "./filterstore.js";
import {
  assertNetworkNotBanned, createSession, isUsedGuest, MEMBER_APPROVAL_MODULE, PASSWORD_JUST_CHANGED, PENDING_APPROVAL_MESSAGE, readSession, requireCsrf, requireGuestCsrf, requireUser, SESSION_COOKIE,
} from "./core/auth.js";
import { isModuleOn, OFF_AT_FIRST } from "./core/modules.js";
import { assertMaintenanceLoginAllowed } from "./core/maintenance-state.js";
import { sessionCookie } from "./core/cookies.js";
import { equalConstantTime, sha256Hex } from "./core/crypto.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson, securityHeaders } from "./core/http.js";
import { hashPassword, isValidPassword, isValidPasswordPepper, isValidSetupSecret, upgradeStalePasswordHash, verifyPassword } from "./core/passwords.js";
import { assertPasswordPolicy } from "./core/password-policy.js";
import { mailConfigured } from "./core/mailer.js";
import { assertUsernameRules } from "./core/username-rules.js";
import { giveSignupSlotBack, takeSignupSlot } from "./core/signup-ip-cap.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { isValidUsername, publicUser, SOCIAL_SELECT_COLUMNS, userByUsernameKey } from "./core/shapers.js";
import { issueTotpChallenge } from "./twofa.js";
import { invitedBy } from "./invites.js";
import { countingRefusals } from "./newcomers.js";
import { blockFilterSql } from "./core/blocks.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { accountsV2Status, readAccountVersion } from "./core/accounts-v2.js";
import { cleanValue, forgetSettingStates, getSetting, settingByKey, storedKey } from "./core/settings.js";
import { cleanSiteName, saveSiteName } from "./branding.js";
import { applyDefaultHideProfile, readAutoTranslate } from "./core/member-prefs.js";
import { giveInviteUseBack, takeInviteUse } from "./invite-codes.js";
import { sendWelcomeMessage } from "./welcome.js";
import { consentRegionReply, readSignupConsent, storeSignupConsent } from "./core/signup-consent.js";
import { assertOldEnough, KID_CONSENT_MESSAGE, kidConsentEligible } from "./core/age-check.js";
import { kidAccountsActive } from "./core/kid-switch.js";
import { hasPackedForums } from "./packed/store.js";
import { FIRST_OLD_STEP, hasSealedWork, MAX_OLD_LOGIN, oldMemberSignIn } from "./packed/sign-in.js";
import { isPackedMemberName } from "./packed/wake.js";
import { hasToAnswer } from "./fediverse/objects.js";
import { readFactsStatus, readSignupFacts, storeMemberFacts } from "./core/member-facts.js";
import { isMarkedReady } from "./ready/mark.js";

const SETUP_DONE = "First-time setup has already been completed.";
const BANNED = "this account is banned right now.";
const NAME_NOT_ALLOWED = "that username isn't allowed.";

// New members get a few nudges (profile, recovery email, the "start here"
// post) for their first nine days.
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

// A password check against these always fails, but costs the same as a real
// one, so a missing username can't be told apart by timing.
const DUMMY_SALT = "0".repeat(32);
const DUMMY_HASH = "0".repeat(64);

/** Whether this is the member's password. Takes as long, and says no, when there is no member. */
export async function passwordMatches(env, user, password) {
  const { password_salt: salt, password_hash: hash, password_version: version } = user ?? { password_salt: DUMMY_SALT, password_hash: DUMMY_HASH, password_version: 1 };
  const valid = await verifyPassword(password, salt, hash, env.PASSWORD_PEPPER, version);
  return Boolean(user) && valid;
}

const ACTIVE_BAN_ROW_SQL =
  "SELECT b.reason, b.expires_at, c.public_id AS case_public_id FROM bans b " +
  "LEFT JOIN mod_cases c ON c.id = b.case_id WHERE b.user_id = ? AND b.revoked_at IS NULL " +
  "AND (b.expires_at IS NULL OR b.expires_at > ?) LIMIT 1";

const NEW_USER_COLUMNS = "username, username_key, password_salt, password_hash, password_version, role, bio, created_at, account_version, accounts_v2_at";

async function onboardingFacts(env, user) {
  const joined = Date.parse(user.joinedAt ?? "");
  if (!Number.isFinite(joined) || nowSeconds() - joined / 1000 >= ONBOARDING_WINDOW_SECONDS) return undefined;
  const row = await db(env).prepare(ONBOARDING_SQL).bind(user.id, user.id, user.id).first();
  if (!row) return undefined;
  return {
    postCount: Number(row.post_count) || 0,
    profileDefault: !row.avatar_mime && !row.profile_accent && !row.flair,
    startHereId: row.start_here_id === null || row.start_here_id === undefined ? null : Number(row.start_here_id),
    ...(mailConfigured(env) ? { needsRecoveryEmail: !(Number(row.recovery_emails) > 0) } : {}),
  };
}

// Stored role 'admin' is the owner; setup is open until one exists.
const setupRequired = async (env) => !(await db(env).prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first());

function insertUserStatement(env, credentials, password, role, now) {
  const storedRole = role === "owner" ? ROLE_OWNER_DB : role === "admin" ? ROLE_ADMIN_DB : role;
  const binds = [credentials.username, credentials.usernameKey, password.salt, password.hash, password.version, storedRole, now, now];
  // The owner row is only made while no owner exists, so two setups racing can't both win.
  const sql = role === "owner"
    ? `INSERT INTO users (${NEW_USER_COLUMNS}) SELECT ?, ?, ?, ?, ?, ?, '', ?, 2, ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')`
    : `INSERT INTO users (${NEW_USER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, '', ?, 2, ?)`;
  return db(env).prepare(sql).bind(...binds);
}

/** Creates an account (v2 from the start) and reads the row back. 409 on a taken name. */
export async function storeUser(env, credentials, role = "member", holdForApproval = false) {
  const password = await hashPassword(credentials.password, env.PASSWORD_PEPPER);
  const now = nowSeconds();
  try {
    const insert = insertUserStatement(env, credentials, password, role, now);
    const result = holdForApproval && role !== "owner"
      ? (await db(env).batch([
        insert,
        db(env).prepare("INSERT INTO user_approvals (user_id, status, created_at) SELECT id, 'pending', ? FROM users WHERE username_key = ?")
          .bind(now, credentials.usernameKey),
      ]))[0]
      : await insert.run();
    if (!result) throw new Error("the new account batch returned no result");
    if (role === "owner" && !wroteRow(result)) throw new HttpError(409, SETUP_DONE);
    const row = await db(env).prepare(
      "SELECT id, username, username_key, password_salt, password_hash, role, bio, " + SOCIAL_SELECT_COLUMNS +
        "avatar_status, avatar_mime, avatar_updated_at, avatar_version FROM users WHERE id = ? LIMIT 1",
    ).bind(Number(result.meta.last_row_id)).first();
    if (!row) throw new Error("the new account row could not be read back");
    return row;
  } catch (error) {
    if (await userByUsernameKey(env, credentials.usernameKey)) throw new HttpError(409, "that username's already taken. try another one!");
    throw error;
  }
}

const usernameFiltered = (env, username) =>
  applyWordFilter(username, filterWords(env)) !== username ||
  containsFilteredWord(normalizeUsernameForFilter(username), deskFilterWords(env));

/** The word filters plus the owner's name rules, for a brand-new username. */
export async function assertNewUsernameAllowed(env, request, username) {
  if (usernameFiltered(env, username)) throw new HttpError(400, NAME_NOT_ALLOWED);
  await assertUsernameRules(env, request, username);
  if (await isPackedMemberName(env, username)) {
    throw new HttpError(409, "that name belongs to somebody from the old forum. if that's you, sign in with your old password! otherwise pick another one.");
  }
}

/** The username/password shape every new account needs. */
export function validateNewCredentials(body) {
  const username = typeof body.username === "string" ? body.username.trim() : "";
  if (!isValidUsername(username)) throw new HttpError(400, "usernames are 3 to 24 characters: a to z, numbers and _. no spaces!");
  if (!isValidPassword(body.password)) throw new HttpError(400, "passwords are 12 to 128 characters long. a few random words work great!");
  return { username, usernameKey: username.toLowerCase(), password: body.password };
}

const signedIn = (user, session, status = 200) =>
  json({ user: publicUser(user), csrfToken: session.csrfToken }, status, { "Set-Cookie": session.setCookie });

async function readSessionRoute(request, env) {
  const existing = await readSession(request, env);
  if (existing?.user) {
    const { user } = existing;
    const facts = await readFactsStatus(db(env), user.id);
    return json({
      user: {
        ...user,
        invitedBy: await invitedBy(env, user.id),
        onboarding: await onboardingFacts(env, user),
        accountsV2: accountsV2Status(await readAccountVersion(env, user.id)),
        autoTranslate: await readAutoTranslate(env, user.id),
        facts: { missing: facts.missing, held: facts.held },
        askFediverse: facts.missing.length === 0 && await hasToAnswer(env, user.id),
      },
      csrfToken: existing.csrfToken,
      ...(existing.app ? { app: existing.app } : {}),
      unreadNotifications: await unreadCount(env, user.id, user.role),
    });
  }
  if (existing && !(await isUsedGuest(request, env, existing))) return json({ user: null, csrfToken: existing.csrfToken });
  // A ready-made file is for everybody, so it can't hold somebody's session.
  if (isMarkedReady(request)) return json({ user: null, csrfToken: null });
  await rateLimit(request, env, "guest-session");
  const created = await createSession(request, env);
  if (!created) throw new Error("could not start a guest session");
  return json({ user: null, csrfToken: created.csrfToken }, 200, { "Set-Cookie": created.setCookie });
}

const setupStatus = async (env) => json({
  required: await setupRequired(env),
  secretConfigured: isValidSetupSecret(env.SETUP_SECRET),
  passwordSecurityConfigured: isValidPasswordPepper(env.PASSWORD_PEPPER),
  selfHosted: env.SELF_HOSTED === "true",
});

/** The small start, and the forum's name and language from the first-run form. Both can be left out, and all of it changed later. */
function firstRunChoices(env, body) {
  const name = body.siteName === undefined ? "" : cleanSiteName(env, body.siteName);
  const locale = body.locale === undefined ? "" : cleanValue(settingByKey("default_locale"), body.locale);
  return [
    ...OFF_AT_FIRST.map((id) => db(env).prepare("INSERT INTO instance_modules (id, enabled, updated_at) SELECT ?, 0, ? WHERE NOT EXISTS (SELECT 1 FROM users) " +
      "ON CONFLICT(id) DO NOTHING").bind(id, nowSeconds())),
    ...(name ? [saveSiteName(env, name)] : []),
    ...(locale ? [saveSettingRow(db(env), storedKey("default_locale"), locale)] : []),
  ];
}

// The very first account becomes the owner, gated on the SETUP_SECRET.
async function firstOwnerSetup(request, env) {
  const guest = await requireGuestCsrf(request, env);
  await rateLimit(request, env, "setup");
  if (!(await setupRequired(env))) throw new HttpError(409, SETUP_DONE);
  if (!isValidSetupSecret(env.SETUP_SECRET)) {
    throw new HttpError(503, "first-time setup is locked. set SETUP_SECRET in the server's settings first (Cloudflare: wrangler secret put; your own server: it's made at install).");
  }
  const body = await readJson(request);
  const credentials = validateNewCredentials(body);
  if (usernameFiltered(env, credentials.username)) throw new HttpError(400, NAME_NOT_ALLOWED);
  const supplied = typeof body.setupKey === "string" ? body.setupKey : "";
  if (!equalConstantTime(await sha256Hex(supplied), await sha256Hex(env.SETUP_SECRET))) throw new HttpError(403, "the setup secret is not correct.");
  // Saved before the owner exists: if this fails, the form can be sent again.
  const choices = firstRunChoices(env, body);
  await db(env).batch(choices);
  forgetSettingStates(request);
  let user;
  try {
    user = await storeUser(env, credentials, "owner");
  } catch (error) {
    if (!(error instanceof HttpError) && !(await setupRequired(env))) throw new HttpError(409, SETUP_DONE);
    throw error;
  }
  const session = await createSession(request, env, Number(user.id), guest.tokenHash);
  if (!session) throw new Error("could not start the owner's session");
  return signedIn(user, session, 201);
}

// Too young gets a 403, unless kid accounts are on and they qualify, in which
// case the client is told to start the grown-up consent step.
async function assertSignupAge(env, request, body, consent) {
  const countries = [consent.country, consent.detectedCountry];
  try {
    assertOldEnough(body, countries);
  } catch (error) {
    if (error instanceof HttpError && error.status === 403 && kidConsentEligible(body, countries) && await kidAccountsActive(env, request)) {
      throw new HttpError(403, KID_CONSENT_MESSAGE, { payload: { error: KID_CONSENT_MESSAGE, code: "kid_consent_needed" } });
    }
    throw error;
  }
}

// Every check runs before anything is stored. If storing fails part-way, the
// invite use and the network's sign-up slot are handed back.
async function register(request, env) {
  const guest = await requireGuestCsrf(request, env);
  await rateLimit(request, env, "register");
  await assertNetworkNotBanned(request, env);
  if (await setupRequired(env)) throw new HttpError(403, "This forum isn't open yet: its owner still has to set it up.");
  const body = await readJson(request);
  // Declared native clients prove their proof-of-work here, before any
  // credential work (api/core/altcha.js); browsers send no field.
  await assertAltchaSolution(request, env, body);
  const credentials = validateNewCredentials(body);
  const consent = readSignupConsent(body, request);
  await assertSignupAge(env, request, body, consent);
  const facts = readSignupFacts(body, consent.country, consent.detectedCountry);
  await assertNewUsernameAllowed(env, request, credentials.username);
  await assertPasswordPolicy(env, request, credentials.password);
  const signupSlot = await takeSignupSlot(env, request);
  if (signupSlot === false) throw new HttpError(429, "too many new accounts from your network today. try again tomorrow.", { headers: { "Retry-After": "86400" } });
  const holdForApproval = await isModuleOn(env, MEMBER_APPROVAL_MODULE, request);
  let inviteKey = null;
  let user;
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
  await sendWelcomeMessage(env, Number(user.id), request);
  await applyDefaultHideProfile(env, Number(user.id), request);
  if (holdForApproval) return json({ user: null, approval: "pending", message: PENDING_APPROVAL_MESSAGE }, 202);
  const session = await createSession(request, env, Number(user.id), guest.tokenHash, true);
  if (!session) throw new HttpError(403, BANNED);
  return signedIn(user, session, 201);
}

/** 403 with the ban's reason, end and case id when the member is banned. */
export async function assertNoActiveBan(env, userId) {
  const ban = await db(env).prepare(ACTIVE_BAN_ROW_SQL).bind(userId, nowSeconds()).first();
  if (!ban) return;
  throw new HttpError(403, BANNED, {
    payload: {
      error: BANNED,
      banned: true,
      reason: ban.reason,
      expiresAt: ban.expires_at === null || ban.expires_at === undefined ? null : Number(ban.expires_at),
      caseId: ban.case_public_id || null,
    },
  });
}

// Password first; members with 2FA get a challenge for the code step instead
// of a session (twofa.js finishes it).
async function login(request, env) {
  await assertNetworkNotBanned(request, env);
  const guest = await requireCsrf(request, env);
  const body = await readJson(request);
  const isOldLogin = await hasPackedForums(env);
  const isOldStep = isOldLogin && typeof body.keepGoing === "string";
  // A step that brings sealed work isn't a new try: the seal opens for that
  // same name and password and nothing else.
  const isNextStep = isOldStep && hasSealedWork(body.keepGoing);
  await rateLimit(request, env, isNextStep ? "login-step" : "login");
  // Declared native clients prove their proof-of-work here, before any
  // username oracle can run (api/core/altcha.js); browsers send no field.
  if (!isOldStep) await assertAltchaSolution(request, env, body);
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  // Old forums allowed names ours doesn't, with spaces and accents.
  const isName = isOldLogin ? username.length > 0 && username.length <= MAX_OLD_LOGIN : isValidUsername(username);
  if (!isName || password.length < 1 || password.length > 128) throw new HttpError(400, "enter your username and password.");
  if (!isNextStep) await rateLimit(request, env, "login", "account:" + username.normalize("NFC").toLowerCase());
  let user;
  if (isOldStep) {
    const old = await oldMemberSignIn(env, { login: username, password, keepGoing: body.keepGoing });
    if (old?.keepGoing) return json({ keepGoing: old.keepGoing });
    user = old?.user;
  } else {
    const found = await userByUsernameKey(env, username.toLowerCase());
    if (await passwordMatches(env, found, password)) user = found;
    // The old forum's turn, in a request of its own: one password check is all
    // a request has time for.
    else if (isOldLogin) return json({ keepGoing: FIRST_OLD_STEP });
  }
  if (!user) throw new HttpError(401, "that username or password isn't right.");
  const userId = Number(user.id);
  const passwordHash = await upgradeStalePasswordHash(db(env), user, password, env.PASSWORD_PEPPER);
  await assertNoActiveBan(env, userId);
  await assertMaintenanceLoginAllowed(env, userId);
  return sessionOrTotpChallenge(request, env, user, passwordHash, guest.tokenHash);
}

/**
 * The last step of a first-factor sign-in: members with 2FA get a challenge
 * for the code step (twofa.js); everyone else gets a session, minted only
 * while they're unbanned and the password is still the one just checked.
 */
async function sessionOrTotpChallenge(request, env, user, passwordHash, guestTokenHash) {
  const userId = Number(user.id);
  const hasTotp = await db(env).prepare("SELECT totp_secret FROM users WHERE id = ? AND totp_enabled = 1 AND totp_secret IS NOT NULL LIMIT 1").bind(userId).first();
  if (hasTotp) {
    const challenge = await issueTotpChallenge(db(env), userId, passwordHash);
    if (!challenge) throw new HttpError(401, PASSWORD_JUST_CHANGED);
    return json({ totpRequired: true, challenge });
  }
  const session = await createSession(request, env, userId, guestTokenHash, true, passwordHash);
  if (!session) throw new HttpError(403, BANNED);
  return signedIn(user, session);
}

async function logout(request, env) {
  const session = await requireUser(request, env);
  await db(env).prepare("DELETE FROM sessions WHERE token_hash = ?").bind(session.tokenHash).run();
  return new Response(null, {
    status: 204,
    headers: securityHeaders(new Headers({ "Cache-Control": "no-store", "Set-Cookie": sessionCookie(SESSION_COOKIE, "", 0) })),
  });
}

const ROUTES = Object.freeze({
  "GET /api/session": readSessionRoute,
  "GET /api/setup/status": (request, env) => setupStatus(env),
  "POST /api/setup": firstOwnerSetup,
  "GET /api/auth/consent": (request) => json(consentRegionReply(request), 200, { "Cache-Control": "private, no-store" }),
  "POST /api/auth/register": countingRefusals(register),
  "POST /api/auth/login": login,
  "POST /api/auth/logout": logout,
});

/** The session, setup, sign-up, sign-in and sign-out routes (/api/version lives in version.js). */
export function handleAuthRoutes(request, env, url, path, method) {
  const key = method + " " + path;
  return Object.hasOwn(ROUTES, key) ? ROUTES[key](request, env) : null;
}
