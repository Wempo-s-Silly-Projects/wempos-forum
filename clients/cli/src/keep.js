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
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Oops } from "./oops.js";

const SESSIONS = "sessions.json";
const FORUMS = "forums.json";
const MEMORY = "memory.json";
export const OFFLINE = "offline.json";
const MOST_WAIT_MS = 10_000;
const OLD_LOCK_MS = 3000;

export function keptFile(env = process.env, name = SESSIONS) {
  const base = env.XDG_CONFIG_HOME || (process.platform === "win32" && env.APPDATA) || join(homedir(), ".config");
  return join(base, "wempos-forum", name);
}

export function readKept(file = keptFile()) {
  try {
    const kept = JSON.parse(readFileSync(file, "utf8"));
    return kept && typeof kept === "object" ? kept : {};
  } catch (error) {
    if (error.code === "ENOENT") return {};
    // Only handy, so a broken one doesn't stop the program. What's in it isn't lost.
    if (error instanceof SyntaxError && [MEMORY, OFFLINE].includes(basename(file))) {
      renameSync(file, `${file}.bad`);
      process.stderr.write(`${file} isn't valid JSON. it's ${file}.bad now, and a new one starts empty.\n`);
      return {};
    }
    throw new Oops(`couldn't read ${file} (${error.code ?? "it isn't valid JSON"}). ${basename(file) === SESSIONS ? "delete it and sign in again." : "fix it, or delete it to start over."}`);
  }
}

/**
 * Does `work` while no other one of this program, Node or Rust, changes the
 * files here. Two that read, change and save at once would lose one's change.
 */
function alone(work) {
  const lock = keptFile(process.env, "lock");
  mkdirSync(dirname(lock), { recursive: true, mode: 0o700 });
  for (const start = Date.now(); ;) {
    try {
      closeSync(openSync(lock, "wx", 0o600));
      break;
    } catch (error) {
      // Windows says EPERM while another one is taking its lock away.
      if (!["EEXIST", "EPERM"].includes(error.code) || Date.now() - start > MOST_WAIT_MS) throw new Oops(`couldn't save in ${dirname(lock)}: ${error.code}.`);
      dropOldLock(lock);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    return work();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Saving takes milliseconds, so an old lock is from one that crashed. */
function dropOldLock(lock) {
  const made = statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
  if (made !== undefined && Date.now() - made > OLD_LOCK_MS) rmSync(lock, { force: true });
}

/**
 * Saves what changed. `cookie` is the one this program knew: when another one
 * signed in or out since then, that newer sign-in stays as it is.
 */
export function keepSession(site, { cookie, changes }) {
  const isNews = ({ [site]: before = {} }) => before.cookie === cookie && Object.entries(changes).some(([key, value]) => before[key] !== value);
  if (!isNews(readKept())) return;
  writeNamed(SESSIONS, (all) => (isNews(all) ? { ...all, [site]: { ...all[site], ...changes } } : all));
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
export const writeNamed = (name, change) => alone(() => save(keptFile(process.env, name), change(readNamed(name))));
export const without = (all, site) => Object.fromEntries(Object.entries(all).filter(([address]) => address !== site));

/**
 * Small things this computer remembers for somebody, like their last searches.
 * `who` is a member's id on `site`. Without both it's for everybody here.
 */
const placeOf = (site, who) => (site ? `${site} ${who}` : "everybody");
export const recall = (site, who) => readNamed(MEMORY)[placeOf(site, who)] ?? {};
/** `changes` can also be a function that gets what's remembered now. */
export const remember = (changes, site, who) => writeNamed(MEMORY, (all) => {
  const mine = all[placeOf(site, who)] ?? {};
  return { ...all, [placeOf(site, who)]: { ...mine, ...(typeof changes === "function" ? changes(mine) : changes) } };
});

/** { at, forums: { address: { version, name, seen } } }: `at` is the one you're on, `seen` when it said its version. */
export const readForums = () => forumsIn(readNamed(FORUMS));
const forumsIn = ({ at, forums }) => ({ at: typeof at === "string" ? at : undefined, forums: forums && typeof forums === "object" ? forums : {} });

/** `change` gets what's there now and gives what it becomes. */
export const keepForums = (change) => writeNamed(FORUMS, (all) => change(forumsIn(all)));

/** Forgets a forum and the sign-in there. */
export function dropForum(site) {
  keepForums(({ at, forums }) => ({ at: at === site ? undefined : at, forums: without(forums, site) }));
  writeNamed(SESSIONS, (all) => without(all, site));
  writeNamed(MEMORY, (all) => Object.fromEntries(Object.entries(all).filter(([place]) => !place.startsWith(`${site} `))));
}
