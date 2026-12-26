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

// The two config files a release changes, and the check that nothing on
// production gets lost.
import { filesChanged, mustGit, readAt } from "./git.js";
import { isTable } from "./toml.js";

export const CONFIG = "wrangler.toml";
export const CHANGELOG = "CHANGELOG.md";
export const RELEASE_FILES = [CHANGELOG, CONFIG];

const VERSION_LINE = /^VERSION\s*=\s*"[^"\\]*"[ \t]*$/;
const SAFE_VERSION = /^[\w .+-]+$/;

// VERSION also appears under [env.beta.vars]; only the one in the top-level
// [vars] table is the live site's.
export function setTopLevelVersion(toml, version) {
  if (!SAFE_VERSION.test(version) || !version.trim()) throw new Error(`"${version}" isn't usable as a version name`);
  const lines = toml.split("\n");
  const vars = lines.findIndex((line) => /^\[vars\]\s*(?:#.*)?$/.test(line));
  if (vars === -1) throw new Error(`${CONFIG} has no top-level [vars]`);
  const end = lines.findIndex((line, at) => at > vars && /^\s*\[/.test(line));
  const at = lines.findIndex((line, index) => index > vars && (end === -1 || index < end) && VERSION_LINE.test(line));
  if (at === -1) throw new Error(`${CONFIG} has no VERSION line under [vars]`);
  return lines.with(at, `VERSION = "${version}"`).join("\n");
}

export function topLevelVersion(config) {
  const version = isTable(config.vars) ? config.vars.VERSION : undefined;
  if (typeof version !== "string" || !version.trim()) throw new Error(`${CONFIG} has no top-level VERSION`);
  return version;
}

// Reads the edited file back: the version changed and nothing else did.
export async function releaseConfig(readToml, toml, version) {
  const edited = setTopLevelVersion(toml, version);
  const [before, after] = await Promise.all([readToml(toml), readToml(edited)]);
  const expected = { ...before, vars: { ...(before.vars), VERSION: version } };
  if (JSON.stringify(after) !== JSON.stringify(expected)) throw new Error(`changing VERSION in ${CONFIG} changed something else too`);
  return edited;
}

// Files production changed on its own (a web edit, a hotfix) that development
// doesn't have. A release takes development's files, so these would be undone.
export async function productionOnly(git, production, development) {
  const base = (await mustGit(git, ["merge-base", production, development])).trim();
  const changed = (await filesChanged(git, base, production)).filter((path) => !RELEASE_FILES.includes(path));
  const merge = await git(["merge-tree", "--write-tree", "--name-only", "-z", production, development]);
  if (merge.status !== 0 && merge.status !== 1) throw new Error(`git merge-tree failed: ${merge.stderr.trim().split("\n")[0] ?? ""}`);
  const [merged = ""] = merge.stdout.split("\0");
  // If a merge gives development's file, development already has the change.
  const differs = new Set(await filesChanged(git, merged, development));
  const lost = changed.filter((path) => differs.has(path));
  const configs = await Promise.all([base, production].map(async (at) => setTopLevelVersion(await readAt(git, at, CONFIG), "same")));
  const configLost = configs[0] !== configs[1] && differs.has(CONFIG);
  return configLost ? [...lost, CONFIG] : lost;
}
