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

// Adapted from Discourse's script/run-licensee
// (https://github.com/discourse/discourse, GPL-2.0-or-later,
// Copyright Civilized Discourse Construction Kit, Inc.).
//
// Checks every installed package's licence against .licensee.json, for the
// forum root and for each plugin or theme that has its own package.json.
// Discourse runs the licensee CLI as-is; here we call its API because the
// CLI walks pnpm's node_modules/.pnpm/<name>@<version> store folders as if
// they were packages. They have no package.json, so they come back with no
// name, and licensee crashes sorting them (or not, depending on order).
// dropStoreFolders() leaves them out; every real package is still checked.

import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WORKSPACE_DIRS = ["plugins", "themes"];

// The bits of licensee's package tree and results this script reads.
interface LicenseeNode { package?: { name?: unknown } | null }
export interface LicenseeResult { name: string; version: string; license?: string | null; approved: boolean }

export function dropStoreFolders<N extends LicenseeNode | null | undefined>(nodes: readonly N[]): N[] {
  return nodes.filter((node) => typeof node?.package?.name === "string" && node.package.name !== "");
}

export function formatIssue(result: LicenseeResult): string {
  return `${result.name}@${result.version}\n  NOT APPROVED\n  Terms: ${result.license ?? "none listed"}`;
}

export function workspacePackageDirs(base: string): string[] {
  const dirs = [base];
  for (const group of WORKSPACE_DIRS) {
    const groupDir = join(base, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      const dir = join(groupDir, entry.name);
      if (entry.isDirectory() && existsSync(join(dir, "package.json"))) dirs.push(dir);
    }
  }
  return dirs;
}

export function checkLicenses(dir: string, configuration: object): Promise<LicenseeResult[]> {
  const licensee = require("licensee");
  // licensee rewrites configuration.licenses in place, so each run gets its own copy.
  const config = { ...structuredClone(configuration), filterPackages: dropStoreFolders };
  return new Promise((resolve, reject) => {
    licensee(config, dir, (error: unknown, results: LicenseeResult[]) => (error ? reject(error instanceof Error ? error : new Error(String(error))) : resolve(results)));
  });
}

async function main() {
  const configuration = JSON.parse(readFileSync(join(root, ".licensee.json"), "utf8"));
  let problems = 0;
  for (const dir of workspacePackageDirs(root)) {
    const results = await checkLicenses(dir, configuration);
    for (const result of results.filter((r) => !r.approved)) {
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
    process.stderr.write(`${(error instanceof Error ? error.stack : undefined) ?? error}\n`);
    process.exitCode = 1;
  });
}
