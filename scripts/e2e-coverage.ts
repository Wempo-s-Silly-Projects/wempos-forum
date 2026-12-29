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

// The last step of the browser check: `node scripts/e2e-coverage.ts <dir>`
// reads every coverage.json below <dir> (one from each part) and fails when
// an action was never tried and tests/e2e/not-covered.json doesn't say why.
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { judgeCoverage, type PartCoverage } from "../tests/e2e/judge-coverage.ts";

const [dir = "", expected = ""] = process.argv.slice(2);
const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => basename(name) === "coverage.json");
if (files.length !== Number(expected)) throw new Error(`found ${files.length} lists of touched actions, not ${expected}`);
const parts = files.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as PartCoverage);
const reasons = JSON.parse(readFileSync(new URL("../tests/e2e/not-covered.json", import.meta.url), "utf8")) as Record<string, string>;
const { lines, unexplained, outdated } = judgeCoverage(parts, reasons);
process.stdout.write(`${lines.join("\n")}\n`);
if (outdated.length > 0) process.stdout.write(`\ntried after all, so these can leave not-covered.json:\n  ${outdated.join("\n  ")}\n`);
if (unexplained.length > 0) {
  process.stderr.write(`\nnever tried, and not-covered.json doesn't say why:\n  ${unexplained.join("\n  ")}\n`);
  process.exitCode = 1;
}
