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

// Reporting a member's profile (bio, flair, banner, theme) and the admins'
// queue for those reports, oldest first.
import { assertNotBanned, requireStaff, requireUser } from "./core/auth.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson, requiredText } from "./core/http.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { callAboutProfileReport } from "./webhook-calls.js";

const QUEUE_LIMIT = 100;

async function reportProfile(request, env, ctx, profileUserId) {
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "report", String(session.user.id));
  if (!Number.isSafeInteger(profileUserId) || profileUserId < 1 || profileUserId === Number(session.user.id)) {
    throw new HttpError(400, "you can't report that profile.");
  }
  const target = await db(env).prepare("SELECT id FROM users WHERE id = ? LIMIT 1").bind(profileUserId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  const reason = applyWordFilter(requiredText((await readJson(request)).reason, "report", 500), filterWords(env));
  const saved = await db(env).prepare(
    "INSERT INTO profile_reports (profile_user_id, reporter_id, reason, status, created_at) VALUES (?, ?, ?, 'open', ?) RETURNING id",
  ).bind(profileUserId, session.user.id, reason, nowSeconds()).first();
  callAboutProfileReport(env, request, ctx, saved.id);
  return json({ id: Number(saved.id) }, 201);
}

async function listProfileReports(request, env) {
  await requireStaff(request, env, false);
  const { results } = await db(env).prepare(
    "SELECT pr.id, pr.profile_user_id, pr.reason, pr.created_at, u.username AS profile_username, r.username AS reporter " +
      "FROM profile_reports pr JOIN users u ON u.id = pr.profile_user_id JOIN users r ON r.id = pr.reporter_id " +
      `WHERE pr.status = 'open' ORDER BY pr.created_at ASC LIMIT ${QUEUE_LIMIT}`,
  ).bind().all();
  return json({
    profileReports: (results || []).map((row) => ({
      id: Number(row.id),
      profileUserId: Number(row.profile_user_id),
      profileUsername: row.profile_username,
      reporter: row.reporter,
      reason: row.reason,
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
  });
}

async function resolveProfileReport(request, env, reportId) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  const resolved = await db(env).prepare("UPDATE profile_reports SET status = 'resolved', resolved_at = ? WHERE id = ? AND status = 'open'")
    .bind(nowSeconds(), reportId).run();
  if (!wroteRow(resolved)) throw new HttpError(404, "couldn't find that.");
  return json({ resolved: true, id: reportId });
}

/** POST /api/users/:id/reports, GET /api/admin/profile-reports, POST /api/admin/profile-reports/:id/resolve. */
export function handleProfileReportRoutes(request, env, url, path, method, ctx) {
  if (path === "/api/admin/profile-reports" && method === "GET") return listProfileReports(request, env);
  if (method !== "POST") return null;
  const report = path.match(/^\/api\/users\/([0-9]+)\/reports$/);
  if (report) return reportProfile(request, env, ctx, Number(report[1]));
  const resolve = path.match(/^\/api\/admin\/profile-reports\/([0-9]+)\/resolve$/);
  return resolve ? resolveProfileReport(request, env, Number(resolve[1])) : null;
}
