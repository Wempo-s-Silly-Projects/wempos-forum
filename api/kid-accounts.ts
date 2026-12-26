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

// Kids 9-12 with a parent's consent (COPPA, 16 CFR 312; migration 0132;
// design and runbook: docs/kid-accounts.md). Wempo 2026-12-21: "9+", the
// signed-form method, and "they email it to me". OFF unless the owner switch,
// outgoing mail and the consent inbox are all set (core/kid-switch.ts); while
// off, every route here answers like the plain age refusal and nothing new
// is collected.
//
// Flow: (1) a U.S. kid whose sign-up answer is 9-12 gives ONLY a parent's
// email (312.5(c)(1)); (2) the parent gets the direct notice (312.4(c)(1))
// with a link to tick what they agree to and print the form; (3) the parent
// emails the signed form to the inbox; (4) an owner reviews it and approves;
// (5) the parent's email gets a setup link and the kid picks a username and
// password, which is when the account is made. Anything unapproved is gone
// after 14 days. Posts are public, so "email plus" is NOT allowed here.
//
// Never stored, logged or sent anywhere: a birthdate or an age. The account
// carries the group '9-12' (member_facts) and a kid_accounts row. Parent
// emails are sealed (core/parent-email-box.ts) and never logged.
import { wroteRow } from "./core/write-result.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNetworkNotBanned, createSession, requireAdmin, requireCsrf } from "./core/auth.ts";
import { nowSeconds, randomToken, sha256Hex } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { sendMail } from "./core/mailer.ts";
import { AGE_BLOCKED_MESSAGE, kidConsentEligible } from "./core/age-check.ts";
import { kidAccountsActive, kidConsentInbox } from "./core/kid-switch.ts";
import { boundToRequest, boundToUser, openParentEmail, sealParentEmail } from "./core/parent-email-box.ts";
import { normalizeRegion, STATE_REQUIRED_MESSAGE } from "./core/member-facts.ts";
import { normalizeCountry, visitorCountry } from "./core/signup-consent.ts";
import { assertPasswordPolicy } from "./core/password-policy.ts";
import { normalizeEmail } from "./recovery-email.ts";
import { assertNewUsernameAllowed, storeUser, validateNewCredentials } from "./session.ts";
import { accountDeletionStatements } from "./profiles.ts";
import { buildExport } from "./export.ts";
import { siteName } from "./branding.ts";
import { publicUser } from "./core/shapers.ts";

export { assertKidCanDm, assertKidCanPublish, assertKidText, assertNotKidAccount, isKidAccount, looksLikePersonalInfo, NOT_KID_SQL, readKidAccount } from "./core/kid-limits.ts";

const DAY = 24 * 60 * 60;
export const KID_REQUEST_TTL_SECONDS = 14 * DAY;
export const KID_SETUP_TTL_SECONDS = 14 * DAY;
export const PARENT_LINK_TTL_SECONDS = 30 * 60;
export const KID_REQUESTS_PER_DAY = 50;
export const PARENT_LINKS_PER_ACCOUNT = 5;
export const CONSENT_RECORD_YEARS = 3;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const LIST_LIMIT = 100;

export const PARENT_EMAIL_REQUIRED = "type your grown-up's email address.";
export const KID_LINK_EXPIRED = "that link has expired or was already used. ask for a new one.";
export const KID_PUBLIC_POSTS_REQUIRED = "the forum is public, so a kid account needs the ok for public posts. without it we can't make the account.";

type TokenPurpose = "consent" | "setup" | "parent";


// ---- tokens and codes ------------------------------------------------------

function makeCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

async function mintToken(
  db: ForumDb, purpose: TokenPurpose, owner: { requestId?: number; userId?: number }, ttl: number,
): Promise<string> {
  const token = randomToken(32);
  const now = nowSeconds();
  await db.prepare(
    "INSERT INTO kid_tokens (token_hash, purpose, request_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(await sha256Hex(token), purpose, owner.requestId ?? null, owner.userId ?? null, now, now + ttl).run();
  return token;
}

async function findToken(db: ForumDb, purpose: TokenPurpose, token: unknown) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new HttpError(410, KID_LINK_EXPIRED);
  const hash = await sha256Hex(token);
  const row = await db.prepare(
    "SELECT token_hash, request_id, user_id FROM kid_tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ? LIMIT 1",
  ).bind(hash, purpose, nowSeconds()).first();
  if (!row) throw new HttpError(410, KID_LINK_EXPIRED);
  return { hash, requestId: Number(row.request_id) || 0, userId: Number(row.user_id) || 0 };
}

async function requireActive(env: Env, request: Request): Promise<void> {
  // Off answers like the plain age refusal: nothing here exists while off.
  if (!(await kidAccountsActive(env, request))) throw new HttpError(403, AGE_BLOCKED_MESSAGE);
}

// ---- mail text (plain, English only for now, like recovery email) ----------

// The direct notice (16 CFR 312.4(c)(1)(i)-(vi)). Every item the rule lists.
export function directNoticeText(site: string, origin: string, code: string, link: string, inbox: string): string {
  return [
    `hi! someone using ${site} (${origin}) gave us this email address and said you're their parent or guardian.`,
    `they'd like to make a kid account. the law (the U.S. COPPA Rule) says we need your ok first, and we won't make the account or collect anything else from them unless you give it.`,
    ``,
    `what we have right now: only this email address, the U.S. state they picked, and the request code ${code}. we got your email from your child so we could ask you.`,
    ``,
    `what a kid account would hold, if you say yes:`,
    `- a username and password (the password is stored scrambled, never readable)`,
    `- the posts and replies they write, and their reactions and votes`,
    `- their U.S. state and the age group "9-12" (never a birthday)`,
    `- technical bits the site needs to work: a sign-in cookie, a bot-check pass, a scrambled network code for rate limits and bans, and their IP address while a request is handled (not kept)`,
    `- moderation records if a post is reported or removed`,
    `we use these only to run the forum and keep it safe. no ads, no selling, no profiling, no AI training.`,
    ``,
    `who sees it:`,
    `- the public: posts, replies and the username can be seen by anyone, found by search engines, and copied. that's how the forum works, so it's part of the ok.`,
    `- services that run the site for us: Cloudflare (hosting), jsDelivr (page scripts, sees IP addresses) and Resend (sends these emails to you, not to your child).`,
    `- direct messages are OFF unless you turn them on. kid accounts also can't upload photos or fill in a bio, links or a location.`,
    ``,
    `to say yes:`,
    `1. open this link, read the details and tick what you agree to: ${link}`,
    `2. print the form it gives you, sign it, and email a photo or scan of it to ${inbox} with the code ${code}.`,
    `3. a person checks it. then you get a setup link for your child.`,
    ``,
    `if you don't do anything, this request, your email address and everything with it are deleted after 14 days. you can see, pause or delete the account any time, and the full children's privacy notice is at ${origin}/privacy#children.`,
    ``,
    `if this wasn't you, ignore this email and it all goes away.`,
  ].join("\n");
}

export function consentFormText(site: string, code: string, ticks: { publicPosts: boolean; dms: boolean }, inbox: string): string {
  const box = (on: boolean) => (on ? "[x]" : "[ ]");
  return [
    `${site}: parent or guardian consent for a kid account`,
    `request code: ${code}`,
    ``,
    `I am the parent or legal guardian of the child who asked for this account, and I have read the notice.`,
    ``,
    `${box(true)} I agree that ${site} may collect and use my child's information as the notice describes.`,
    `${box(ticks.publicPosts)} I agree that my child's posts, replies and username are public: anyone can see them, search engines can find them, and they can be copied.`,
    `${box(ticks.dms)} I agree that my child may send and get direct messages from other members (optional).`,
    ``,
    `I know I can see, pause or delete my child's account and information at any time.`,
    ``,
    `parent or guardian full name: ______________________________`,
    ``,
    `signature: ______________________________   date: ______________`,
    ``,
    `email a photo or scan of this signed page to ${inbox} with the code ${code} in the subject.`,
  ].join("\n");
}

const setupMailText = (site: string, link: string) => [
  `good news: your signed form was checked and the kid account is approved.`,
  `give this link to your child so they can pick a username and password (it works for 14 days, once): ${link}`,
  ``,
  `to see, pause or delete the account later, use "i'm a parent" on ${site}'s sign-in page and we'll email you a link.`,
].join("\n");

const parentLinkMailText = (site: string, username: string, link: string) => [
  `here's your link to the parent page for ${username} on ${site}. it works for 30 minutes: ${link}`,
  ``,
  `if you didn't ask for this, you can ignore it.`,
].join("\n");

// ---- routes: the kid's request ---------------------------------------------

async function handleKidRequest(request: Request, env: Env, url: URL) {
  await requireCsrf(request, env);
  await rateLimit(request, env, "register");
  await assertNetworkNotBanned(request, env);
  await requireActive(env, request);
  const body = await readJson(request);
  const country = normalizeCountry(body.country);
  if (!kidConsentEligible(body, [country, visitorCountry(request)])) throw new HttpError(403, AGE_BLOCKED_MESSAGE);
  const region = normalizeRegion("US", body.region);
  if (!region) throw new HttpError(400, STATE_REQUIRED_MESSAGE);
  const email = normalizeEmail(body.parentEmail);
  if (!email) throw new HttpError(400, PARENT_EMAIL_REQUIRED);
  const db = forumDb(env);
  const recent = await db.prepare(
    "SELECT COUNT(*) AS n FROM kid_requests WHERE created_at > ?",
  ).bind(nowSeconds() - DAY).first();
  if (Number(recent?.n) >= KID_REQUESTS_PER_DAY) {
    throw new HttpError(429, "lots of kid account requests today. try again tomorrow.");
  }
  const code = makeCode();
  const inserted = await db.prepare(
    "INSERT INTO kid_requests (code, parent_email, region, created_at) VALUES (?, ?, ?, ?)",
  ).bind(code, await sealParentEmail(env, boundToRequest(code), email), region, nowSeconds()).run();
  const requestId = Number(inserted.meta.last_row_id);
  const token = await mintToken(db, "consent", { requestId }, KID_REQUEST_TTL_SECONDS);
  const sent = await sendMail(env, {
    to: email,
    subject: `your ok is needed for a kid account (code ${code})`,
    text: directNoticeText(await siteName(env), url.origin, code, `${url.origin}/kids/consent#token=${token}`, await kidConsentInbox(env, request)),
  });
  if (!sent) {
    await db.prepare("DELETE FROM kid_requests WHERE id = ?").bind(requestId).run();
    throw new HttpError(502, "we couldn't send the email just now. check the address and try again in a bit.");
  }
  return json({ code, days: KID_REQUEST_TTL_SECONDS / DAY }, 202);
}

// ---- routes: the parent's consent page --------------------------------------

async function readConsentRequest(db: ForumDb, requestId: number) {
  const row = await db.prepare(
    "SELECT id, code, status, public_posts_ok, dms_ok, created_at FROM kid_requests WHERE id = ? LIMIT 1",
  ).bind(requestId).first();
  if (!row) throw new HttpError(410, KID_LINK_EXPIRED);
  return row;
}

async function handleConsentRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/kids/consent" && method === "GET") {
    await requireActive(env, request);
    const { requestId } = await findToken(db, "consent", url.searchParams.get("token"));
    const row = await readConsentRequest(db, requestId);
    const inbox = await kidConsentInbox(env, request);
    const site = await siteName(env);
    return json({
      code: row.code, status: row.status, inbox,
      publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1,
      expiresAt: new Date((Number(row.created_at) + KID_REQUEST_TTL_SECONDS) * 1000).toISOString(),
      notice: directNoticeText(site, url.origin, String(row.code), "", inbox).split("\n\nto say yes:")[0],
    }, 200, { "Cache-Control": "private, no-store" });
  }
  if (path === "/api/kids/consent" && method === "POST") {
    await requireCsrf(request, env);
    await rateLimit(request, env, "register");
    await requireActive(env, request);
    const body = await readJson(request);
    const { requestId } = await findToken(db, "consent", body.token);
    const row = await readConsentRequest(db, requestId);
    if (body.agree !== true) throw new HttpError(400, "tick the box to say you've read the notice and agree.");
    if (body.publicPosts !== true) throw new HttpError(400, KID_PUBLIC_POSTS_REQUIRED);
    const dms = body.dms === true;
    // Opening the link is never approval: this only records the parent's
    // ticks so the printed form matches. A reviewer still checks the form.
    if (row.status !== "approved") {
      await db.prepare(
        "UPDATE kid_requests SET status = 'parent_ticked', public_posts_ok = 1, dms_ok = ?, ticked_at = ? WHERE id = ? AND status <> 'approved'",
      ).bind(dms ? 1 : 0, nowSeconds(), requestId).run();
    }
    const inbox = await kidConsentInbox(env, request);
    return json({
      code: row.code, inbox,
      form: consentFormText(await siteName(env), String(row.code), { publicPosts: true, dms }, inbox),
    });
  }
  return null;
}

// ---- routes: the owner's review queue ---------------------------------------

async function handleReviewRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/kid-requests" && method === "GET") {
    await requireAdmin(request, env, false);
    const rows = await db.prepare(
      "SELECT id, code, parent_email, region, status, public_posts_ok, dms_ok, created_at, ticked_at, approved_at " +
        "FROM kid_requests ORDER BY created_at DESC LIMIT ?",
    ).bind(LIST_LIMIT).all();
    const requests = [];
    for (const row of rows.results ?? []) {
      requests.push({
        id: Number(row.id), code: row.code, status: row.status, region: row.region,
        // The reviewer matches the form's sender to this address.
        parentEmail: await openParentEmail(env, boundToRequest(String(row.code)), row.parent_email),
        publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1,
        createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
        tickedAt: row.ticked_at ? new Date(Number(row.ticked_at) * 1000).toISOString() : null,
        approvedAt: row.approved_at ? new Date(Number(row.approved_at) * 1000).toISOString() : null,
      });
    }
    return json({ requests, active: await kidAccountsActive(env, request) }, 200, { "Cache-Control": "private, no-store" });
  }
  const match = path.match(/^\/api\/admin\/kid-requests\/([0-9]+)\/(approve|refuse)$/);
  if (!match || method !== "POST") return null;
  const session = await requireAdmin(request, env);
  const id = Number(match[1]);
  const body = await readJson(request);
  const row = await db.prepare(
    "SELECT id, code, parent_email, status, public_posts_ok, dms_ok FROM kid_requests WHERE id = ? LIMIT 1",
  ).bind(id).first();
  if (!row) throw new HttpError(404, "couldn't find that request. it may have expired.");
  if (typeof body.code !== "string" || body.code.trim().toUpperCase() !== String(row.code)) {
    throw new HttpError(400, "type the request code from the signed form to confirm.");
  }
  if (match[2] === "refuse") {
    await db.batch([
      db.prepare("UPDATE parental_consents SET closed_at = ? WHERE request_code = ? AND user_id IS NULL AND closed_at IS NULL")
        .bind(nowSeconds(), row.code),
      db.prepare("DELETE FROM kid_requests WHERE id = ?").bind(id),
    ]);
    return json({ refused: true });
  }
  await requireActive(env, request);
  if (row.status === "waiting") {
    throw new HttpError(409, "the parent hasn't ticked the consent page yet, so there's no matching form to approve.");
  }
  if (row.status === "parent_ticked") {
    const now = nowSeconds();
    await db.batch([
      db.prepare(
        "INSERT INTO parental_consents (request_code, method, public_posts_ok, dms_ok, reviewer_id, consented_at) " +
          "VALUES (?, 'signed_form', ?, ?, ?, ?)",
      ).bind(row.code, Number(row.public_posts_ok), Number(row.dms_ok), Number(session.user.id), now),
      db.prepare("UPDATE kid_requests SET status = 'approved', approved_at = ?, reviewer_id = ? WHERE id = ? AND status = 'parent_ticked'")
        .bind(now, Number(session.user.id), id),
    ]);
  }
  // Approved (now or before): a fresh setup link replaces any old one.
  const email = await openParentEmail(env, boundToRequest(String(row.code)), row.parent_email);
  if (!email) throw new HttpError(500, "couldn't open the parent's address.");
  await db.prepare("DELETE FROM kid_tokens WHERE request_id = ? AND purpose = 'setup'").bind(id).run();
  const token = await mintToken(db, "setup", { requestId: id }, KID_SETUP_TTL_SECONDS);
  const sent = await sendMail(env, {
    to: email,
    subject: `kid account approved (code ${row.code})`,
    text: setupMailText(await siteName(env), `${url.origin}/kids/setup#token=${token}`),
  });
  if (!sent) throw new HttpError(502, "approved, but the setup email didn't send. approve again to resend it.");
  return json({ approved: true });
}

// ---- routes: the kid picks a username and password --------------------------

async function handleSetup(request: Request, env: Env) {
  const guest = await requireCsrf(request, env);
  await rateLimit(request, env, "register");
  await assertNetworkNotBanned(request, env);
  await requireActive(env, request);
  const body = await readJson(request);
  const db = forumDb(env);
  const { requestId } = await findToken(db, "setup", body.token);
  const row = await db.prepare(
    "SELECT id, code, parent_email, region, status, dms_ok FROM kid_requests WHERE id = ? AND status = 'approved' LIMIT 1",
  ).bind(requestId).first();
  if (!row) throw new HttpError(410, KID_LINK_EXPIRED);
  const credentials = validateNewCredentials(body);
  await assertNewUsernameAllowed(env, request, credentials.username);
  await assertPasswordPolicy(env, request, credentials.password);
  const email = await openParentEmail(env, boundToRequest(String(row.code)), row.parent_email);
  if (!email) throw new HttpError(500, "couldn't finish the setup. ask the forum owner for help.");
  const user = await storeUser(env, credentials, "member", false);
  const userId = Number(user.id);
  const now = nowSeconds();
  try {
    await db.batch([
      db.prepare(
        "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', ?, '9-12', ?)",
      ).bind(userId, String(row.region), now),
      db.prepare(
        "INSERT INTO kid_accounts (user_id, parent_email, status, dms_allowed, created_at, updated_at) VALUES (?, ?, 'live', ?, ?, ?)",
      ).bind(userId, await sealParentEmail(env, boundToUser(userId), email), Number(row.dms_ok), now, now),
      db.prepare("UPDATE parental_consents SET user_id = ? WHERE request_code = ? AND user_id IS NULL").bind(userId, row.code),
      db.prepare("DELETE FROM kid_requests WHERE id = ?").bind(requestId),
    ]);
  } catch (error) {
    // Never leave a half-made kid account without its limits.
    await db.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
    throw error;
  }
  const session = await createSession(request, env, userId, guest.tokenHash, true);
  if (!session) throw new HttpError(403, "this account is banned right now.");
  return json({ user: publicUser(user), csrfToken: session.csrfToken }, 201, { "Set-Cookie": session.setCookie });
}

// ---- routes: the parent dashboard (312.6) -----------------------------------

async function readKidUser(db: ForumDb, userId: number) {
  return db.prepare(
    "SELECT u.id, u.username, k.parent_email, k.status, k.dms_allowed FROM users u " +
      "JOIN kid_accounts k ON k.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
}

async function logLimit(db: ForumDb, userId: number, change: string) {
  return db.prepare(
    "INSERT INTO kid_limit_log (user_id, change, changed_by, created_at) VALUES (?, ?, 'parent', ?)",
  ).bind(userId, change, nowSeconds());
}

async function parentDashboard(env: Env, db: ForumDb, userId: number) {
  const kid = await readKidUser(db, userId);
  if (!kid) throw new HttpError(410, KID_LINK_EXPIRED);
  const consents = await db.prepare(
    "SELECT method, public_posts_ok, dms_ok, consented_at FROM parental_consents WHERE user_id = ? ORDER BY id DESC LIMIT 5",
  ).bind(userId).all();
  const log = await db.prepare(
    "SELECT change, changed_by, created_at FROM kid_limit_log WHERE user_id = ? ORDER BY id DESC LIMIT 50",
  ).bind(userId).all();
  return {
    username: kid.username,
    status: kid.status,
    dmsAllowed: Number(kid.dms_allowed) === 1,
    consents: (consents.results ?? []).map((row) => ({
      method: row.method, publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1,
      consentedAt: new Date(Number(row.consented_at) * 1000).toISOString(),
    })),
    changes: (log.results ?? []).map((row) => ({
      change: row.change, by: row.changed_by, at: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
    // Everything the account holds, same as the kid's own Download my data.
    data: await buildExport(env, userId),
  };
}

async function runParentAction(env: Env, db: ForumDb, userId: number, action: unknown, body: Record<string, unknown>) {
  const now = nowSeconds();
  const update = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);
  switch (action) {
    case "suspend":
    case "resume": {
      const status = action === "suspend" ? "suspended" : "live";
      await db.batch([
        update("UPDATE kid_accounts SET status = ?, updated_at = ? WHERE user_id = ?", status, now, userId),
        await logLimit(db, userId, action),
      ]);
      return;
    }
    case "allow_dms":
      if (body.confirm !== true) throw new HttpError(400, "tick the box to confirm you're ok with direct messages.");
      await db.batch([
        update("UPDATE kid_accounts SET dms_allowed = 1, updated_at = ? WHERE user_id = ?", now, userId),
        update("UPDATE parental_consents SET dms_ok = 1 WHERE user_id = ? AND closed_at IS NULL", userId),
        await logLimit(db, userId, "allow_dms"),
      ]);
      return;
    case "block_dms":
      await db.batch([
        update("UPDATE kid_accounts SET dms_allowed = 0, updated_at = ? WHERE user_id = ?", now, userId),
        await logLimit(db, userId, "block_dms"),
      ]);
      return;
    case "turned_13":
      // We never store a birthday, so a parent tells us. The kid limits lift,
      // and the parent link and email go away with the kid_accounts row.
      if (body.confirm !== true) throw new HttpError(400, "tick the box to confirm your child is 13 now.");
      await db.batch([
        update("UPDATE member_facts SET age_bracket = '13-15', updated_at = ? WHERE user_id = ?", now, userId),
        update("UPDATE parental_consents SET closed_at = ? WHERE user_id = ? AND closed_at IS NULL", now, userId),
        await logLimit(db, userId, "turned_13"),
        update("DELETE FROM kid_tokens WHERE user_id = ?", userId),
        update("DELETE FROM kid_accounts WHERE user_id = ?", userId),
      ]);
      return;
    case "delete": {
      if (body.confirm !== true) throw new HttpError(400, "tick the box to confirm you want everything deleted.");
      const results = await db.batch([
        update("UPDATE parental_consents SET revoked_at = ?, closed_at = ? WHERE user_id = ? AND closed_at IS NULL", now, now, userId),
        ...accountDeletionStatements(db, userId, {
          archiveReason: "account-delete", deletedAt: now, deletedByUserId: userId, deletedByName: null,
        }),
        update("DELETE FROM post_archive WHERE author_id = ?", userId),
      ]);
      if (!wroteRow(results[results.length - 2])) throw new HttpError(410, KID_LINK_EXPIRED);
      return;
    }
    default:
      throw new HttpError(400, "pick one of the parent page's actions.");
  }
}

async function handleParentRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/kids/parent/link" && method === "POST") {
    await requireCsrf(request, env);
    await rateLimit(request, env, "register");
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    // Same answer whether or not the username is a kid account.
    if (username) {
      const kid = await db.prepare(
        "SELECT u.id, u.username, k.parent_email FROM users u JOIN kid_accounts k ON k.user_id = u.id " +
          "WHERE u.username_key = ? LIMIT 1",
      ).bind(username).first();
      const live = kid ? await db.prepare(
        "SELECT COUNT(*) AS n FROM kid_tokens WHERE user_id = ? AND purpose = 'parent' AND expires_at > ?",
      ).bind(Number(kid.id), nowSeconds()).first() : null;
      if (kid && Number(live?.n) < PARENT_LINKS_PER_ACCOUNT) {
        const email = await openParentEmail(env, boundToUser(Number(kid.id)), kid.parent_email);
        if (email) {
          const token = await mintToken(db, "parent", { userId: Number(kid.id) }, PARENT_LINK_TTL_SECONDS);
          await sendMail(env, {
            to: email,
            subject: `your parent page link for ${kid.username}`,
            text: parentLinkMailText(await siteName(env), String(kid.username), `${url.origin}/kids/parent#token=${token}`),
          });
        }
      }
    }
    return json({ ok: true });
  }
  if (path === "/api/kids/parent" && method === "GET") {
    const { userId } = await findToken(db, "parent", url.searchParams.get("token"));
    return json(await parentDashboard(env, db, userId), 200, { "Cache-Control": "private, no-store" });
  }
  if (path === "/api/kids/parent" && method === "POST") {
    await requireCsrf(request, env);
    await rateLimit(request, env, "write");
    const body = await readJson(request);
    const { hash, userId } = await findToken(db, "parent", body.token);
    if (!(await readKidUser(db, userId))) throw new HttpError(410, KID_LINK_EXPIRED);
    // Any change uses the link up, so every change needs a fresh email link.
    await db.prepare("DELETE FROM kid_tokens WHERE token_hash = ?").bind(hash).run();
    await runParentAction(env, db, userId, body.action, body);
    return json({ ok: true, done: body.action });
  }
  return null;
}

// ---- daily sweep -----------------------------------------------------------

export async function pruneKidRequests(env: Pick<Env, "FORUM_DB">): Promise<void> {
  const db = forumDb(env);
  const now = nowSeconds();
  await db.batch([
    // Approved but never set up: the consent record closes with it.
    db.prepare(
      "UPDATE parental_consents SET closed_at = ? WHERE user_id IS NULL AND closed_at IS NULL AND request_code IN " +
        "(SELECT code FROM kid_requests WHERE status = 'approved' AND approved_at < ?)",
    ).bind(now, now - KID_SETUP_TTL_SECONDS),
    db.prepare("DELETE FROM kid_requests WHERE status = 'approved' AND approved_at < ?").bind(now - KID_SETUP_TTL_SECONDS),
    db.prepare("DELETE FROM kid_requests WHERE status <> 'approved' AND created_at < ?").bind(now - KID_REQUEST_TTL_SECONDS),
    db.prepare("DELETE FROM kid_tokens WHERE expires_at <= ?").bind(now),
    // Proof of consent is kept 3 years after the account closes, then goes.
    db.prepare("DELETE FROM parental_consents WHERE closed_at IS NOT NULL AND closed_at < ?")
      .bind(now - CONSENT_RECORD_YEARS * 365 * DAY),
  ]);
}

export async function handleKidAccountRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (!path.startsWith("/api/kids/") && !path.startsWith("/api/admin/kid-requests") &&
      path !== "/api/auth/kid-request" && path !== "/api/auth/kid-setup") return null;
  if (path === "/api/auth/kid-request" && method === "POST") return handleKidRequest(request, env, url);
  if (path === "/api/auth/kid-setup" && method === "POST") return handleSetup(request, env);
  return (await handleConsentRoutes(request, env, url, path, method)) ??
    (await handleReviewRoutes(request, env, url, path, method)) ??
    handleParentRoutes(request, env, url, path, method);
}
