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

// Compares two measure.js runs: the old code (origin/development) and the
// new code, on the same made-up forum. Every response body must be byte-for-
// byte the same for every viewer, or the run fails. Prints rows read side by
// side so the saving is visible.
//
// Usage: node scripts/cost/compare.js <old-out-dir> <new-out-dir>
// Exit code 1 when any body differs, any probe is missing, or any status code
// changed.
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Fields that legitimately differ between two runs a few seconds apart.
const VOLATILE = [/\\?"now\\?":[0-9]+/g, /\\?"csrfToken\\?":\\?"[^"\\]*\\?"/g, /"serverTime":"[^"]*"/g, /"generatedAt":"[^"]*"/g, /<lastBuildDate>[^<]*<\/lastBuildDate>/g];

// The start-up answers in a page are written in the order they got ready.
const START_ANSWERS = /(<script type="application\/json" id="boot-data">)([^<]*)(?=<\/script>)/;
const inOrder = (whole, tag, answers) => tag + JSON.stringify(Object.entries(JSON.parse(answers)).sort(([a], [b]) => a.localeCompare(b)));

function normalized(text) {
  return VOLATILE.reduce((acc, pattern) => acc.replace(pattern, ""), text.replace(START_ANSWERS, inOrder));
}

export function compare(oldDir, newDir) {
  const oldReport = JSON.parse(readFileSync(join(oldDir, "report.json"), "utf8"));
  const newReport = JSON.parse(readFileSync(join(newDir, "report.json"), "utf8"));
  const differences = [];
  const rows = [];
  for (const [viewer, probes] of Object.entries(oldReport)) {
    for (const [probe, before] of Object.entries(probes)) {
      const after = newReport[viewer]?.[probe];
      if (!after) { differences.push(viewer + " " + probe + ": missing in new run"); continue; }
      if (after.status !== before.status) differences.push(viewer + " " + probe + ": status " + before.status + " -> " + after.status);
      const file = viewer + "__" + probe + ".txt";
      const a = normalized(readFileSync(join(oldDir, "bodies", file), "utf8"));
      const b = normalized(readFileSync(join(newDir, "bodies", file), "utf8"));
      if (a !== b) {
        let at = 0;
        while (at < a.length && a[at] === b[at]) at += 1;
        differences.push(viewer + " " + probe + ": body differs at char " + at + "\n    old: " + a.slice(Math.max(0, at - 60), at + 80) + "\n    new: " + b.slice(Math.max(0, at - 60), at + 80));
      }
      rows.push({ viewer, probe, before: before.rowsRead, after: after.rowsRead });
    }
  }
  return { differences, rows };
}

if (import.meta.main) {
  const [oldDir, newDir] = process.argv.slice(2);
  if (!oldDir || !newDir) throw new Error("usage: node scripts/cost/compare.js <old-out-dir> <new-out-dir>");
  const { differences, rows } = compare(oldDir, newDir);
  const byViewer = new Map();
  for (const row of rows) {
    const total = byViewer.get(row.viewer) ?? { before: 0, after: 0 };
    byViewer.set(row.viewer, { before: total.before + row.before, after: total.after + row.after });
    if (row.before !== row.after) console.log(row.viewer.padEnd(8), row.probe.padEnd(22), String(row.before).padStart(8), "->", String(row.after).padStart(8));
  }
  for (const [viewer, t] of byViewer) console.log("TOTAL", viewer.padEnd(8), t.before, "->", t.after);
  console.log(differences.length ? differences.length + " DIFFERENCES:\n" + differences.join("\n") : "IDENTICAL: every body matches for every viewer (" + rows.length + " comparisons)");
  process.exitCode = differences.length ? 1 : 0;
}
