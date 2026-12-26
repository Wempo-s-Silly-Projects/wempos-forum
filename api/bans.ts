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

// v4.0 plan 3, Task 3: the "who bans" module — active ban list, ban
// create/revoke (timed-ban durations, opt-in IP bans), and the ban mutation
// route. Moved verbatim from api/moderation.ts (see the plan-3 rulings: the
// moderation seam is "who bans vs who reviews vs who manages roles"). The
// composer re-exports createUserBan — worker.ts imports it from moderation
// .mjs and that surface does not change.
import { BAN_SOURCES, banRestriction, memberStatement, reverseStatements, type StatementInput } from "./core/statements.ts";
import { readStatementReason } from "./statements.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { UNBAN_ACTIVE_UPDATE_SQL } from "../constants.ts";
import { overturnCase } from "./cases.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, readJson, requiredText } from "./core/http.ts";
import { publicRole } from "./core/roles.ts";
import { wroteRow } from "./core/write-result.ts";

async function handleBanListRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/bans" && method === "GET") {
    await requireStaff(request, env, false);
    const result = await db.prepare(
      "SELECT b.id, b.user_id, b.reason, b.expires_at, u.username " +
        "FROM bans b JOIN users u ON u.id = b.user_id " +
        "WHERE b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ?) " +
        "ORDER BY b.created_at DESC LIMIT 200",
    ).bind(nowSeconds()).all();
    return json({
      bans: (result.results || []).map((row) => ({
        id: Number(row.id),
        user: { id: Number(row.user_id), username: row.username },
        reason: row.reason,
        expiresAt: row.expires_at ? new Date(Number(row.expires_at) * 1000).toISOString() : null,
      })),
    });
  }
  return null;
}

// The ban core (v5.18 extraction, body unchanged): expire stale timed bans,
// insert the new ban unless one is active (409), drop the member's sessions,
// and — opt-in — copy known network hashes to banned_ips. Shared by the mod
// ban route (createUserBan) and AutoMod (api/automod.ts, modId null), so a
// mod's normal unban reverses either. Returns the new ban id.
export interface UserBanInput {
  readonly targetId: number;
  readonly modId: number | null;
  readonly reason: string;
  readonly expiresAt: number | null;
  readonly ipBan?: boolean;
  readonly told?: Pick<StatementInput, "rule" | "law">;
}

export async function applyUserBan(
  db: ForumDb, { targetId, modId, reason, expiresAt, ipBan = false, told = {} }: UserBanInput,
): Promise<number> {
  const now = nowSeconds();
  const results = await db.batch([
    db.prepare(
      "UPDATE bans SET revoked_at = ?, revoked_by = ?, revocation_reason = 'Expired automatically' " +
        "WHERE user_id = ? AND revoked_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ?",
    ).bind(now, modId, targetId, now),
    db.prepare(
      "INSERT INTO bans (user_id, reason, created_at, created_by, expires_at) " +
        "SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (" +
        "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?))",
    ).bind(targetId, reason, now, modId, expiresAt, targetId, now),
    memberStatement(db, "ban", { userId: targetId, kind: "account", id: targetId }, {
      ...told, explanation: reason, decidedBy: modId, endsAt: expiresAt, restriction: banRestriction(expiresAt), now,
    }, { chained: true }),
    db.prepare(
      "DELETE FROM sessions WHERE user_id = ? AND EXISTS (" +
        "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?))",
    ).bind(targetId, targetId, now),
  ]);
  if (!wroteRow(results[1])) {
    throw new HttpError(409, "this member is already banned.");
  }
  // IP bans (v3.1, opt-in per ban form): copy the member's KNOWN network
  // hashes to banned_ips so sign-in and registration from them is refused.
  // Best-effort and additive — an unbanning mod removes the ban's rows.
  if (ipBan) {
    const banId = Number(results[1]?.meta?.last_row_id);
    if (Number.isSafeInteger(banId) && banId > 0) {
      await db.batch([
        db.prepare(
          "INSERT OR IGNORE INTO banned_ips (ip_hash, ban_id, created_at) " +
            "SELECT ip_hash, ?, ? FROM known_ips WHERE user_id = ?",
        ).bind(banId, now, targetId),
      ]);
    }
  }
  return Number(results[1]?.meta?.last_row_id);
}

export async function createUserBan(
  db: ForumDb, targetId: number, modId: number, request: Request, env: Env, actorRole = "admin",
): Promise<Response> {
  const body = await readJson(request);
  const reason = applyWordFilter(requiredText(body.reason, "ban reason", 500), filterWords(env));
  const now = nowSeconds();
  // Timed bans (v3.0.2): every read path (the ban screen's reactivation
  // countdown, the visibility filters, the auto-expire sweep above) already
  // honored expires_at — but the write path never accepted one, so all bans
  // were permanent regardless of intent. An optional expiresAt (epoch
  // seconds) now rides the body: absent/null = permanent; anything else
  // must be a safe integer more than a minute and less than a year out
  // (the 60-second floor absorbs client clock skew).
  let expiresAt: number | null = null;
  if (body.expiresAt !== undefined && body.expiresAt !== null && body.expiresAt !== "") {
    const candidate = Number(body.expiresAt);
    if (!Number.isSafeInteger(candidate) || candidate <= now + 60 ||
        candidate > now + 366 * 86400) {
      throw new HttpError(400, "the ban has to end between a minute and a year from now.");
    }
    expiresAt = candidate;
  }
  const ipBan = body.ipBan === true || body.ipBan === "true";
  // IP bans stay owner-only, as on the case route (api/cases.ts).
  if (ipBan && actorRole !== "owner") throw new HttpError(403, "only the owner can do that.");
  const { rule = null, law = null } = readStatementReason(body, env);
  await applyUserBan(db, { targetId, modId, reason, expiresAt, ipBan, told: { rule, law } });
  return json({ ok: true, expiresAt }, 201);
}

async function revokeUserBan(db: ForumDb, targetId: number, modId: number, request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const reason = applyWordFilter(requiredText(body.reason, "unban reason", 500), filterWords(env));
  const active = await db.prepare(
    "SELECT id, case_id FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
      "AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT 1",
  ).bind(targetId, nowSeconds()).first();
  if (!active) throw new HttpError(404, "this member doesn't have an active ban.");
  // Moderation v4: Unban on a case-linked ban goes through the case overturn,
  // so case and ban row never drift (and only that case's effects revert).
  if (active.case_id !== null && active.case_id !== undefined) {
    const kase = await db.prepare("SELECT public_id FROM mod_cases WHERE id = ?").bind(Number(active.case_id)).first();
    if (kase) {
      await overturnCase(env, kase.public_id, { actorId: modId, reason, request });
      return json({ ok: true, caseId: kase.public_id });
    }
  }
  const now = nowSeconds();
  const [result] = await db.batch([
    db.prepare(UNBAN_ACTIVE_UPDATE_SQL).bind(now, modId, reason, Number(active.id), targetId, now),
    reverseStatements(db, BAN_SOURCES, "account", targetId, "lifted", now),
  ]);
  if (!wroteRow(result)) {
    throw new HttpError(409, "another admin already lifted this ban.");
  }
  // IP bans (v3.1): unban restores network access too — but only the rows THIS
  // ban added (another active ban's rows keep their teeth).
  await db.batch([
    db.prepare("DELETE FROM banned_ips WHERE ban_id = ?").bind(Number(active.id)),
  ]);
  return json({ ok: true });
}

async function handleBanMutationRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/admin\/users\/([0-9]+)\/bans$/);
  if (!match || (method !== "POST" && method !== "DELETE")) return null;

  const session = await requireStaff(request, env);
  const targetId = Number(match[1]);
  if (!Number.isSafeInteger(targetId) || targetId < 1) throw new HttpError(404, "couldn't find that member.");
  const db = forumDb(env);
  const target = await db.prepare(
    "SELECT id, role FROM users WHERE id = ? LIMIT 1",
  ).bind(targetId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  // Raw row → public vocabulary via publicRole (v3.1 rename).
  if (publicRole(String(target.role ?? "")) === "owner" || targetId === session.user.id) {
    throw new HttpError(403, "owner accounts can't be banned here.");
  }
  // Like the case route: an admin is demoted before they can be banned.
  if (method === "POST" && publicRole(String(target.role ?? "")) === "admin") {
    throw new HttpError(403, "admins and the owner can't be the target of a case. demote them first.");
  }
  if (method === "POST") return createUserBan(db, targetId, session.user.id, request, env, session.user.role);
  return revokeUserBan(db, targetId, session.user.id, request, env);
}

export {
  handleBanListRoute,
  handleBanMutationRoute,
  revokeUserBan,
};
