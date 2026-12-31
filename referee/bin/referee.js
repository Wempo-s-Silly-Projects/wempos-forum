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

/* global process, console */
// The referee's command line. `node referee/bin/referee.js help` lists it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { plainWords } from "../lib/args.js";
import { buildCatalogue } from "../lib/cases.js";
import { WORK, REFEREE_DIR, materialize, record, templatesFor } from "../lib/record.js";
import { buildTemplates } from "../lib/world.js";
import { RealDate } from "../lib/determinism.js";
import { compareRuns, writeReport } from "../lib/report.js";
import { huntAll } from "../lib/mutants.js";
import { writeSpec } from "../lib/spec.js";

const HELP = `wempo referee: records what a build does and replays it against another

  check [--base development] [--candidate <ref|dir>] [--quick]
        the one command: prepare from base, record base and candidate,
        print the scoreboard (default candidate = base, the self-test)
  prepare [--base development] [--quick]   templates + case list only
  record --build <ref|dir> [--name <run>] [--reverse]  record one build
  compare <runA> <runB>                    scoreboard of two runs
  mutants --patches <dir> [--quiet]        seeded-change hunt: share caught
  spec [<run>]                             plain-words spec from a run

  REFEREE_WORK=<dir> moves the work folder (default ~/.cache/wempo-referee)`;

function arg(name, fallback) {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes("--" + name);

export async function prepare(base, quick) {
  const build = materialize(base);
  const dir = join(WORK, "prepared", (build.sha ?? "dir").slice(0, 12) + (quick ? "-quick" : ""));
  if (!existsSync(join(dir, "cases.jsonl"))) {
    mkdirSync(dir, { recursive: true });
    const templates = await buildTemplates(build.dir, join(dir, "templates"));
    const { cases, patterns } = buildCatalogue(build.dir, join(REFEREE_DIR, "data", "harvested.jsonl"), { full: !quick });
    writeFileSync(join(dir, "cases.jsonl"), cases.map((c) => JSON.stringify(c)).join("\n") + "\n");
    writeFileSync(join(dir, "inventory.json"), JSON.stringify(patterns, null, 1));
    writeFileSync(join(dir, "prepared.json"), JSON.stringify({ base: build.label, cases: cases.length, patterns: patterns.length, templates: { migrations: templates.migrations, skipped: templates.skipped.length, seedErrors: [...templates.seedErrors, ...templates.variantErrors] } }, null, 1));
  }
  return { dir, build, info: JSON.parse(readFileSync(join(dir, "prepared.json"), "utf8")) };
}

export async function recordBuild(prepared, buildRef, name, { reverse = false, coverage = false } = {}) {
  const build = materialize(buildRef);
  const outDir = join(WORK, "runs", name);
  const { templatesDir, extra } = templatesFor({ baseDir: prepared.build.dir, buildDir: build.dir, templatesDir: join(prepared.dir, "templates"), outDir });
  const stats = await record({ buildDir: build.dir, templatesDir, casesFile: join(prepared.dir, "cases.jsonl"), outDir, reverse, coverage });
  writeFileSync(join(outDir, "run.json"), JSON.stringify({ build: build.label, prepared: prepared.dir, ownMigrations: extra, ...stats }, null, 1));
  return { outDir, build, stats };
}

async function main() {
  const [command = "help", ...rest] = process.argv.slice(2);
  if (command === "prepare") {
    const prepared = await prepare(arg("base", "development"), flag("quick"));
    console.log(JSON.stringify(prepared.info, null, 1));
  } else if (command === "record") {
    const prepared = await prepare(arg("base", "development"), flag("quick"));
    const name = arg("name", "run-" + Date.now());
    const result = await recordBuild(prepared, arg("build", "development"), name, { reverse: flag("reverse") });
    console.log(`${result.stats.total} recordings in ${result.stats.seconds}s -> ${result.outDir}`);
  } else if (command === "compare") {
    const [a, b] = plainWords(rest);
    const report = compareRuns(join(WORK, "runs", a), join(WORK, "runs", b));
    const out = writeReport(report, join(WORK, "reports", `${a}--${b}`));
    console.log(report.text + `\nfull report: ${out}`);
  } else if (command === "check") {
    const base = arg("base", "development");
    const candidate = arg("candidate", base);
    const quick = flag("quick");
    const prepared = await prepare(base, quick);
    const stamp = new RealDate().toISOString().replace(/[:.]/g, "-");
    const a = await recordBuild(prepared, base, `base-${stamp}`);
    // The self-test plays the second run back to front: a case that depends on
    // the ones before it (a leak in the referee) then differs from itself.
    const b = await recordBuild(prepared, candidate, `candidate-${stamp}`, { reverse: candidate === base });
    const report = compareRuns(a.outDir, b.outDir);
    const out = writeReport(report, join(WORK, "reports", `check-${stamp}`));
    console.log(report.text + `\nfull report: ${out}`);
    process.exitCode = report.totals.open + report.totals.notBuilt > 0 ? 1 : 0;
  } else if (command === "spec") {
    const prepared = await prepare(arg("base", "development"), flag("quick"));
    const name = plainWords(rest)[0] ?? `baseline-${prepared.dir.split("/").pop()}`;
    const runDir = join(WORK, "runs", name);
    if (!existsSync(join(runDir, "recordings.jsonl"))) await recordBuild(prepared, arg("base", "development"), name);
    console.log(writeSpec(prepared.dir, runDir, arg("out", join(WORK, "spec"))));
  } else if (command === "mutants") {
    const base = arg("base", "development");
    const prepared = await prepare(base, flag("quick"));
    const baselineName = `baseline-${prepared.dir.split("/").pop()}`;
    const baselineRun = join(WORK, "runs", baselineName);
    if (!existsSync(join(baselineRun, "functions.json"))) await recordBuild(prepared, base, baselineName, { coverage: true });
    const summary = await huntAll({
      patchDir: arg("patches"), quiet: flag("quiet"), baseDir: prepared.build.dir,
      templatesDir: join(prepared.dir, "templates"), casesFile: join(prepared.dir, "cases.jsonl"),
      baselineRun, workRoot: join(WORK, "mutants"),
    });
    console.log(`caught ${summary.caught}/${summary.scored} (${(100 * summary.rate).toFixed(1)}%), ${summary.crashes} of them plain crashes`);
    if (arg("json")) writeFileSync(arg("json"), JSON.stringify(summary, null, 1));
  } else {
    console.log(HELP);
  }
}

await main();
