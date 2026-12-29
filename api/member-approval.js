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

// Letting new members in by hand (module "must-approve-users").
//
//   GET  /api/admin/member-approvals               { pending, rejected }, 100 of each, oldest first
//   POST /api/admin/member-approvals/:id/approve   also takes back a rejection
//   POST /api/admin/member-approvals/:id/reject    only somebody who's still waiting
//
// While the module is on, session.js makes the 'pending' row together with the
// account, and createSession (core/auth.js) won't sign that account in. Every
// way to sign in goes through there, and an invite code doesn't skip it. A
// rejected account stays, signed out; nothing is deleted but its sessions.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { fail, json, rateLimit } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const LIST_LIMIT = 100;

async function withStatus(env, status) {
  const found = await rows(db(env).prepare(
    "SELECT a.user_id, u.username, a.created_at, a.decided_at FROM user_approvals a JOIN users u ON u.id = a.user_id " +
      `WHERE a.status = ? ORDER BY a.created_at, a.user_id LIMIT ${LIST_LIMIT}`,
  ).bind(status));
  return found.map((row) => ({
    id: Number(row.user_id), username: row.username, createdAt: isoTime(row.created_at), decidedAt: isoTime(row.decided_at),
  }));
}

async function list(request, env) {
  await requireStaff(request, env, false);
  const [pending, rejected] = await Promise.all([withStatus(env, "pending"), withStatus(env, "rejected")]);
  return json({ pending, rejected });
}

const decide = (status, from, alsoRun = () => []) => async (request, env, ctx, idText) => {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", "member-approvals:" + user.id);
  const id = Number(idText);
  const [decided] = await db(env).batch([
    db(env).prepare(`UPDATE user_approvals SET status = ?, decided_by = ?, decided_at = ? WHERE user_id = ? AND status IN (${from})`)
      .bind(status, user.id, nowSeconds(), id),
    ...alsoRun(env, id),
  ]);
  if (!wroteRow(decided)) fail(404, "not_found");
  return json({ ok: true, id, status });
};

// They can still have a session from before the module was switched on.
const signOut = (env, id) => [
  db(env).prepare("DELETE FROM sessions WHERE user_id = ?1 AND EXISTS (SELECT 1 FROM user_approvals WHERE user_id = ?1 AND status = 'rejected')").bind(id),
];

const unknown = () => fail(404, "not_found");

export const handleMemberApprovalRoutes = routesFrom([
  { path: /^\/api\/admin\/member-approvals$/, strict: true, GET: list },
  { path: /^\/api\/admin\/member-approvals\/([1-9]\d{0,14})\/approve$/, strict: true, POST: decide("approved", "'pending', 'rejected'") },
  { path: /^\/api\/admin\/member-approvals\/([1-9]\d{0,14})\/reject$/, strict: true, POST: decide("rejected", "'pending'", signOut) },
  { path: /^\/api\/admin\/member-approvals\//, GET: unknown, HEAD: unknown, POST: unknown, PUT: unknown, PATCH: unknown, DELETE: unknown },
]);
