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

// Splits the browser check over several machines (`pnpm e2e --part 2/5`).
// Every spec lands in exactly one part: tests/e2e-parts.test.ts.
import { basename } from "node:path";

// Seconds for the files far from the usual, from a full run on 2026-12-26.
// Only for sharing the work out evenly; a wrong number just makes a part slower.
const USUAL_SECONDS = 40;
const SECONDS: Readonly<Record<string, number>> = {
  "admin-media.e2e.ts": 244,
  "admin-desk.e2e.ts": 212,
  "admin-bans.e2e.ts": 206,
  "admin-cases.e2e.ts": 177,
  "member-account-block.e2e.ts": 95,
  "admin-thread-tools.e2e.ts": 87,
  "member-account-password.e2e.ts": 71,
  "member-posts-alerts.e2e.ts": 70,
};
const secondsFor = (spec: string): number => SECONDS[basename(spec)] ?? USUAL_SECONDS;

/** The specs of one part ("2/5"): the slowest go first, each to the part with the least so far. */
export function partOf(specs: readonly string[], part: string): string[] {
  const [, index = 0, count = 0] = (/^(\d+)\/(\d+)$/.exec(part) ?? []).map(Number);
  if (index < 1 || index > count) throw new Error(`--part takes something like 2/5, not "${part}"`);
  const parts = Array.from({ length: count }, () => ({ seconds: 0, specs: [] as string[] }));
  for (const spec of [...specs].sort((a, b) => secondsFor(b) - secondsFor(a) || a.localeCompare(b, "en"))) {
    const lightest = parts.reduce((best, next) => (next.seconds < best.seconds ? next : best));
    lightest.seconds += secondsFor(spec);
    lightest.specs.push(spec);
  }
  const mine = parts[index - 1]?.specs ?? [];
  if (mine.length === 0) throw new Error(`part ${part} has no specs: use fewer parts`);
  return mine.sort();
}
