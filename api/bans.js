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

// Banning a member by hand, without a case.
//
//   GET    /api/admin/bans                the newest 200 that count right now
//   POST   /api/admin/users/:id/bans      { reason, expiresAt?, ipBan? }  no expiresAt: for good
//   DELETE /api/admin/users/:id/bans      { reason }
//
// A ban that came with a case is lifted by overturning that case, so the two
// always agree.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { activeBan, banStatements, liftBanStatements } from "./core/bans.js";
import { overturnCase } from "./core/case-store.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson, requiredText } from "./core/http.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { updateSearchIndex } from "./search-index.js";

const MAX_REASON = 500;
const LIST_LIMIT = 200;
const SHORTEST_SECONDS = 60;
const LONGEST_SECONDS = 366 * 24 * 60 * 60;

async function list(request, env) {
  await requireStaff(request, env, false);
  const bans = await rows(db(env).prepare(
    "SELECT b.id, b.user_id, b.reason, b.expires_at, u.username FROM bans b JOIN users u ON u.id = b.user_id WHERE b.revoked_at IS NULL " +
      `AND (b.expires_at IS NULL OR b.expires_at > ?) ORDER BY b.created_at DESC LIMIT ${LIST_LIMIT}`,
  ).bind(nowSeconds()));
  return json({
    bans: bans.map((row) => ({
      id: Number(row.id), user: { id: Number(row.user_id), username: row.username }, reason: row.reason, expiresAt: isoTime(row.expires_at),
    })),
  });
}

async function startOn(request, env, idText) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  const target = await db(env).prepare("SELECT id, role FROM users WHERE id = ?").bind(Number(idText)).first();
  if (!target) fail(404, "member_not_found");
  if (target.role === ROLE_OWNER_DB || Number(target.id) === user.id) throw new HttpError(403, "owner accounts can't be banned here.");
  return { staff: user, target: { id: Number(target.id), role: target.role } };
}

const reasonIn = (env, body, name) => applyWordFilter(requiredText(body.reason, name, MAX_REASON), filterWords(env));

function endOf(value, now) {
  if (value === undefined || value === null || value === "") return null;
  const end = Number(value);
  if (!Number.isSafeInteger(end) || end <= now + SHORTEST_SECONDS || end > now + LONGEST_SECONDS) {
    throw new HttpError(400, "the ban has to end between a minute and a year from now.");
  }
  return end;
}

async function ban(request, env, ctx, idText) {
  const { staff, target } = await startOn(request, env, idText);
  if (target.role === ROLE_ADMIN_DB) throw new HttpError(403, "admins and the owner can't be the target of a case. demote them first.");
  const body = await readJson(request);
  const reason = reasonIn(env, body, "ban reason");
  const now = nowSeconds();
  const expiresAt = endOf(body.expiresAt, now);
  const networks = body.ipBan === true || body.ipBan === "true";
  if (networks && staff.role !== "owner") throw new HttpError(403, "only the owner can do that.");
  const [, banned] = await db(env).batch(banStatements(db(env), { userId: target.id, staffId: staff.id, reason, expiresAt, networks }, now));
  if (!wroteRow(banned)) throw new HttpError(409, "this member is already banned.");
  return json({ ok: true, expiresAt }, 201);
}

async function unban(request, env, ctx, idText) {
  const { staff, target } = await startOn(request, env, idText);
  const reason = reasonIn(env, await readJson(request), "unban reason");
  const database = db(env);
  const current = await activeBan(database, target.id);
  if (!current) throw new HttpError(404, "this member doesn't have an active ban.");
  const kase = current.case_id === null ? null : await database.prepare("SELECT public_id FROM mod_cases WHERE id = ?").bind(current.case_id).first();
  if (kase) {
    const { restoredPosts } = await overturnCase(env, kase.public_id, { staffId: staff.id, reason });
    updateSearchIndex(env, request, ctx, restoredPosts);
    return json({ ok: true, caseId: kase.public_id });
  }
  const [lifted] = await database.batch(liftBanStatements(database, { banId: current.id, staffId: staff.id, reason }, nowSeconds()));
  if (!wroteRow(lifted)) throw new HttpError(409, "another admin already lifted this ban.");
  return json({ ok: true });
}

export const handleBanRoutes = routesFrom([
  { path: /^\/api\/admin\/bans$/, GET: list },
  { path: /^\/api\/admin\/users\/(\d+)\/bans$/, POST: ban, DELETE: unban },
]);
