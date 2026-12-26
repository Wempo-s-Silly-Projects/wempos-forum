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

// Is this the commit we think it is, and is it really what's on disk?
import { existsSync } from "node:fs";
import { join } from "node:path";
import { FULL_SHA, isAncestor, mustGit, resolveCommit, type Git } from "./git.ts";

const SHOWN_PATHS = 5;

export async function checkCommit(git: Git, commit: string): Promise<string> {
  if (!FULL_SHA.test(commit)) throw new Error("the commit has to be a full 40-character SHA");
  if (await resolveCommit(git, commit) !== commit) throw new Error(`${commit} isn't a commit in this checkout; git fetch first`);
  return commit;
}

// The full SHA of the live commit, once we know the new one contains it.
export async function checkFastForward(git: Git, commit: string, liveCommit: string): Promise<string> {
  const live = await resolveCommit(git, liveCommit);
  if (live === null) throw new Error(`the live commit "${liveCommit.slice(0, 40)}" isn't in this checkout; git fetch first`);
  if (!await isAncestor(git, live, commit)) {
    throw new Error(`not a fast-forward: ${commit.slice(0, 8)} doesn't contain the live commit ${live.slice(0, 8)}`);
  }
  return live;
}

export function listSome(items: readonly string[], shown = SHOWN_PATHS): string {
  const more = items.length - shown;
  return items.slice(0, shown).join(", ") + (more > 0 ? ` and ${more} more` : "");
}

// pnpm install tidies this file by itself, on Cloudflare's builder too. It only
// says how to install, which is over by now, so nothing in it can ship.
const PNPM_REWRITE = " M pnpm-workspace.yaml";

export async function checkTree(git: Git, commit: string, unshippedAssets: readonly string[]): Promise<string> {
  const head = (await mustGit(git, ["rev-parse", "HEAD"])).trim();
  if (head !== commit) throw new Error(`the checkout is at ${head.slice(0, 8)}, not ${commit.slice(0, 8)}`);
  const status = await mustGit(git, ["status", "--porcelain", "-z", "--untracked-files=all", "--ignore-submodules=none"]);
  const changed = status.split("\0").filter((entry) => entry && entry !== PNPM_REWRITE).map((entry) => entry.replace(/^.. /, ""));
  if (changed.length) throw new Error(`the checkout has changes: ${listSome(changed)}`);
  // Files git was told to stop looking at (assume-unchanged, skip-worktree).
  const flags = await mustGit(git, ["ls-files", "-v", "-z"]);
  const muted = flags.split("\0").filter((entry) => /^[a-zS] /.test(entry)).map((entry) => entry.slice(2));
  if (muted.length) throw new Error(`git is told to ignore changes in: ${listSome(muted)}`);
  // The whole assets folder is uploaded, git-ignored files included.
  const ignored = await mustGit(git, ["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", "public"]);
  const strays = ignored.split("\0").filter((path) => path && !unshippedAssets.some((prefix) => path.startsWith(prefix)));
  if (strays.length) throw new Error(`git-ignored files would ship with the assets: ${listSome(strays)}`);
  return `clean at ${commit.slice(0, 8)}`;
}

// Files that make wrangler read something other than wrangler.toml.
const CONFIG_RIVALS = ["wrangler.json", "wrangler.jsonc", join(".wrangler", "deploy", "config.json")];

export function configRivals(root: string): readonly string[] {
  return CONFIG_RIVALS.filter((path) => existsSync(join(root, path)));
}
