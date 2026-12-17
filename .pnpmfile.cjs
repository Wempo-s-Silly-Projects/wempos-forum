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

/* global require, module, __dirname, process, console */

// Adapted from Discourse's .pnpmfile.cjs
// (https://github.com/discourse/discourse, GPL-2.0-or-later,
// Copyright Civilized Discourse Construction Kit, Inc.).
//
// pnpm loads this file before every install, so it is where one-time
// housekeeping for old checkouts lives:
//   1. a node_modules that npm or yarn made gets emptied so pnpm starts clean;
//   2. folders the forum retired get their ignored leftovers cleaned up;
//   3. pnpm run inside a standalone Discourse-style plugin (one with its own
//      pnpm-lock.yaml) re-runs itself with --ignore-workspace.
// It also holds one readPackage rewrite (TS6_API_USERS below).


const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const forumRoot = __dirname;

// npm writes .package-lock.json, yarn classic .yarn-integrity, yarn berry's
// node-modules linker .yarn-state.yml. pnpm writes none of them.
const FOREIGN_NODE_MODULES_MARKERS = [".package-lock.json", ".yarn-integrity", ".yarn-state.yml"];

// Folders that used to hold code. git deletes their tracked files on pull, but
// ignored build output stays behind in old clones.
const RETIRED_PATHS = ["api/vendor"];

function clearForeignNodeModules() {
  const nodeModules = path.join(forumRoot, "node_modules");
  const marker = FOREIGN_NODE_MODULES_MARKERS.find((name) => fs.existsSync(path.join(nodeModules, name)));
  if (!marker) return;

  console.log(`[.pnpmfile.cjs] node_modules was made by npm or yarn (${marker}). Clearing it once so pnpm starts clean...`);
  // Empty it but keep the folder itself, in case it is a volume mount (devcontainer).
  for (const entry of fs.readdirSync(nodeModules)) {
    fs.rmSync(path.join(nodeModules, entry), { recursive: true, force: true });
  }
  console.log("[.pnpmfile.cjs] cleanup done");
}

function hasAnyFile(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).some((entry) =>
    entry.isDirectory() ? hasAnyFile(path.join(dir, entry.name)) : true);
}

function cleanRetiredPath(relPath) {
  const full = path.join(forumRoot, relPath);
  if (!fs.existsSync(full)) return;

  console.log(`[.pnpmfile.cjs] Found the retired ${relPath} folder. Cleaning up its git-ignored files...`);
  try {
    execFileSync("git", ["clean", "-f", "-X", "--", relPath], { cwd: forumRoot, stdio: "ignore" });
  } catch {
    // Not a git checkout (a source tarball, say): leave ignored files alone.
  }
  // Anything still there is someone's own work, so only an empty tree goes.
  if (fs.existsSync(full) && !hasAnyFile(full)) {
    fs.rmSync(full, { recursive: true, force: true });
  }
}

function standalonePluginName(cwd) {
  const rel = path.relative(path.join(forumRoot, "plugins"), cwd);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const name = rel.split(path.sep)[0];
  return fs.existsSync(path.join(forumRoot, "plugins", name, "pnpm-lock.yaml")) ? name : null;
}

function reexecWithoutWorkspace(argv) {
  const pnpmIndex = argv.findIndex((arg) => /(^|[\\/])pnpm(\.c?js)?$/.test(arg));
  if (pnpmIndex === -1) return;

  console.log("> pnpm was run inside a plugin directory. Re-executing with --ignore-workspace...");
  const newArgs = [...argv];
  newArgs.splice(pnpmIndex + 1, 0, "--ignore-workspace");
  try {
    execFileSync(newArgs[0], newArgs.slice(1), { stdio: "inherit" });
  } catch (error) {
    if (error.status) process.exit(error.status);
    throw error;
  }
  process.exit(0);
}

clearForeignNodeModules();
RETIRED_PATHS.forEach(cleanRetiredPath);
if (standalonePluginName(process.cwd()) && !process.argv.includes("--ignore-workspace")) {
  reexecWithoutWorkspace(process.argv);
}

// typescript-eslint parses .ts files with the TypeScript compiler API and
// supports TypeScript <6.1 only, while the forum type-checks with TypeScript 7
// (docs/typescript.md). pnpm overrides don't reach peer dependencies, so these
// packages get the official TypeScript 6 API package (`@typescript/typescript6`)
// as a real `typescript` dependency instead of the root's TypeScript 7.
// Drop this once typescript-eslint supports TypeScript 7.
const TS6_API = "npm:@typescript/typescript6@6.0.2";
const TS6_API_USERS = new Set(["typescript-eslint", "ts-api-utils"]);

function usesTs6Api(name) {
  return TS6_API_USERS.has(name) || name.startsWith("@typescript-eslint/");
}

function readPackage(pkg) {
  if (!usesTs6Api(pkg.name)) return pkg;
  const hasTsPeer = pkg.peerDependencies && "typescript" in pkg.peerDependencies;
  const hasTsDep = pkg.dependencies && "typescript" in pkg.dependencies;
  if (!hasTsPeer && !hasTsDep) return pkg;
  const peerDependencies = { ...pkg.peerDependencies };
  delete peerDependencies.typescript;
  const peerDependenciesMeta = { ...pkg.peerDependenciesMeta };
  delete peerDependenciesMeta.typescript;
  return {
    ...pkg,
    peerDependencies,
    peerDependenciesMeta,
    dependencies: { ...pkg.dependencies, typescript: TS6_API },
  };
}

module.exports = { hooks: { readPackage } };
