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

// The sessions this computer is signed in with, one for each forum, and the
// forums it knows. Never a password: only the cookie a browser would keep too,
// in a file only you can read.
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Oops } from "./oops.js";

export function keptFile(env = process.env, name = "sessions.json") {
  const base = env.XDG_CONFIG_HOME || (process.platform === "win32" && env.APPDATA) || join(homedir(), ".config");
  return join(base, "wempos-forum", name);
}

export function readKept(file = keptFile()) {
  try {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    return kept && typeof kept === "object" ? kept : {};
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new Oops(`couldn't read ${file} (${error.code ?? "it isn't valid JSON"}). delete it and sign in again.`);
  }
}

/**
 * Saves what changed. `cookie` is the one this program knew: when another one
 * signed in or out since then, that newer sign-in stays as it is.
 */
export function keepSession(site, { cookie, changes }, file = keptFile()) {
  const all = readKept(file);
  const before = all[site] ?? {};
  if (before.cookie !== cookie || Object.entries(changes).every(([key, value]) => before[key] === value)) return;
  save(file, { ...all, [site]: { ...before, ...changes } });
}

function save(file, value) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const fresh = `${file}.${process.pid}`;
  writeFileSync(fresh, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  chmodSync(fresh, 0o600);
  renameSync(fresh, file);
}

/** The other files in that folder, like "forums.json". `change` gets what's there now and gives what it becomes. */
export const readNamed = (name) => readKept(keptFile(process.env, name));
export const writeNamed = (name, change) => save(keptFile(process.env, name), change(readNamed(name)));
export const without = (all, site) => Object.fromEntries(Object.entries(all).filter(([address]) => address !== site));

const FORUMS = "forums.json";
const MEMORY = "memory.json";

/**
 * Small things this computer remembers for somebody, like their last searches.
 * `who` is a member's id on `site`. Without both it's for everybody here.
 */
const placeOf = (site, who) => (site ? `${site} ${who}` : "everybody");
export const recall = (site, who) => readNamed(MEMORY)[placeOf(site, who)] ?? {};
export const remember = (changes, site, who) => writeNamed(MEMORY, (all) => ({ ...all, [placeOf(site, who)]: { ...all[placeOf(site, who)], ...changes } }));

/** { at, forums: { address: { version, name, seen } } }: `at` is the one you're on, `seen` when it said its version. */
export function readForums() {
  const { at, forums } = readNamed(FORUMS);
  return { at: typeof at === "string" ? at : undefined, forums: forums && typeof forums === "object" ? forums : {} };
}

/** `change` gets what's there now and gives what it becomes. */
export const keepForums = (change) => writeNamed(FORUMS, () => change(readForums()));

/** Forgets a forum and the sign-in there. */
export function dropForum(site) {
  keepForums(({ at, forums }) => ({ at: at === site ? undefined : at, forums: without(forums, site) }));
  save(keptFile(), without(readKept(), site));
  writeNamed(MEMORY, (all) => Object.fromEntries(Object.entries(all).filter(([place]) => !place.startsWith(`${site} `))));
}
