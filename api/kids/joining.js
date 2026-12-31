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

// How a kid gets an account, step by step:
//
//   POST /api/auth/kid-request   the kid gives their state and a parent's email, nothing else;
//                                the parent gets the notice with a link (16 CFR 312.5(c)(1))
//   GET  /api/kids/consent       what that link shows
//   POST /api/kids/consent       the parent ticks what's ok and gets a form to sign and email in
//   (the owner checks the form and approves: reviews.js)
//   POST /api/auth/kid-setup     the kid picks a username and password; now there's an account
//
// Opening a link or ticking boxes is never the ok itself, only the signed form
// is: posts are public, so COPPA's lighter "email plus" way isn't allowed.
import { AGE_BLOCKED_MESSAGE, kidConsentEligible } from "../core/age-check.js";
import { assertNetworkNotBanned, createSession, requireCsrf, requireGuestCsrf } from "../core/auth.js";
import { db, isoTime, nowSeconds, scalar } from "../core/db.js";
import { HttpError, json, rateLimit, readJson } from "../core/http.js";
import { kidAccountsActive, kidConsentInbox } from "../core/kid-switch.js";
import { sendMail } from "../core/mailer.js";
import { normalizeRegion, STATE_REQUIRED_MESSAGE } from "../core/member-facts.js";
import { assertOpenToNewMembers } from "../core/owner-details.js";
import { assertPasswordPolicy } from "../core/password-policy.js";
import { publicUser } from "../core/shapers.js";
import { normalizeCountry, visitorCountry } from "../core/signup-consent.js";
import { siteName } from "../branding.js";
import { normalizeEmail } from "../recovery-email.js";
import { assertNewUsernameAllowed, storeUser, validateNewCredentials } from "../session.js";
import { consentForm, noticeLetter, noticeWithoutSteps } from "./letters.js";
import { linkExpired, makeToken, readToken } from "./links.js";
import { openEmail, requestRow, sealEmail, userRow } from "./sealed-email.js";

const DAY = 24 * 60 * 60;
/** A request nobody finished is gone after this long. */
export const REQUEST_DAYS = 14;
export const REQUEST_SECONDS = REQUEST_DAYS * DAY;
const REQUESTS_A_DAY = 50;
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0 or 1: people type these
const CODE_LENGTH = 8;

/** While kid accounts are off, every step answers like the plain age refusal. */
export async function requireKidAccountsOn(request, env) {
  if (!(await kidAccountsActive(env, request))) throw new HttpError(403, AGE_BLOCKED_MESSAGE);
}

const makeCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join("");

function cleanRequest(body, request) {
  if (!kidConsentEligible(body, [normalizeCountry(body.country), visitorCountry(request)])) throw new HttpError(403, AGE_BLOCKED_MESSAGE);
  const region = normalizeRegion("US", body.region);
  if (!region) throw new HttpError(400, STATE_REQUIRED_MESSAGE);
  const email = normalizeEmail(body.parentEmail);
  if (!email) throw new HttpError(400, "type your grown-up's email address.");
  return { region, email };
}

export async function askForAccount(request, env) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "register");
  await assertNetworkNotBanned(request, env);
  await requireKidAccountsOn(request, env);
  await assertOpenToNewMembers(env, request);
  const { region, email } = cleanRequest(await readJson(request), request);
  const now = nowSeconds();
  const today = await scalar(db(env).prepare("SELECT COUNT(*) FROM kid_requests WHERE created_at > ?").bind(now - DAY));
  if (Number(today) >= REQUESTS_A_DAY) throw new HttpError(429, "lots of kid account requests today. try again tomorrow.", { headers: { "Retry-After": String(DAY) } });
  const code = makeCode();
  const saved = await db(env).prepare("INSERT INTO kid_requests (code, parent_email, region, created_at) VALUES (?, ?, ?, ?)")
    .bind(code, await sealEmail(env, requestRow(code), email), region, now).run();
  const requestId = Number(saved.meta.last_row_id);
  const token = await makeToken(env, "consent", { requestId }, REQUEST_SECONDS);
  const { origin } = new URL(request.url);
  const sent = await sendMail(env, {
    to: email,
    subject: `your ok is needed for a kid account (code ${code})`,
    text: noticeLetter({
      site: await siteName(env), origin, code, link: `${origin}/kids/consent#token=${token}`, inbox: await kidConsentInbox(env, request),
    }),
  });
  if (!sent) {
    await db(env).prepare("DELETE FROM kid_requests WHERE id = ?").bind(requestId).run();
    throw new HttpError(502, "we couldn't send the email just now. check the address and try again in a bit.");
  }
  return json({ code, days: REQUEST_DAYS }, 202);
}

async function requestBehind(env, token) {
  const { requestId } = await readToken(env, "consent", token);
  return (await db(env).prepare("SELECT id, code, status, public_posts_ok, dms_ok, created_at FROM kid_requests WHERE id = ?")
    .bind(requestId).first()) ?? linkExpired();
}

export async function showConsent(request, env) {
  await requireKidAccountsOn(request, env);
  const { origin, searchParams } = new URL(request.url);
  const row = await requestBehind(env, searchParams.get("token"));
  const [inbox, site] = [await kidConsentInbox(env, request), await siteName(env)];
  return json({
    code: row.code, status: row.status, inbox,
    publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1,
    expiresAt: isoTime(Number(row.created_at) + REQUEST_SECONDS),
    notice: noticeWithoutSteps({ site, origin, code: row.code, inbox }),
  }, 200, { "Cache-Control": "private, no-store" });
}

/** Keeps the ticks, so the form the parent prints matches what the owner sees. */
export async function tickConsent(request, env) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "register");
  await requireKidAccountsOn(request, env);
  const body = await readJson(request);
  const row = await requestBehind(env, body.token);
  if (body.agree !== true) throw new HttpError(400, "tick the box to say you've read the notice and agree.");
  if (body.publicPosts !== true) {
    throw new HttpError(400, "the forum is public, so a kid account needs the ok for public posts. without it we can't make the account.");
  }
  const dms = body.dms === true;
  await db(env).prepare("UPDATE kid_requests SET status = 'parent_ticked', public_posts_ok = 1, dms_ok = ?, ticked_at = ? WHERE id = ? AND status <> 'approved'")
    .bind(dms ? 1 : 0, nowSeconds(), row.id).run();
  const inbox = await kidConsentInbox(env, request);
  return json({ code: row.code, inbox, form: consentForm({ site: await siteName(env), code: row.code, inbox, publicPosts: true, dms }) });
}

// An account that didn't get its limits must not stay.
async function makeKidAccount(env, credentials, asked, email) {
  const user = await storeUser(env, credentials);
  const userId = Number(user.id);
  const now = nowSeconds();
  const run = (sql, ...binds) => db(env).prepare(sql).bind(...binds);
  try {
    await db(env).batch([
      run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', ?, '9-12', ?)", userId, asked.region, now),
      run("INSERT INTO kid_accounts (user_id, parent_email, status, dms_allowed, created_at, updated_at) VALUES (?, ?, 'live', ?, ?, ?)",
        userId, await sealEmail(env, userRow(userId), email), Number(asked.dms_ok), now, now),
      run("UPDATE parental_consents SET user_id = ? WHERE request_code = ? AND user_id IS NULL", userId, asked.code),
      run("DELETE FROM kid_requests WHERE id = ?", asked.id),
    ]);
  } catch (error) {
    await run("DELETE FROM users WHERE id = ?", userId).run();
    throw error;
  }
  return user;
}

export async function setUpAccount(request, env) {
  const guest = await requireGuestCsrf(request, env);
  await rateLimit(request, env, "register");
  await assertNetworkNotBanned(request, env);
  await requireKidAccountsOn(request, env);
  await assertOpenToNewMembers(env, request);
  const body = await readJson(request);
  const { requestId } = await readToken(env, "setup", body.token);
  const asked = await db(env).prepare("SELECT id, code, parent_email, region, dms_ok FROM kid_requests WHERE id = ? AND status = 'approved'")
    .bind(requestId).first();
  if (!asked) linkExpired();
  const credentials = validateNewCredentials(body);
  await assertNewUsernameAllowed(env, request, credentials.username);
  await assertPasswordPolicy(env, request, credentials.password);
  const email = await openEmail(env, requestRow(asked.code), asked.parent_email);
  if (!email) throw new HttpError(500, "couldn't finish the setup. ask the forum owner for help.");
  const user = await makeKidAccount(env, credentials, asked, email);
  const session = await createSession(request, env, Number(user.id), guest.tokenHash, true);
  if (!session) throw new HttpError(403, "this account is banned right now.");
  return json({ user: publicUser(user), csrfToken: session.csrfToken }, 201, { "Set-Cookie": session.setCookie });
}
