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

// v4.0 plan 3, Task 5: the "who manages roles" module — promote/demote
// (owner-only gate) and the member search that feeds the desk's unban flow.
// Moved verbatim from api/moderation.ts.
import { forumDb } from "./core/forum-db.ts";
import { AUTH_EPOCH_BUMP_SQL } from "./core/auth-epoch.ts";
import { requireAdmin, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, readJson } from "./core/http.ts";
import { publicRole, ROLE_ADMIN_DB, ROLE_MEMBER_DB } from "./core/roles.ts";
import { accountDeletionStatements } from "./profiles.ts";
import { wroteRow } from "./core/write-result.ts";

// Promotion is strictly an admin operation. Role transitions carry a
// role guard in the UPDATE itself (changes-checked), and admins are
// refused up front — including self-demotion — so 'owner' is unreachable from
// here. Sessions are not invalidated: readSession reads the role at request
// time, so demotion applies on the target's next request.
const ROLE_CHANGE_ADMIN_403 = "Owner accounts cannot be modified here.";
const ROLE_UNCHANGED_409 = "That member already has this role.";

async function handleRoleChangeRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/admin\/users\/([0-9]+)\/(promote|demote)$/);
  if (!match || method !== "POST") return null;

  await requireAdmin(request, env);
  const targetId = Number(match[1]);
  if (!Number.isSafeInteger(targetId) || targetId < 1) {
    throw new HttpError(404, "couldn't find that member.");
  }
  // Body is validated (reason optional, not stored) but otherwise ignored.
  const body = await readJson(request);
  if (body.reason !== undefined &&
      (typeof body.reason !== "string" || body.reason.length > 500)) {
    throw new HttpError(400, "type a valid reason.");
  }
  const db = forumDb(env);
  const target = await db.prepare(
    "SELECT id, role FROM users WHERE id = ? LIMIT 1",
  ).bind(targetId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  // Two vocabularies (v3.1 rename): the WHERE guard binds the STORED value
  // the row actually carries; every comparison below runs in the public
  // vocabulary after publicRole maps it.
  const storedRole = target.role;
  const currentRole = publicRole(String(storedRole ?? ""));
  if (currentRole === "owner") throw new HttpError(403, ROLE_CHANGE_ADMIN_403);

  if (match[2] === "promote") {
    if (currentRole !== "member") throw new HttpError(409, ROLE_UNCHANGED_409);
  } else if (currentRole !== "admin") {
    throw new HttpError(409, ROLE_UNCHANGED_409);
  }

  const nextRole = match[2] === "promote" ? ROLE_ADMIN_DB : ROLE_MEMBER_DB;
  // The epoch moves in the same statement, so Wempo Accounts, the blog and
  // the chat drop a session that still carries the old role (0133).
  const result = await db.prepare(
    "UPDATE users SET role = ?, " + AUTH_EPOCH_BUMP_SQL + " WHERE id = ? AND role = ?",
  ).bind(nextRole, targetId, storedRole).run();
  if (!wroteRow(result)) {
    // The role changed between the read and the write; report the stale-role
    // conflict rather than pretending the promotion happened.
    throw new HttpError(409, ROLE_UNCHANGED_409);
  }
  return json({ ok: true, role: publicRole(nextRole) });
}
// Full erase (2026-12-20, COPPA): owner-only. For a parent's deletion request,
// or an account found to belong to someone under the minimum age. It removes
// everything a self-delete removes (same atomic batch) and ALSO the private
// deleted-posts archive rows the member wrote, which a normal delete keeps.
// Other members' replies that the cascade takes are still archived as usual.
// The route name stays neutral and nothing records why: an erase must not
// leave a note saying the person was a child.
const ERASE_CONFIRM_400 = "type the member's username exactly to erase the account.";

async function handleEraseAccountRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/admin\/users\/([0-9]+)\/erase$/);
  if (!match || method !== "POST") return null;
  const session = await requireAdmin(request, env);
  const targetId = Number(match[1]);
  if (!Number.isSafeInteger(targetId) || targetId < 1) {
    throw new HttpError(404, "couldn't find that member.");
  }
  const body = await readJson(request);
  const db = forumDb(env);
  const target = await db.prepare(
    "SELECT id, username, role FROM users WHERE id = ? LIMIT 1",
  ).bind(targetId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  if (publicRole(String(target.role ?? "")) === "owner" || Number(target.id) === Number(session.user.id)) {
    throw new HttpError(403, ROLE_CHANGE_ADMIN_403);
  }
  if (typeof body.confirm !== "string" || body.confirm.trim() !== String(target.username)) {
    throw new HttpError(400, ERASE_CONFIRM_400);
  }
  const statements = [
    ...accountDeletionStatements(db, targetId, {
      archiveReason: "account-delete", deletedAt: nowSeconds(),
      deletedByUserId: Number(session.user.id), deletedByName: session.user.username,
    }),
    // After the archive copy above, so the member's own rows (old and new)
    // all go; other members' cascaded replies stay archived.
    db.prepare("DELETE FROM post_archive WHERE author_id = ?").bind(targetId),
  ];
  const results = await db.batch(statements);
  // The users DELETE is second to last; it must change exactly one row.
  if (!wroteRow(results[results.length - 2])) {
    throw new HttpError(404, "couldn't find that member.");
  }
  return json({ erased: true });
}

// Member search (v3.1, Pone's ask — "make it easy to find players and unban
// them"): staff-only username lookup with the active-ban state attached, so
// an unban is one search + one button away.
async function handleMemberSearchRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/admin/users/search" || method !== "GET") return null;
  await requireStaff(request, env, false);
  const query = String(url.searchParams.get("q") || "").trim().toLowerCase();
  if (!query) return json({ members: [] });
  const pattern = "%" + query.replace(/[\\%_]/g, (character) => "\\" + character) + "%";
  const result = await forumDb(env).prepare(
    "SELECT u.id, u.username, u.role, " +
      "(SELECT b.reason FROM bans b WHERE b.user_id = u.id AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > ?) ORDER BY b.id DESC LIMIT 1) AS ban_reason, " +
      "(SELECT b.expires_at FROM bans b WHERE b.user_id = u.id AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > ?) ORDER BY b.id DESC LIMIT 1) AS ban_expires_at " +
      "FROM users u WHERE u.username_key LIKE ? ESCAPE '\\' ORDER BY u.id ASC LIMIT 20",
  ).bind(nowSeconds(), nowSeconds(), pattern).all();
  return json({
    members: (result.results || []).map((row) => ({
      id: Number(row.id),
      username: row.username,
      role: publicRole(String(row.role ?? "")),
      banned: Boolean(row.ban_reason),
      banReason: row.ban_reason || null,
      banExpiresAt: row.ban_expires_at === null || row.ban_expires_at === undefined
        ? null
        : Number(row.ban_expires_at),
    })),
  });
}

export {
  ERASE_CONFIRM_400,
  ROLE_CHANGE_ADMIN_403,
  ROLE_UNCHANGED_409,
  handleEraseAccountRoute,
  handleMemberSearchRoute,
  handleRoleChangeRoute,
};
