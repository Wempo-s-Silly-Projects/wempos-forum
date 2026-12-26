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
  "admin-media.e2e.ts": 183,
  "admin-desk.e2e.ts": 172,
  "owner-settings.e2e.ts": 162,
  "admin-bans.e2e.ts": 158,
  "solo-owner-settings.e2e.ts": 140,
  "extras-admin-post-tools.e2e.ts": 114,
  "live.e2e.ts": 110,
  "solo-admin-gates.e2e.ts": 102,
  "admin-thread-tools.e2e.ts": 99,
  "member-account-block.e2e.ts": 96,
  "owner-safety.e2e.ts": 95,
  "extras-owner-links.e2e.ts": 93,
  "extras-owner-words.e2e.ts": 89,
  "member-posts-follow.e2e.ts": 87,
  "admin-cases.e2e.ts": 82,
  "extras-posts-edits.e2e.ts": 82,
  "member-posts-alerts.e2e.ts": 78,
  "owner-refused.e2e.ts": 76,
  "owner-desk-pages.e2e.ts": 74,
  "member-account-notices.e2e.ts": 73,
  "extras-account-extras.e2e.ts": 72,
  "member-account-share.e2e.ts": 67,
  "member-account-wall.e2e.ts": 67,
  "member-posts-rules.e2e.ts": 65,
  "member-posts-react.e2e.ts": 65,
  "extras-owner-watched-words.e2e.ts": 64,
  "member-account-password.e2e.ts": 62,
  "member-posts-limits.e2e.ts": 61,
  "owner-roles.e2e.ts": 61,
  "visitor-doors.e2e.ts": 59,
  "member-account-look.e2e.ts": 59,
  "member-account-settings.e2e.ts": 57,
  "member-account-twofactor.e2e.ts": 56,
  "extras-posts-mine.e2e.ts": 55,
  "solo-owner-look.e2e.ts": 44,
  "solo-visitor-gates.e2e.ts": 38,
  "solo-owner-approval.e2e.ts": 32,
  "solo-account-old.e2e.ts": 25,
  "extras-owner-refused.e2e.ts": 24,
  "solo-account-hide.e2e.ts": 19,
  "member-posts-polls.e2e.ts": 18,
  "posts.e2e.ts": 10,
  "extras-smoke.e2e.ts": 7,
  "signup-state.e2e.ts": 4,
};
// solo-* specs have the machine to themselves, the others share it four at a
// time: a second of solo work holds a part up as long as four of the rest.
const SOLO_COST = 4;
const secondsFor = (spec: string): number =>
  (SECONDS[basename(spec)] ?? USUAL_SECONDS) * (basename(spec).startsWith("solo-") ? SOLO_COST : 1);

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
