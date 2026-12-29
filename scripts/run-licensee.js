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

// Checks every installed package's licence against .licensee.json, for the
// forum and for each plugin or theme with its own package.json. Adapted from
// Discourse's script/run-licensee (GPL-2.0-or-later, Civilized Discourse
// Construction Kit, Inc.).
//
// licensee's CLI walks pnpm's node_modules/.pnpm/<name>@<version> folders as
// packages; they have no package.json, so they come back nameless and crash
// its sorting. We call its API and leave those folders out instead.

import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function dropStoreFolders(nodes) {
  return nodes.filter((node) => typeof node?.package?.name === "string" && node.package.name !== "");
}

export function formatIssue(result) {
  return `${result.name}@${result.version}\n  NOT APPROVED\n  Terms: ${result.license ?? "none listed"}`;
}

export function workspacePackageDirs(base) {
  const dirs = [base];
  for (const group of ["plugins", "themes"]) {
    const groupDir = join(base, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      const dir = join(groupDir, entry.name);
      if (entry.isDirectory() && existsSync(join(dir, "package.json"))) dirs.push(dir);
    }
  }
  return dirs;
}

export function checkLicenses(dir, configuration) {
  const licensee = require("licensee");
  // licensee rewrites configuration.licenses in place, so each run gets a copy.
  const config = { ...structuredClone(configuration), filterPackages: dropStoreFolders };
  return new Promise((resolve, reject) => {
    licensee(config, dir, (error, results) => (error ? reject(error) : resolve(results)));
  });
}

async function main() {
  const configuration = JSON.parse(readFileSync(join(root, ".licensee.json"), "utf8"));
  let problems = 0;
  for (const dir of workspacePackageDirs(root)) {
    for (const result of (await checkLicenses(dir, configuration)).filter((item) => !item.approved)) {
      problems += 1;
      process.stdout.write(`[${relative(root, dir) || "."}] ${formatIssue(result)}\n\n`);
    }
  }
  if (problems > 0) {
    process.stderr.write(`${problems} package(s) have a licence .licensee.json doesn't allow.\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exitCode = 1;
  });
}
