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

// Appeals, one per ban or case. A person decides every one of them.
//
//   POST /api/appeals                        from the ban screen: { username, password, body, code? }
//   GET  /api/admin/appeals                  waiting ones first, then the oldest
//   POST /api/admin/appeals/:id/approve      lifts the ban, or overturns the case
//   POST /api/admin/appeals/:id/deny
//
// A banned member can't sign in, so they prove who they are with what they'd
// sign in with: name, password and, if they have it, the second factor. A
// wrong password, a name that doesn't exist and a member who isn't banned all
// get the same answer.
import { assertNotBanned, assertSameOrigin, requireStaff } from "./core/auth.js";
import { activeBan } from "./core/bans.js";
import { overturnCase } from "./core/case-store.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson, requiredText } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { userByUsernameKey } from "./core/shapers.js";
import { revealTotpSecret } from "./core/totp-secret-box.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { updateSearchIndex } from "./search-index.js";
import { passwordMatches } from "./session.js";
import { codeAnswer, verifyCodeAnswer } from "./twofa.js";

const MAX_BODY = 1000;
const MAX_PASSWORD = 128;
const QUEUE_LIMIT = 100;
const DENIED = "Your appeal was reviewed and denied.";
const APPROVED = "Your ban appeal was approved. You can sign in again.";
const STILL_PENDING = "EXISTS (SELECT 1 FROM appeals WHERE id = ? AND status = 'pending')";

const alreadyDecided = () => new HttpError(409, "that appeal was already decided.");

// ---- sending one --------------------------------------------------------------------

const appealText = (env, body) => applyWordFilter(requiredText(body, "appeal", MAX_BODY), filterWords(env));

// `about` is what the member is looking at: the ban screen or a case.
async function saveAppeal(env, { userId, banId, caseId, about, text }) {
  const database = db(env);
  const now = nowSeconds();
  // One per case too: a case that was changed and changed back has a new ban.
  const earlier = () => database.prepare("SELECT status FROM appeals WHERE user_id = ? AND (ban_id = ? OR case_id = ?) LIMIT 1").bind(userId, banId, caseId).first();
  const refuse = (found) => {
    throw new HttpError(409, found.status === "pending"
      ? `An appeal for this ${about} is already waiting for review.`
      : `This ${about} was already appealed and reviewed.`);
  };
  const found = await earlier();
  if (found) refuse(found);
  const [saved] = await database.batch([
    // The table refuses a second appeal that was sent at the same moment.
    database.prepare(
      "INSERT OR IGNORE INTO appeals (user_id, ban_id, case_id, kind, body, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?) RETURNING id",
    ).bind(userId, banId, caseId, caseId === null ? "ban" : "case", text, now),
    ...(about === "case" ? [database.prepare(
      "INSERT INTO mod_case_events (case_id, actor_id, actor_kind, action, created_at) SELECT ?, ?, 'member', 'appeal', ? WHERE changes() = 1",
    ).bind(caseId, userId, now)] : []),
  ]);
  const id = saved.results?.[0]?.id;
  if (!id) refuse(await earlier());
  return Number(id);
}

/** An appeal by a member who is signed in, about their own case (its row). */
export const fileCaseAppeal = (env, kase, body) =>
  saveAppeal(env, { userId: Number(kase.user_id), banId: kase.ban_id, caseId: Number(kase.id), about: "case", text: appealText(env, body) });

async function requireSecondFactor(env, userId, answer) {
  const database = db(env);
  const enrolled = await database.prepare(
    "SELECT u.totp_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? AND u.totp_enabled = 1 AND u.totp_secret IS NOT NULL",
  ).bind(userId).first();
  if (!enrolled) return;
  const refuse = (message) => { throw new HttpError(401, message, { payload: { error: message, totpRequired: true } }); };
  const code = codeAnswer(answer);
  if (!code) refuse("type the 6-digit code from your authenticator app, or a backup code.");
  const { secret } = await revealTotpSecret(env, userId, "totp_secret", enrolled.totp_secret);
  if (!(await verifyCodeAnswer(database, userId, secret, code, enrolled.algorithm))) refuse("that code isn't right, so nothing was changed.");
}

async function send(request, env) {
  assertSameOrigin(request);
  // There is no session, so these count per network.
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "appeal");
  const body = await readJson(request);
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username) throw new HttpError(400, "type the username of the banned account.");
  if (!password || password.length > MAX_PASSWORD) throw new HttpError(400, "type the account's password to appeal.");
  // The same count as signing in, so this is no second place to guess a password.
  await rateLimit(request, env, "login", "account:" + username);
  const text = appealText(env, body.body);
  const user = await userByUsernameKey(env, username);
  const matches = await passwordMatches(env, user, password);
  // Always asked, so how long this takes doesn't say whether the password was right.
  const ban = await activeBan(db(env), Number(user?.id ?? 0));
  if (!matches || !ban) throw new HttpError(401, "that username or password isn't right.");
  await requireSecondFactor(env, Number(user.id), body.code);
  const id = await saveAppeal(env, {
    userId: Number(user.id), banId: ban.id, caseId: ban.case_id === null ? null : Number(ban.case_id), about: "ban", text,
  });
  return json({ appeal: { id, status: "pending" } }, 201);
}

// ---- deciding -----------------------------------------------------------------------

async function queue(request, env) {
  await requireStaff(request, env, false);
  const appeals = await rows(db(env).prepare(
    "SELECT a.*, u.username, b.reason AS ban_reason, b.expires_at AS ban_expires_at, c.public_id AS case_public_id, c.outcome AS case_outcome FROM appeals a " +
      "LEFT JOIN mod_cases c ON c.id = a.case_id LEFT JOIN users u ON u.id = a.user_id LEFT JOIN bans b ON b.id = a.ban_id " +
      `ORDER BY a.status <> 'pending', a.created_at LIMIT ${QUEUE_LIMIT}`,
  ));
  return json({
    appeals: appeals.map((row) => ({
      id: Number(row.id),
      kind: row.kind,
      status: row.status,
      username: row.username || "removed",
      body: row.body,
      createdAt: isoTime(row.created_at),
      decidedAt: isoTime(row.decided_at),
      banReason: row.ban_reason,
      caseId: row.case_public_id || null,
      caseOutcome: row.case_outcome || null,
      banExpiresAt: row.ban_expires_at === null ? null : Number(row.ban_expires_at),
    })),
  });
}

// Settles an appeal together with what that means. Those statements each check
// that it was still waiting, and the appeal itself moves last: of two admins
// who decide at once, the second changes nothing.
async function settle(database, appeal, { status, staffId, now, meaning = [] }) {
  const results = await database.batch([
    ...meaning,
    database.prepare("UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'").bind(status, now, staffId, appeal.id),
  ]);
  if (!wroteRow(results.at(-1))) throw alreadyDecided();
}

const tellThem = (database, appeal, label, now) => database.prepare(
  "INSERT INTO notifications (user_id, created_at, label) SELECT user_id, ?, ? FROM appeals WHERE id = ? AND status = 'pending'",
).bind(now, label, appeal.id);

async function startDecision(request, env, idText) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  const database = db(env);
  const appeal = await database.prepare(
    "SELECT a.id, a.status, a.ban_id, a.case_id, c.public_id, c.status AS case_status FROM appeals a LEFT JOIN mod_cases c ON c.id = a.case_id WHERE a.id = ?",
  ).bind(Number(idText)).first();
  if (!appeal || (appeal.case_id !== null && !appeal.public_id)) fail(404, "appeal_not_found");
  if (appeal.status !== "pending") throw alreadyDecided();
  return { database, appeal, staffId: user.id, now: nowSeconds() };
}

async function deny(request, env, ctx, idText) {
  const { database, appeal, staffId, now } = await startDecision(request, env, idText);
  await settle(database, appeal, {
    status: "denied", staffId, now,
    meaning: [
      ...(appeal.case_id === null ? [] : [database.prepare(
        `INSERT INTO mod_case_events (case_id, actor_id, actor_kind, action, created_at) SELECT ?, ?, 'staff', 'appeal_deny', ? WHERE ${STILL_PENDING}`,
      ).bind(appeal.case_id, staffId, now, appeal.id)]),
      tellThem(database, appeal, DENIED, now),
    ],
  });
  return json({ denied: true, id: appeal.id });
}

async function approve(request, env, ctx, idText) {
  const { database, appeal, staffId, now } = await startDecision(request, env, idText);
  if (appeal.case_id === null) {
    await settle(database, appeal, {
      status: "approved", staffId, now,
      meaning: [
        database.prepare(`UPDATE bans SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL AND ${STILL_PENDING}`).bind(now, staffId, appeal.ban_id, appeal.id),
        database.prepare(`DELETE FROM banned_ips WHERE ban_id = ? AND ${STILL_PENDING}`).bind(appeal.ban_id, appeal.id),
        tellThem(database, appeal, APPROVED, now),
      ],
    });
    return json({ approved: true, id: appeal.id });
  }
  const answer = (skipped) => json({ approved: true, id: appeal.id, caseId: appeal.public_id, skipped });
  if (appeal.case_status === "overturned") {
    await settle(database, appeal, { status: "approved", staffId, now });
    return answer([]);
  }
  // Overturning the case settles its appeal too.
  const { skipped, restoredPosts } = await overturnCase(env, appeal.public_id, { staffId, reason: "Appeal approved", appealId: appeal.id });
  updateSearchIndex(env, request, ctx, restoredPosts);
  return answer(skipped);
}

export const handleAppealRoutes = routesFrom([
  { path: /^\/api\/appeals$/, POST: send },
  { path: /^\/api\/admin\/appeals$/, GET: queue },
  { path: /^\/api\/admin\/appeals\/(\d+)\/approve$/, POST: approve },
  { path: /^\/api\/admin\/appeals\/(\d+)\/deny$/, POST: deny },
]);
