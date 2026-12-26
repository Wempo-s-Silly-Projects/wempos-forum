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

// Member approval (Discourse-parity E3, module must-approve-users):
// Discourse's must_approve_users rebuilt for this forum (no Discourse code).
// While the module is on, a new sign-up gets a 'pending' row in the same
// batch as the account (api/session.ts) and createSession (api/core/auth.ts)
// refuses it a signed-in session. Staff see the queue here and approve or
// reject. Rejecting keeps the account and blocks sign-in; nothing is deleted
// except that member's sessions.
//
// Advisories this is built against:
//   - GHSA-p63q-jp48-h8xh / CVE-2022-21684 (an invited user was signed in
//     past approval) and GHSA-x7jh-mx5q-6f9q (SSO invites skipped approval;
//     staff invites were auto-approved): the hold sits in createSession, which
//     every sign-in path goes through, and invite codes don't skip it.
import { memberStatement, reverseStatements } from "./core/statements.ts";
import { optionalStatementReason } from "./statements.ts";
import { wroteRow } from "./core/write-result.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";

export const MEMBER_APPROVAL_ROUTE = "/api/admin/member-approvals";
export const APPROVAL_LIST_LIMIT = 100;
const DECISIONS = Object.freeze({ approve: "approved", reject: "rejected" } as const);
export type ApprovalDecision = keyof typeof DECISIONS;

interface ApprovalRow {
  user_id: number;
  username: string;
  created_at: number;
  decided_at: number | null;
}

export interface ApprovalEntry {
  id: number;
  username: string;
  createdAt: string;
  decidedAt: string | null;
}

const LIST_SQL =
  "SELECT a.user_id, u.username, a.created_at, a.decided_at FROM user_approvals a " +
  "JOIN users u ON u.id = a.user_id WHERE a.status = ? ORDER BY a.created_at, a.user_id LIMIT ?";

const isoOf = (seconds: number): string => new Date(Number(seconds) * 1000).toISOString();

const shape = (row: ApprovalRow): ApprovalEntry => ({
  id: Number(row.user_id),
  username: row.username,
  createdAt: isoOf(row.created_at),
  decidedAt: row.decided_at === null || row.decided_at === undefined ? null : isoOf(row.decided_at),
});

export const parseDecision = (value: string): ApprovalDecision | null =>
  Object.hasOwn(DECISIONS, value) ? (value as ApprovalDecision) : null;

async function listApprovals(request: Request, env: Env): Promise<Response> {
  await requireStaff(request, env, false);
  const [pending, rejected] = await Promise.all(["pending", "rejected"].map((status) =>
    forumDb(env).prepare(LIST_SQL).bind(status, APPROVAL_LIST_LIMIT).all<ApprovalRow>()));
  return json({
    pending: (pending?.results ?? []).map(shape),
    rejected: (rejected?.results ?? []).map(shape),
  });
}

// approve: from pending or rejected (staff can change their mind);
// reject: only from pending. Rejecting also ends any session the member
// still holds (one made while the module was off).
async function decide(request: Request, env: Env, userId: number, decision: ApprovalDecision): Promise<Response> {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "member-approvals:" + session.user.id);
  const told = await optionalStatementReason(request, env);
  const now = nowSeconds();
  const status = DECISIONS[decision];
  const from = decision === "approve" ? "status IN ('pending', 'rejected')" : "status = 'pending'";
  const statements = [
    forumDb(env).prepare(
      "UPDATE user_approvals SET status = ?, decided_by = ?, decided_at = ? WHERE user_id = ? AND " + from,
    ).bind(status, session.user.id, now, userId),
  ];
  if (decision === "approve") {
    statements.push(reverseStatements(forumDb(env), ["member_reject"], "account", userId, "lifted", now));
  } else {
    statements.push(memberStatement(forumDb(env), "member_reject", { userId, kind: "account", id: userId },
      { ...told, decidedBy: session.user.id, now }, { chained: true }), forumDb(env).prepare(
      "DELETE FROM sessions WHERE user_id = ? AND EXISTS " +
        "(SELECT 1 FROM user_approvals WHERE user_id = ? AND status = 'rejected')",
    ).bind(userId, userId));
  }
  const [changed] = await forumDb(env).batch(statements);
  if (!wroteRow(changed)) throw new HttpError(404, ERROR_CODES.not_found);
  return json({ ok: true, id: userId, status });
}

export async function handleMemberApprovalRoutes(
  request: Request, env: Env, _url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === MEMBER_APPROVAL_ROUTE) {
    if (method === "GET") return listApprovals(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  if (!path.startsWith(MEMBER_APPROVAL_ROUTE + "/")) return null;
  const match = path.match(/^\/api\/admin\/member-approvals\/([1-9]\d{0,14})\/([a-z]+)$/);
  const decision = match ? parseDecision(match[2] ?? "") : null;
  if (!match || !decision) throw new HttpError(404, ERROR_CODES.not_found);
  if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
  return decide(request, env, Number(match[1]), decision);
}
