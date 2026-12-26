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

// The migrations between two commits: which are new, whether an old one was
// touched, and what the rules in migration-rules.ts say about the new ones.
import { basename } from "node:path";
import { describeFinding, isBlocking, lintMigrations, type Finding, type MigrationFile } from "../migration-rules.ts";
import { listSome } from "./commit.ts";
import { filesIn, isAncestor, readAt, resolveCommit, type Git, type TreeFile } from "./git.ts";

const REGULAR_FILES = ["100644", "100755"];
const SHOWN_FINDINGS = 12;

async function migrationsAt(git: Git, commit: string, folder: string): Promise<readonly TreeFile[]> {
  const files = (await filesIn(git, commit, folder)).filter(({ path }) => path.endsWith(".sql"));
  const odd = files.find(({ mode }) => !REGULAR_FILES.includes(mode));
  if (odd) throw new Error(`${odd.path} isn't a normal file`);
  return [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
}

function read(git: Git, commit: string, files: readonly TreeFile[]): Promise<readonly MigrationFile[]> {
  return Promise.all(files.map(async ({ path }) => ({ name: basename(path), sql: await readAt(git, commit, path) })));
}

// Names of the .sql files in this folder that the live commit doesn't have.
export async function newMigrations(git: Git, commit: string, live: string, folder: string): Promise<readonly string[]> {
  const shipped = new Set((await migrationsAt(git, live, folder)).map(({ path }) => path));
  return (await migrationsAt(git, commit, folder)).map(({ path }) => path).filter((path) => !shipped.has(path));
}

export async function checkShipped(git: Git, commit: string, live: string, folders: readonly string[]): Promise<string> {
  let count = 0;
  const touched: string[] = [];
  for (const folder of folders) {
    const now = new Map((await migrationsAt(git, commit, folder)).map(({ path, blob }) => [path, blob]));
    const shipped = await migrationsAt(git, live, folder);
    count += shipped.length;
    touched.push(...shipped.filter(({ path }) => !now.has(path)).map(({ path }) => `${path} is gone`));
    touched.push(...shipped.filter(({ path, blob }) => now.has(path) && now.get(path) !== blob).map(({ path }) => `${path} changed`));
  }
  if (touched.length) throw new Error(`shipped migrations never change, add a new one instead: ${listSome(touched)}`);
  return `${count} shipped migrations are as they were`;
}

// A commit counts when the live commit contains it, a version when its tag is.
export function liveRefs(git: Git, live: string): (ref: string) => Promise<boolean> {
  return async (ref) => {
    const byHash = await resolveCommit(git, ref.toLowerCase());
    if (byHash) return isAncestor(git, byHash, live);
    for (const tag of [ref, `v${ref}`]) {
      const found = await git(["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/tags/${tag}^{commit}`]);
      if (found.status === 0) return isAncestor(git, found.stdout.trim(), live);
    }
    return false;
  };
}

export async function lintNew(git: Git, commit: string, live: string, folder: string): Promise<readonly Finding[]> {
  const fresh = new Set(await newMigrations(git, commit, live, folder));
  const files = (await migrationsAt(git, commit, folder)).filter(({ path }) => fresh.has(path));
  const shipped = await read(git, live, await migrationsAt(git, live, folder));
  return lintMigrations(await read(git, commit, files), { shipped, isLive: liveRefs(git, live) });
}

export async function checkNew(git: Git, commit: string, live: string, folders: readonly string[]): Promise<string> {
  if (!folders.length) throw new Error("no migration folder in the config");
  const names = (await Promise.all(folders.map((folder) => newMigrations(git, commit, live, folder)))).flat();
  const findings = (await Promise.all(folders.map((folder) => lintNew(git, commit, live, folder)))).flat();
  const blocking = findings.filter(isBlocking);
  if (blocking.length) throw new Error(blocking.slice(0, SHOWN_FINDINGS).map(describeFinding).join("; "));
  if (!names.length) return "no new migrations";
  const notes = findings.filter(({ level }) => level !== "safe").map(describeFinding);
  return `${names.length} new, additions only: ${names.map((name) => basename(name)).join(", ")}${notes.length ? `; ${notes.slice(0, SHOWN_FINDINGS).join("; ")}` : ""}`;
}
