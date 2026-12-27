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

// Silencing a member for a while (module user-silence): they can still read,
// react and follow, but not post or change what others read on their profile. assertNotSilenced in core/auth.js is what
// stops them. It tells them until when, not why.
//
//   GET    /api/admin/silence            who is silenced right now
//   POST   /api/admin/silence            { username, hours, reason }
//   DELETE /api/admin/silence/:userId
//
// Not for admins or the owner. Each one, and each lift, is in mod_staff_events.
import { requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { ROLE_MEMBER_DB } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { userByUsernameKey } from "./core/shapers.js";
import { startStaffWrite } from "./core/writers.js";

const MAX_HOURS = 366 * 24;
const MAX_REASON = 500;
const LIST_LIMIT = 100;

async function list(request, env) {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const silences = await rows(db(env).prepare(
    "SELECT s.user_id, s.reason, s.created_at, s.expires_at, u.username, c.username AS by_name FROM user_silences s JOIN users u ON u.id = s.user_id " +
      `LEFT JOIN users c ON c.id = s.created_by WHERE s.revoked_at IS NULL AND s.expires_at > ? ORDER BY s.expires_at DESC LIMIT ${LIST_LIMIT}`,
  ).bind(nowSeconds()));
  return json({
    silences: silences.map((row) => ({
      userId: Number(row.user_id), username: row.username, reason: row.reason, by: row.by_name || null,
      createdAt: isoTime(row.created_at), expiresAt: isoTime(row.expires_at),
    })),
    maxHours: MAX_HOURS,
  });
}

async function silence(request, env) {
  const staff = await startStaffWrite(request, env, "silence:");
  const body = await readJson(request);
  const { hours } = body;
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) throw new HttpError(400, `pick a length between 1 and ${MAX_HOURS} hours.`);
  const reason = typeof body.reason === "string" ? body.reason.normalize("NFC").trim() : "";
  if (!reason || reason.length > MAX_REASON) throw new HttpError(400, `give a reason, up to ${MAX_REASON} characters.`);
  const name = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const target = (name && await userByUsernameKey(env, name)) || fail(404, "member_not_found");
  const userId = Number(target.id);
  if (target.role !== ROLE_MEMBER_DB) throw new HttpError(403, "admins and the owner can't be silenced.");
  const now = nowSeconds();
  const expiresAt = now + hours * 3600;
  const database = db(env);
  const [silenced] = await database.batch([
    database.prepare(
      "INSERT INTO user_silences (user_id, reason, created_by, created_at, expires_at) SELECT ?, ?, ?, ?, ? " +
        "WHERE NOT EXISTS (SELECT 1 FROM user_silences WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?)",
    ).bind(userId, reason, staff.id, now, expiresAt, userId, now),
    database.prepare("INSERT INTO mod_staff_events (actor_id, action, reason, after_json, created_at) SELECT ?, 'silence', ?, ?, ? WHERE changes() = 1")
      .bind(staff.id, reason, JSON.stringify({ userId, hours, expiresAt }), now),
  ]);
  if (!wroteRow(silenced)) throw new HttpError(409, "that member is already silenced. lift it first to change it.");
  return json({ ok: true, userId, expiresAt: isoTime(expiresAt) }, 201);
}

async function lift(request, env, ctx, idText) {
  const staff = await startStaffWrite(request, env, "silence:");
  const userId = Number(idText);
  const now = nowSeconds();
  const database = db(env);
  const [lifted] = await database.batch([
    database.prepare("UPDATE user_silences SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?").bind(now, staff.id, userId, now),
    database.prepare("INSERT INTO mod_staff_events (actor_id, action, before_json, created_at) SELECT ?, 'unsilence', ?, ? WHERE changes() > 0")
      .bind(staff.id, JSON.stringify({ userId }), now),
  ]);
  if (!wroteRow(lifted)) throw new HttpError(404, "that member isn't silenced.");
  return json({ ok: true });
}

const NOT_HERE = "that doesn't work here.";

export const handleSilenceRoutes = routesFrom([
  { path: /^\/api\/admin\/silence$/, GET: list, POST: silence, strict: NOT_HERE },
  { path: /^\/api\/admin\/silence\/(\d{1,12})$/, DELETE: lift, strict: NOT_HERE },
]);
