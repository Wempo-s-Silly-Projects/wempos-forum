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

// The plain-words estimate on the owner's import page: how many days the
// import takes at the free daily write budget, and whether it fits under
// the database size guard (and if not, how many MB of pictures stay out).
// Row costs come from the writer's own per-row constants (batch.ts).
import { MAX_ATTACHMENT_CHUNK_BYTES } from "../attachments.ts";
import type { ScanSummary } from "./bundle.ts";
import { ROWS } from "./batch.ts";
import { DEFAULT_DAILY_ROW_BUDGET, MAX_DATABASE_BYTES } from "./budget.ts";

/** Rough stored size of one post's text and its index entries. */
export const TEXT_BYTES_PER_POST = 700;
const MB = 1024 * 1024;

export interface ImportEstimate {
  readonly rows: number;
  readonly days: number;
  readonly fits: boolean;
  /** MB of pictures that would be left out to stay under the guard. */
  readonly leftOutMb: number;
  readonly imageMb: number;
}

export function estimateImport(
  summary: ScanSummary, options: { searchOn: boolean; dbBytes: number | null; dailyRows?: number; maxBytes?: number },
): ImportEstimate {
  // Priced as a reply. A topic start skips the tally and adds a tag and a
  // topic map row instead, which comes to about the same.
  const perPost = ROWS.post + ROWS.replyTally + ROWS.map + (options.searchOn ? ROWS.searchPerPost : 0);
  const missing = Object.values(summary.missing).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const chunks = summary.places.reduce((sum, p) => sum + Math.ceil(p.imageBytes / MAX_ATTACHMENT_CHUNK_BYTES), 0);
  const rows = summary.posts * perPost + summary.images * (ROWS.attachment + ROWS.dimensions) +
    Math.max(chunks, summary.images) * ROWS.chunk + summary.members * (ROWS.user + ROWS.member) +
    summary.places.length * (ROWS.tag + ROWS.place + ROWS.missing) + missing * ROWS.missing;
  const daily = options.dailyRows ?? DEFAULT_DAILY_ROW_BUDGET;
  const maxBytes = options.maxBytes ?? MAX_DATABASE_BYTES;
  const total = (options.dbBytes ?? 0) + summary.posts * TEXT_BYTES_PER_POST + summary.imageBytes;
  const over = Math.max(0, Math.min(summary.imageBytes, total - maxBytes));
  return {
    rows,
    days: Math.max(1, Math.ceil(rows / daily)),
    fits: total <= maxBytes,
    leftOutMb: Math.ceil(over / MB),
    imageMb: Math.round(summary.imageBytes / MB),
  };
}
