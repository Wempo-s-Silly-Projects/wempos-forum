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

// "Report this conversation". Staff can look into a private chat only after
// one of the two in it reported it.
//   POST /api/dm/threads/:id/reports {reason}
//   GET  /api/admin/dm-reports                the open ones, oldest first
//   POST /api/admin/dm-reports/:id/resolve
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { findThread } from "./core/conversations.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson, requiredText } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { startMemberWrite, startStaffWrite } from "./core/writers.js";

const MAX_REASON_CHARS = 500;
const MAX_LISTED = 100;

async function report(request, env, ctx, id) {
  const user = await startMemberWrite(request, env, "", "report");
  const thread = (await findThread(env, id, user.id)) ?? fail(403, "conversation_unavailable");
  const { reason } = await readJson(request);
  const text = applyWordFilter(requiredText(reason, "report reason", MAX_REASON_CHARS), filterWords(env));
  const added = await db(env).prepare(
    "INSERT OR IGNORE INTO dm_reports (thread_id, reporter_id, reason, status, created_at) VALUES (?, ?, ?, 'open', ?)",
  ).bind(thread.id, user.id, text, nowSeconds()).run();
  if (!wroteRow(added)) throw new HttpError(409, "you already have an open report on this conversation.");
  return json({ ok: true }, 201);
}

async function openReports(request, env) {
  const { user } = await requireStaff(request, env, false);
  await assertNotBanned(env, user.id);
  const found = await rows(db(env).prepare(
    `SELECT r.id, r.thread_id, r.reason, r.created_at, reporter.username AS reporter, other.username AS other
     FROM dm_reports r JOIN dm_threads t ON t.id = r.thread_id JOIN users reporter ON reporter.id = r.reporter_id
       JOIN users other ON other.id = CASE WHEN t.user_a = r.reporter_id THEN t.user_b ELSE t.user_a END
     WHERE r.status = 'open' ORDER BY r.created_at, r.id LIMIT ${MAX_LISTED}`,
  ));
  return json({
    dmReports: found.map((row) => ({
      id: Number(row.id), threadId: Number(row.thread_id), reporter: row.reporter, other: row.other, reason: row.reason,
      createdAt: isoTime(row.created_at),
    })),
  });
}

async function resolve(request, env, ctx, id) {
  await startStaffWrite(request, env, "");
  const resolved = await db(env).prepare("UPDATE dm_reports SET status = 'resolved', resolved_at = ? WHERE id = ? AND status = 'open'")
    .bind(nowSeconds(), Number(id)).run();
  if (!wroteRow(resolved)) throw new HttpError(404, "couldn't find that open report.");
  return json({ ok: true });
}

export const handleDmReportRoutes = routesFrom([
  { path: /^\/api\/dm\/threads\/([0-9]{1,15})\/reports$/, POST: report },
  { path: /^\/api\/admin\/dm-reports$/, GET: openReports },
  { path: /^\/api\/admin\/dm-reports\/([0-9]{1,15})\/resolve$/, POST: resolve },
]);
