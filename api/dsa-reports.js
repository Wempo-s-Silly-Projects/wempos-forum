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

// Reports that say a post is against the law (module dsa-reporting, the EU
// Digital Services Act's notices). They are ordinary reports with a few
// details kept next to them, so they come first in the queue. Reporting never
// hides anything by itself.
//
//   GET /api/admin/dsa-reports    what was reported and decided, newest first
//
// The reporter hears that it arrived, and what was decided once somebody
// decides on the report itself (not when the post is hidden some other way,
// which closes its reports too). The author hears
// only when their post is hidden for it, with the law that was named, and
// never who reported it. The details are a site_settings row per report,
// "dsa_report.<report id>" = { law, goodFaith, at, postId, decision?, decidedAt?, decidedBy? }.
import { requireStaff } from "./core/auth.js";
import { db, isoTime, parsedRow, rows } from "./core/db.js";
import { HttpError, fail, json } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { notifyStatement } from "./notifications.js";

const PATH = "/api/admin/dsa-reports";
const MODULE = "dsa-reporting";
const PREFIX = "dsa_report.";
const MAX_LAW_CHARS = 200;
const MAX_LABEL_CHARS = 200;
const LIST_LIMIT = 100;
// The browser turns these into a sentence in the reader's language.
const RECEIVED_LABEL = "dsa:received";
const HIDDEN_LABEL = "dsa:hidden:";
const DECISIONS = Object.freeze({
  hide_post: { decision: "action_taken", label: "dsa:actioned" },
  dismiss: { decision: "no_action", label: "dsa:dismissed" },
});

/** Joins a report's details to a query over `reports r`, as d.value. */
export const ILLEGAL_DETAILS_JOIN = `LEFT JOIN site_settings d ON d.key = '${PREFIX}' || r.id`;

const oneLine = (value) => (typeof value === "string" ? value.replace(/[\s\p{Cc}]+/gu, " ").trim() : "");

/** The legal details sent along with a report, or null for an ordinary one. */
export async function illegalDetails(env, { illegal }, request) {
  if (illegal === undefined || illegal === null || !(await isModuleOn(env, MODULE, request))) return null;
  if (!illegal || typeof illegal !== "object") throw new HttpError(400, "fill in the illegal-content details.");
  if (illegal.goodFaith !== true) throw new HttpError(400, "tick the confirmation box to send an illegal-content report.");
  const law = oneLine(illegal.law);
  if (law.length > MAX_LAW_CHARS) throw new HttpError(400, `keep the law or country under ${MAX_LAW_CHARS} characters.`);
  return { law };
}

/** Batch these right behind the report's own INSERT; without a new report they do nothing. */
export const saveIllegalDetails = (database, { law, postId, reporterId }, now) => [
  database.prepare(
    `INSERT OR IGNORE INTO site_settings (key, value, updated_at) SELECT '${PREFIX}' || last_insert_rowid(), ?, ? WHERE changes() = 1`,
  ).bind(JSON.stringify({ law, goodFaith: true, at: now, postId }), now),
  database.prepare("INSERT INTO notifications (user_id, created_at, label) SELECT ?, ?, ? WHERE changes() = 1").bind(reporterId, now, RECEIVED_LABEL),
];

const detailsIn = (value) => {
  const details = parsedRow(value);
  return typeof details.law === "string" ? details : null;
};

/** The part of a details row that the queue shows. */
export function illegalDetailsIn(value) {
  const details = detailsIn(value);
  return details && { law: details.law };
}

/** After a decision: notes it down, and tells the reporter and, if the post was hidden, its author. */
export async function tellAboutDecision(database, report, action, staffId, now) {
  const details = detailsIn(report.illegal);
  if (!details) return;
  const { decision, label } = DECISIONS[action];
  const hiddenLabel = `${HIDDEN_LABEL}${Number(report.post_id)}:${details.law}`.slice(0, MAX_LABEL_CHARS);
  await database.batch([
    database.prepare("UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?")
      .bind(JSON.stringify({ ...details, decision, decidedAt: now, decidedBy: staffId }), now, PREFIX + Number(report.id)),
    notifyStatement(database, Number(report.reporter_id), label),
    ...(action === "hide_post" ? [notifyStatement(database, Number(report.author_id), hiddenLabel)] : []),
  ]);
}

const timeOrNull = (seconds) => (Number(seconds) > 0 ? isoTime(seconds) : null);

async function list(request, env) {
  await requireStaff(request, env, false);
  const reports = await rows(db(env).prepare(
    "SELECT r.id, d.value, r.status, r.created_at, reporter.username AS reporter, decider.username AS decider FROM site_settings d " +
      `JOIN reports r ON r.id = CAST(substr(d.key, ${PREFIX.length + 1}) AS INTEGER) JOIN users reporter ON reporter.id = r.reporter_id ` +
      `LEFT JOIN users decider ON decider.id = r.resolved_by WHERE substr(d.key, 1, ${PREFIX.length}) = '${PREFIX}' ` +
      `ORDER BY r.created_at DESC LIMIT ${LIST_LIMIT}`,
  ));
  return json({
    reports: reports.map((row) => {
      const details = detailsIn(row.value) ?? {};
      return {
        reportId: Number(row.id),
        postId: Number(details.postId) || null,
        law: details.law ?? "",
        submittedAt: timeOrNull(details.at ?? row.created_at),
        reporter: row.reporter,
        status: row.status,
        decision: details.decision ?? null,
        decidedAt: timeOrNull(details.decidedAt),
        decidedBy: row.decider ?? null,
      };
    }),
  });
}

export function handleDsaReportRoutes(request, env, url, path, method) {
  if (path !== PATH) return null;
  return method === "GET" ? list(request, env) : fail(405, "method_not_supported");
}
