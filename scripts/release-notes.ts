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

// Release notes from git history: every commit in (from, to], grouped by its
// conventional type (feat, fix, perf, ...). Read-only: it never tags, pushes
// or edits anything.
// Adapted from Discourse's release notes workflow and rake task
// (https://github.com/discourse/discourse, GPL-2.0-or-later).
//
//   node scripts/release-notes.ts [from] [to]
// from defaults to origin/production (what production runs), to to HEAD.

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const SECTIONS: readonly (readonly [type: string, title: string])[] = [
  ["feat", "New stuff"],
  ["fix", "Fixes"],
  ["perf", "Faster"],
  ["refactor", "Under the hood"],
  ["docs", "Docs"],
  ["test", "Tests"],
  ["chore", "Chores"],
  ["ci", "CI"],
];
const OTHER = "Other";

export function groupCommits(subjects: readonly string[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const [, title] of SECTIONS) groups.set(title, []);
  groups.set(OTHER, []);
  for (const subject of subjects) {
    const match = /^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/.exec(subject);
    const section = match && SECTIONS.find(([type]) => type === match[1]?.toLowerCase());
    groups.get(section ? section[1] : OTHER)?.push(section && match?.[2] ? match[2] : subject);
  }
  return [...groups].filter(([, items]) => items.length > 0);
}

export function formatNotes(groups: readonly (readonly [string, readonly string[]])[]): string {
  return groups.map(([title, items]) => `### ${title}\n\n${items.map((item) => `- ${item}`).join("\n")}\n`).join("\n");
}

function main([from = "origin/production", to = "HEAD"]: readonly string[]): void {
  const log = execFileSync("git", ["log", "--no-merges", "--format=%s", `${from}..${to}`], { encoding: "utf8" });
  const subjects = log.split("\n").filter(Boolean);
  process.stdout.write(subjects.length ? formatNotes(groupCommits(subjects)) : `No commits between ${from} and ${to}.\n`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
