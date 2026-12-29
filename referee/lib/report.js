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

/* global process */

// Scoreboard and difference list for two runs of the same case list.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyTriage, diffRecordings } from "./compare.js";
import { PHASES } from "./phases.js";
import { recordingsOf, REFEREE_DIR } from "./record.js";

function loadCases(preparedDir) {
  return readFileSync(join(preparedDir, "cases.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

// REFEREE_TRIAGE names a second list kept outside the repository, for a
// difference that can't be described in public yet (a fix that isn't live).
export function loadTriage(extra = process.env.REFEREE_TRIAGE) {
  const entries = (file) => JSON.parse(readFileSync(file, "utf8")).entries ?? [];
  const file = join(REFEREE_DIR, "triage.json");
  return [...(existsSync(file) ? entries(file) : []), ...(extra ? entries(extra) : [])];
}

const API_404 = /that API endpoint doesn't exist|couldn't find that|"code":"api_not_found"/;

// The candidate has no such API route yet, though the baseline answers it.
// Counted on its own: during a rebuild it is a to-do, not a broken promise.
export function notBuiltYet(before, after) {
  const missing = (rec) => rec?.status === 404 && rec.body?.kind === "json" &&
    (rec.body.value?.code === "api_not_found" || rec.body.value?.error === "that API endpoint doesn't exist!");
  return missing(after) && !missing(before);
}

// A pattern is "reached" when some recording of it got past the router.
export function coverageCounter(preparedDir) {
  const patterns = JSON.parse(readFileSync(join(preparedDir, "inventory.json"), "utf8"));
  const byPattern = new Map(patterns.map((p) => [p.id, { recorded: 0, reached: 0, methods: new Set() }]));
  const regexes = patterns.filter((p) => p.kind === "regex").map((p) => [p.id, new RegExp(p.source, p.flags)]);
  const strings = new Map(patterns.filter((p) => p.kind === "string").map((p) => [p.path, p.id]));
  const add = (testCase, rec) => {
    const path = testCase.path.split("?")[0];
    const ids = new Set();
    if (testCase.pattern) ids.add(testCase.pattern);
    if (strings.has(path)) ids.add(strings.get(path));
    for (const [id, re] of regexes) if (re.test(path)) ids.add(id);
    const text = rec.body?.kind === "json" ? JSON.stringify(rec.body.value) : rec.body?.value ?? "";
    const reached = !rec.threw && !(rec.status === 404 && API_404.test(text));
    for (const id of ids) {
      const entry = byPattern.get(id);
      entry.recorded += 1;
      if (reached) { entry.reached += 1; entry.methods.add(testCase.method); }
    }
  };
  return { add, summary: () => coverageSummary(patterns, byPattern) };
}

function coverageSummary(patterns, byPattern) {
  const rows = patterns.map((p) => ({ id: p.id, files: p.files, ...byPattern.get(p.id), methods: [...byPattern.get(p.id).methods].sort() }));
  return {
    patterns: rows.length,
    recorded: rows.filter((r) => r.recorded > 0).length,
    reached: rows.filter((r) => r.reached > 0).length,
    routeMethods: rows.reduce((n, r) => n + r.methods.length, 0),
    unreached: rows.filter((r) => r.reached === 0).map((r) => r.id),
  };
}

export function compareRuns(runA, runB) {
  const metaA = JSON.parse(readFileSync(join(runA, "run.json"), "utf8"));
  const metaB = JSON.parse(readFileSync(join(runB, "run.json"), "utf8"));
  const cases = loadCases(metaA.prepared);
  const a = recordingsOf(runA);
  const b = recordingsOf(runB);
  const covered = coverageCounter(metaA.prepared);
  const triage = loadTriage();
  const phases = Object.fromEntries(PHASES.map((p) => [p, { cases: 0, match: 0, accepted: 0, notBuilt: 0, open: 0 }]));
  const differences = [];
  const kinds = {};
  const notBuilt = new Map(); // route -> cases
  for (const testCase of cases) {
    const phase = phases[testCase.phase] ?? phases["pages and agents"];
    phase.cases += 1;
    const before = a.next().value;
    const after = b.next().value;
    if (before?.id !== testCase.id || after?.id !== testCase.id) throw new Error(`runs are out of step with the case list at ${testCase.id}: record them again`);
    covered.add(testCase, before);
    const diffs = diffRecordings(before, after);
    if (!diffs.length) { phase.match += 1; continue; }
    const { open, accepted } = applyTriage(testCase.id, diffs, triage, after.body?.value?.code);
    if (!open.length) { phase.accepted += 1; continue; }
    if (notBuiltYet(before, after)) {
      phase.notBuilt += 1;
      const route = `${testCase.method} ${testCase.pattern ?? testCase.path.split("?")[0]}`;
      notBuilt.set(route, (notBuilt.get(route) ?? 0) + 1);
      continue;
    }
    phase.open += 1;
    for (const diff of open) {
      const kind = diff.path.replace(/\[\d+\]/g, "[]").split(" ").slice(0, 2).join(" ").split(".").slice(0, 2).join(".");
      kinds[kind] = (kinds[kind] ?? 0) + 1;
    }
    differences.push({ case: testCase, diffs: open, accepted });
  }
  const totals = { cases: 0, match: 0, accepted: 0, notBuilt: 0, open: 0 };
  for (const phase of Object.values(phases)) for (const key of Object.keys(totals)) totals[key] += phase[key];
  const cov = covered.summary();
  const pct = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "-");
  const row = (name, p) => [name.padEnd(18), String(p.cases).padStart(7), String(p.notBuilt).padStart(10), String(p.cases - p.notBuilt).padStart(8),
    pct(p.match + p.accepted, p.cases - p.notBuilt).padStart(7), String(p.accepted).padStart(9), String(p.open).padStart(7)].join(" ");
  const lines = [
    `wempo referee: ${metaA.build}  vs  ${metaB.build}`,
    `routes: ${cov.recorded}/${cov.patterns} recorded, ${cov.reached}/${cov.patterns} reached past the router, ${cov.routeMethods} route+method pairs answered`,
    "",
    "phase                 checks  not built    built    pass  reviewed  differ",
    ...Object.entries(phases).map(([name, p]) => row(name, p)),
    row("total", totals),
    "pass is the share of the built part that behaves the same or differs on purpose (reviewed).",
  ];
  if (differences.length) {
    lines.push("", "most common differences:");
    for (const [kind, n] of Object.entries(kinds).sort((x, y) => y[1] - x[1]).slice(0, 12)) lines.push(`  ${String(n).padStart(6)}  ${kind}`);
  }
  return { a: metaA, b: metaB, phases, totals, coverage: cov, kinds, notBuilt: Object.fromEntries(notBuilt), differences, text: lines.join("\n") };
}

function describe(diff) {
  const fmt = (v) => (v === undefined ? "(none)" : typeof v === "string" ? v : JSON.stringify(v));
  if (diff.kind === "text") return `- \`${diff.path}\` text differs at char ${diff.at}: \`${fmt(diff.before).slice(0, 120)}\` -> \`${fmt(diff.after).slice(0, 120)}\``;
  return `- \`${diff.path}\` (${diff.kind}): ${fmt(diff.before)} -> ${fmt(diff.after)}`;
}

export function writeReport(report, dir) {
  mkdirSync(dir, { recursive: true });
  const md = [`# Referee report`, "", "```", report.text, "```", ""];
  // Group identical difference signatures so one root cause reads once.
  const groups = new Map();
  for (const entry of report.differences) {
    const sig = entry.diffs.map((d) => `${d.path}|${JSON.stringify(d.before)}|${JSON.stringify(d.after)}`).join("\n");
    const key = `${entry.case.method} ${entry.case.pattern ?? entry.case.path.split("?")[0]}\n${sig}`;
    if (!groups.has(key)) groups.set(key, { entries: [], diffs: entry.diffs });
    groups.get(key).entries.push(entry.case);
  }
  md.push(`## Differences (${report.differences.length} cases, ${groups.size} distinct)`, "");
  for (const { entries, diffs } of [...groups.values()].sort((x, y) => y.entries.length - x.entries.length).slice(0, 400)) {
    const first = entries[0];
    md.push(`### ${first.method} ${first.path} (${first.phase})`, "", `seen in ${entries.length} case(s), e.g. ${entries.slice(0, 4).map((c) => `${c.viewer}/${c.world}`).join(", ")}`, "", ...diffs.slice(0, 12).map(describe), "");
  }
  const missing = Object.entries(report.notBuilt).sort((x, y) => y[1] - x[1]);
  if (missing.length) md.push(`## Not built yet (${missing.length} routes)`, "", ...missing.map(([route, n]) => `- ${route} (${n} checks)`), "");
  writeFileSync(join(dir, "report.md"), md.join("\n"));
  writeFileSync(join(dir, "report.json"), JSON.stringify({ a: report.a, b: report.b, phases: report.phases, totals: report.totals, coverage: report.coverage, kinds: report.kinds, notBuilt: report.notBuilt, differences: report.differences.slice(0, 5000) }));
  return join(dir, "report.md");
}
