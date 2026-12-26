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

// Community import: the owner's report. Counts of what came and what
// couldn't (by reason), and a CSV export of the missing list. The export
// carries only ids, places and short details (file names): never message
// text, which isn't stored in import_missing in the first place.
import type { ForumDb } from "../core/forum-db.ts";

export const MISSING_EXPORT_MAX_ROWS = 50_000;
const REASON_ROWS_MAX = 100;

export interface ImportReport {
  readonly members: number;
  readonly bots: number;
  readonly places: number;
  readonly posts: number;
  readonly missingTotal: number;
  readonly missingByReason: Readonly<Record<string, number>>;
  readonly missingByKind: Readonly<Record<string, number>>;
}

async function count(db: ForumDb, sql: string, jobId: number): Promise<number> {
  const row = await db.prepare(sql).bind(jobId).first<{ n: unknown }>();
  return Number(row?.n) || 0;
}

async function grouped(db: ForumDb, column: "reason" | "kind", jobId: number): Promise<Record<string, number>> {
  const result = await db.prepare(
    "SELECT " + column + " AS name, COUNT(*) AS n FROM import_missing WHERE job_id = ? GROUP BY " + column +
      " ORDER BY " + column + " LIMIT " + REASON_ROWS_MAX,
  ).bind(jobId).all<{ name: unknown; n: unknown }>();
  const counts: Record<string, number> = {};
  for (const row of result.results || []) counts[String(row.name)] = Number(row.n) || 0;
  return counts;
}

/** What one job brought over and what it listed as missing. */
export async function importReport(db: ForumDb, jobId: number): Promise<ImportReport> {
  const [members, bots, places, posts, byReason, byKind] = await Promise.all([
    count(db, "SELECT COUNT(*) AS n FROM import_members WHERE job_id = ? AND source_id NOT LIKE '~%'", jobId),
    count(db, "SELECT COUNT(*) AS n FROM import_members WHERE job_id = ? AND is_bot = 1", jobId),
    count(db, "SELECT COUNT(*) AS n FROM import_places WHERE job_id = ?", jobId),
    count(db, "SELECT COUNT(*) AS n FROM import_posts WHERE job_id = ?", jobId),
    grouped(db, "reason", jobId),
    grouped(db, "kind", jobId),
  ]);
  const missingTotal = Object.values(byReason).reduce((sum, value) => sum + value, 0);
  return { members, bots, places, posts, missingTotal, missingByReason: byReason, missingByKind: byKind };
}

/** One CSV cell: quoted when needed, and a leading = + - @ (or tab/CR)
 *  gets a ' so a spreadsheet never runs it as a formula. */
export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** The missing list as CSV text (kind,reason,source_id,place,detail),
 *  oldest first, at most MISSING_EXPORT_MAX_ROWS rows. */
export async function missingCsv(db: ForumDb, jobId: number, limit: number = MISSING_EXPORT_MAX_ROWS): Promise<string> {
  const capped = Math.max(1, Math.min(Math.floor(limit) || 1, MISSING_EXPORT_MAX_ROWS));
  const result = await db.prepare(
    "SELECT kind, reason, source_id, place, detail FROM import_missing WHERE job_id = ? ORDER BY id LIMIT " + capped,
  ).bind(jobId).all<{ kind: unknown; reason: unknown; source_id: unknown; place: unknown; detail: unknown }>();
  const lines = ["kind,reason,source_id,place,detail"];
  for (const row of result.results || []) {
    lines.push([row.kind, row.reason, row.source_id, row.place, row.detail].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
