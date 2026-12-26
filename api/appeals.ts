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

// Member appeals (v3.1, auto-mod appeals removed v4.2): the only appeal is a
// BAN appeal, decided on the desk. It comes from the ban screen, where there
// IS no session (banned accounts cannot sign in), so POST /api/appeals
// identifies the member by username + password instead. This leaks nothing
// the sign-in flow doesn't already reveal: failed sign-ins already surface
// the ban and its reason.
//
// Approving a ban appeal revokes the ban outright — the same statement as
// revoking by hand, so the read-time unhide semantics for the member's posts
// come for free. Appeal bodies run the word filter like every other stored
// member-written text.
import { BAN_SOURCES, reverseStatements } from "./core/statements.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, assertSameOrigin, requireStaff } from "./core/auth.ts";
import { overturnCase } from "./cases.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requiredText } from "./core/http.ts";
import { verifyPassword } from "./core/passwords.ts";
import { userByUsernameKey } from "./core/shapers.ts";
import { codeAnswer, verifyCodeAnswer } from "./twofa.ts";
import { revealTotpSecret } from "./core/totp-secret-box.ts";
// Timing-equalizer dummies for the username-or-password mismatch case,
// mirroring session.mjs's login flow (a missing account still pays the full
// PBKDF2 cost so response timing never reveals whether the name exists).
const DUMMY_SALT = "00000000000000000000000000000000";
const DUMMY_HASH = "0000000000000000000000000000000000000000000000000000000000000000";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
// Appeal outcomes are label-only notifications (no post to point at) — the
// shared builder in notifications.mjs (migration 0036 made the targets
// nullable; the local NULL-binding copy here 500'd every decision batch on
// the old NOT NULL target column, which was the reported "appeals no worky").
import { notifyStatement, notifyStatementIf } from "./notifications.ts";
import { wroteRow } from "./core/write-result.ts";

export const MAX_APPEAL_BODY_CHARS = 1000;
const APPEAL_QUEUE_LIMIT = 100;

type AppealRow = Readonly<Record<string, unknown>>;

async function decideAppeal(
  db: ForumDb, appeal: AppealRow, decision: string | undefined, moderatorId: number,
  env: Env, request: Request | null = null,
): Promise<Response> {
  const now = nowSeconds();
  if (appeal.kind === "case" && appeal.case_id !== null && appeal.case_id !== undefined) {
    return decideCaseAppeal(db, appeal, decision, moderatorId, env, request, now);
  }
  // Everything here only happens while the appeal still waits, and settling it
  // comes last. A second decision used to answer 409 and still lift the ban.
  const waiting = { sql: "EXISTS (SELECT 1 FROM appeals WHERE id = ? AND status = 'pending')", binds: [Number(appeal.id)] };
  const settle = (status: "approved" | "denied") => db.prepare(
    "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'",
  ).bind(status, now, moderatorId, appeal.id);
  if (decision === "deny") {
    const results = await db.batch([
      notifyStatementIf(db, Number(appeal.user_id), "Your appeal was reviewed and denied.", waiting),
      settle("denied"),
    ]);
    if (!wroteRow(results.at(-1))) throw new HttpError(409, "that appeal was already decided.");
    return json({ denied: true, id: appeal.id });
  }

  // Ban appeal: revoking the ban reuses the exact hand-unban semantics, so
  // un-banning auto-restores the member's hidden posts with no extra writes —
  // and clears the ban's IP rows, like a hand unban (v3.1).
  const results = await db.batch([
    db.prepare(
      `UPDATE bans SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL AND ${waiting.sql}`,
    ).bind(now, moderatorId, Number(appeal.ban_id), ...waiting.binds),
    // Only runs when the ban right above was lifted.
    reverseStatements(db, BAN_SOURCES, "account", Number(appeal.user_id), "appeal", now),
    db.prepare(`DELETE FROM banned_ips WHERE ban_id = ? AND ${waiting.sql}`).bind(Number(appeal.ban_id), ...waiting.binds),
    notifyStatementIf(db, Number(appeal.user_id), "Your ban appeal was approved. You can sign in again.", waiting),
    settle("approved"),
  ]);
  if (!wroteRow(results.at(-1))) throw new HttpError(409, "that appeal was already decided.");
  return json({ approved: true, id: appeal.id });
}

// Moderation v4: a case appeal is decided by a human; approving it IS the
// case overturn (only that case's effects revert, through the holds rules).
async function decideCaseAppeal(
  db: ForumDb, appeal: AppealRow, decision: string | undefined, moderatorId: number,
  env: Env, request: Request | null, now: number,
): Promise<Response> {
  const kase = await db.prepare("SELECT public_id, status FROM mod_cases WHERE id = ?").bind(Number(appeal.case_id)).first();
  if (!kase) throw new HttpError(404, "couldn't find that appeal.");
  if (appeal.status !== "pending") throw new HttpError(409, "that appeal was already decided.");
  // Approving is the overturn, and the overturn's own batch marks the appeal
  // approved, so the two commit together. Only a deny, or an approve on a
  // case that is already overturned, settles the appeal here.
  if (decision === "deny" || kase.status === "overturned") {
    const claimed = await db.prepare(
      "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'",
    ).bind(decision === "deny" ? "denied" : "approved", now, moderatorId, appeal.id).run();
    if (!wroteRow(claimed)) throw new HttpError(409, "that appeal was already decided.");
  }
  if (decision !== "deny" && kase.status === "overturned") {
    return json({ approved: true, id: appeal.id, caseId: kase.public_id, skipped: [] });
  }
  if (decision === "deny") {
    await db.batch([
      db.prepare(
        "INSERT INTO mod_case_events (case_id, actor_id, actor_kind, action, created_at) VALUES (?, ?, 'staff', 'appeal_deny', ?)",
      ).bind(Number(appeal.case_id), moderatorId, now),
      notifyStatement(db, Number(appeal.user_id), "Your appeal was reviewed and denied."),
    ]);
    return json({ denied: true, id: appeal.id });
  }
  const result = await overturnCase(env, kase.public_id, { actorId: moderatorId, reason: "Appeal approved", viaAppeal: appeal.id, request });
  return json({ approved: true, id: appeal.id, caseId: kase.public_id, skipped: result.skipped });
}

async function handleAppealAdminRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/appeals" && method === "GET") {
    await requireStaff(request, env, false);
    const result = await db.prepare(
      "SELECT a.id, a.user_id, a.kind, a.body, a.status, a.created_at, a.decided_at, " +
        "a.ban_id, u.username, " +
        "b.reason AS ban_reason, b.expires_at AS ban_expires_at, c.public_id AS case_public_id, c.outcome AS case_outcome " +
        "FROM appeals a " +
        "LEFT JOIN mod_cases c ON c.id = a.case_id " +
        "LEFT JOIN users u ON u.id = a.user_id " +
        "LEFT JOIN bans b ON b.id = a.ban_id " +
        "ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.created_at ASC LIMIT " + APPEAL_QUEUE_LIMIT,
    ).all();
    return json({
      appeals: (result.results || []).map((row) => ({
        id: Number(row.id),
        kind: row.kind,
        status: row.status,
        username: row.username || "removed",
        body: row.body,
        createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
        decidedAt: row.decided_at ? new Date(Number(row.decided_at) * 1000).toISOString() : null,
        // Appeals are ban appeals since the auto-mod removal (v4.2); legacy
        // auto-mod appeal rows were pruned by migration 0039.
        banReason: row.ban_reason,
        caseId: row.case_public_id || null,
        caseOutcome: row.case_outcome || null,
        banExpiresAt: row.ban_expires_at === null || row.ban_expires_at === undefined
          ? null
          : Number(row.ban_expires_at),
      })),
    });
  }

  const decisionMatch = path.match(/^\/api\/admin\/appeals\/([0-9]+)\/(approve|deny)$/);
  if (decisionMatch && method === "POST") {
    const session = await requireStaff(request, env);
    await assertNotBanned(env, session.user.id);
    const appealId = Number(decisionMatch[1]);
    if (!Number.isSafeInteger(appealId) || appealId < 1) {
      throw new HttpError(404, "couldn't find that appeal.");
    }
    const appeal = await db.prepare(
      "SELECT a.id, a.user_id, a.kind, a.status, a.ban_id, a.case_id " +
        "FROM appeals a WHERE a.id = ? LIMIT 1",
    ).bind(appealId).first();
    if (!appeal) throw new HttpError(404, "couldn't find that appeal.");
    return decideAppeal(db, appeal, decisionMatch[2], session.user.id, env, request);
  }
  return null;
}

// The ban-screen route: NO session (banned members cannot sign in). The
// username identifies the member, and the active-ban predicate is the same
// one every read path uses (revoked_at IS NULL and not yet expired).
async function handleBanAppealRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path !== "/api/appeals" || method !== "POST") return null;
  // No session exists for a banned member, so the CSRF token cannot ride one
  // — but the same-origin rule for state-changing requests still applies.
  assertSameOrigin(request);
  await rateLimit(request, env, "write");
  // Session-less route: no account actor exists yet, so both limits key by IP.
  await rateLimit(request, env, "appeal");
  const body = await readJson(request);
  const username = typeof body.username === "string" ? body.username.trim() : "";
  if (!username) throw new HttpError(400, "type the username of the banned account.");
  // Identity proof (review finding): username alone would let anyone file —
  // and via the one-appeal-per-ban rule LOCK OUT — an appeal in any banned
  // member's name. The password rides the same PBKDF2 path as login; the ban
  // screen already holds it from the failed sign-in, so the real member
  // types nothing extra. Verified BEFORE any ban lookup so an attacker never
  // learns whether an account is banned.
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 1 || password.length > 128) {
    throw new HttpError(400, "type the account's password to appeal.");
  }
  // The LOGIN counter for this account, checked BEFORE the password work: a
  // guess here and a guess at sign-in spend the same budget, so the appeal
  // form is no second password oracle (security audit 2026-12-17).
  await rateLimit(request, env, "login", "account:" + username.toLowerCase());
  const appealText = applyWordFilter(
    requiredText(body.body, "appeal", MAX_APPEAL_BODY_CHARS),
    filterWords(env),
  );
  const user = await userByUsernameKey(env, username.toLowerCase());
  const valid = await verifyPassword(
    password,
    user ? user.password_salt : DUMMY_SALT,
    user ? user.password_hash : DUMMY_HASH,
    env.PASSWORD_PEPPER,
    user ? user.password_version : 1,
  );
  const wrong = new HttpError(401, "that username or password isn't right.");
  if (!user || !valid) throw wrong;
  const now = nowSeconds();
  const ban = await db.prepare(
    "SELECT id, case_id FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
      "AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1",
  ).bind(user.id, now).first();
  // No active ban answers exactly like a wrong password, so this route can't
  // tell a right password from a wrong one.
  if (!ban) throw wrong;
  // Two-factor, as at sign-in: a 2FA account also proves the second factor
  // (authenticator code or an unburned backup code) before its one appeal.
  const totp = await db.prepare(
    "SELECT u.totp_secret, a.algorithm FROM users u LEFT JOIN totp_algorithms a ON a.user_id = u.id " +
      "WHERE u.id = ? AND u.totp_enabled = 1 AND u.totp_secret IS NOT NULL LIMIT 1",
  ).bind(user.id).first();
  if (totp) {
    const code = codeAnswer(body.code);
    const needCode = "type the 6-digit code from your authenticator app, or a backup code.";
    if (!code) throw new HttpError(401, needCode, {}, { error: needCode, totpRequired: true });
    const liveSecret = (await revealTotpSecret(env, user.id, "totp_secret", totp.totp_secret)).secret;
    if (!(await verifyCodeAnswer(db, user.id, liveSecret, code, totp.algorithm))) {
      throw new HttpError(401, "that code isn't right, so nothing was changed.", {}, {
        error: "that code isn't right, so nothing was changed.", totpRequired: true,
      });
    }
  }
  // One appeal per ban, and one per case: a case amended away from a ban and
  // back has a new ban row but is still the same case.
  const existing = await db.prepare(
    "SELECT id, status FROM appeals WHERE user_id = ? AND (ban_id = ? OR (case_id IS NOT NULL AND case_id = ?)) LIMIT 1",
  ).bind(user.id, ban.id, ban.case_id ?? null).first();
  if (existing) {
    throw new HttpError(409, existing.status === "pending"
      ? "An appeal for this ban is already waiting for review."
      : "This ban was already appealed and reviewed.");
  }
  // Moderation v4: a case-linked ban is appealed as its case (kind 'case').
  const caseId = ban.case_id === null || ban.case_id === undefined ? null : Number(ban.case_id);
  const result = await db.prepare(
    "INSERT INTO appeals (user_id, action_id, ban_id, case_id, kind, body, status, created_at) " +
      "VALUES (?, NULL, ?, ?, ?, ?, 'pending', ?)",
  ).bind(user.id, ban.id, caseId, caseId === null ? "ban" : "case", appealText, now).run();
  return json({ appeal: { id: Number(result.meta?.last_row_id), status: "pending" } }, 201);
}

export async function handleAppealRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const banAppeal = await handleBanAppealRoute(request, env, url, path, method);
  if (banAppeal) return banAppeal;
  const admin = await handleAppealAdminRoutes(request, env, url, path, method);
  if (admin) return admin;
  return null;
}
