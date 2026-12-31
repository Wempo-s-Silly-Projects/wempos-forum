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

// The owner's report: what one import brought, and what it couldn't, by
// reason. The list exports as CSV. It holds ids, places and file names, never
// what someone wrote.
import { rows, scalar } from "../core/db.js";

const MAX_CSV_ROWS = 50_000;

const countBy = async (database, column, jobId) => Object.fromEntries((await rows(database.prepare(
  `SELECT ${column} AS name, COUNT(*) AS n FROM import_missing WHERE job_id = ? GROUP BY ${column} ORDER BY ${column} LIMIT 100`,
).bind(jobId))).map(({ name, n }) => [name, Number(n)]));

export async function importReport(database, jobId) {
  const count = async (from) => Number(await scalar(database.prepare(`SELECT COUNT(*) FROM ${from}`).bind(jobId)));
  const [members, bots, places, posts, missingByReason, missingByKind] = await Promise.all([
    // "~..." is the account the anonymised members share, not a member.
    count("import_members WHERE job_id = ? AND source_id NOT LIKE '~%'"),
    count("import_members WHERE job_id = ? AND is_bot = 1"),
    count("import_places WHERE job_id = ?"),
    count("import_posts WHERE job_id = ?"),
    countBy(database, "reason", jobId),
    countBy(database, "kind", jobId),
  ]);
  const missingTotal = Object.values(missingByReason).reduce((sum, n) => sum + n, 0);
  return { members, bots, places, posts, missingTotal, missingByReason, missingByKind };
}

/** One CSV cell. A leading = + - @ gets a ' in front, so a spreadsheet never runs it. */
export function csvCell(value) {
  const text = String(value ?? "").replace(/^[=+\-@\t\r]/, "'$&");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function missingCsv(database, jobId) {
  const missing = await rows(database.prepare(
    `SELECT kind, reason, source_id, place, detail FROM import_missing WHERE job_id = ? ORDER BY id LIMIT ${MAX_CSV_ROWS}`,
  ).bind(jobId));
  return [["kind", "reason", "source_id", "place", "detail"], ...missing.map((row) => [row.kind, row.reason, row.source_id, row.place, row.detail])]
    .map((cells) => cells.map(csvCell).join(",") + "\n").join("");
}
