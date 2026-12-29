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

// The rules behind a community copy's updates (deploy/community), kept free of
// disk and network so tests can pin them.
//
// A copy made with the Deploy button is a new repository, not a GitHub fork:
// it has no "Sync fork" and usually arrives without .github/workflows. So the
// deploy step brings the newest forum in by itself, and these functions say
// what an owner's own edits do to that.

export const MANIFEST = "community.json";
export const CONFIG = "wrangler.jsonc";
// Settings files: merged value by value, because Cloudflare writes into them
// when it makes the copy (names, the database ID) and owners edit them.
export const SETTINGS_FILES = Object.freeze([CONFIG, "package.json"]);
export const EMPTY_DATABASE_ID = "00000000-0000-0000-0000-000000000000";

export type Config = Readonly<Record<string, unknown>>;
type Hashes = Readonly<Record<string, string>>;

// Written into the template: which commit it is, what every file hashed to,
// and the settings it shipped with, so a later update can tell the owner's
// edits from ours.
export interface CommunityManifest {
  // The upstream branch this copy takes its updates from.
  readonly branch: string;
  readonly commit: string;
  readonly version: string;
  readonly files: Hashes;
  // The settings files as shipped, by path (SETTINGS_FILES).
  readonly settings: Readonly<Record<string, Config>>;
}

// In community.json the files are a list of "<path> <SHA-256>" lines. Written as
// { "<path>": "<SHA-256>" }, secret scanners take the checksum of a file such as
// api/core/auth.ts for a key. The first copies were made that way, so both read.
export const listHashes = (files: Hashes): string[] => Object.entries(files).map(([path, hash]) => `${path} ${hash}`);

export function parseManifest(text: string): CommunityManifest {
  const raw = JSON.parse(text) as Omit<CommunityManifest, "files"> & { readonly files: Hashes | readonly string[] };
  if (!Array.isArray(raw.files)) return raw as CommunityManifest;
  const lines = raw.files as readonly string[];
  return { ...raw, files: Object.fromEntries(lines.map((line) => {
    const at = line.lastIndexOf(" ");
    return [line.slice(0, at), line.slice(at + 1)];
  })) };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// A list of bindings as { name: binding }, or null for any other list.
function byBinding(list: unknown): Record<string, unknown> | null {
  if (!Array.isArray(list)) return null;
  const names = list.map((item: unknown) => (isObject(item) ? item.binding ?? item.name : undefined));
  if (names.some((name) => typeof name !== "string") || new Set(names).size !== names.length) return null;
  return Object.fromEntries(list.map((item: unknown, index) => [String(names[index]), item]));
}

const isWordList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

// Lists of words (crons, paths): the new list, plus what the owner added,
// minus what the owner took out.
function mergeWords(mine: readonly string[], base: readonly string[], next: readonly string[]): string[] {
  const removed = base.filter((item) => !mine.includes(item));
  return [...new Set([...next.filter((item) => !removed.includes(item)), ...mine.filter((item) => !base.includes(item))])];
}

function mergeObjects(mine: Record<string, unknown>, base: unknown, next: Record<string, unknown>): Record<string, unknown> {
  const before = isObject(base) ? base : {};
  const keys = [...new Set([...Object.keys(next), ...Object.keys(mine)])];
  return Object.fromEntries(keys
    .map((key): [string, unknown] => [key, mergeConfig(mine[key], before[key], next[key])])
    .filter(([, value]) => value !== undefined));
}

// Three-way merge of settings: what the owner changed stays theirs, the rest
// follows the new template. Objects merge key by key; lists of bindings merge
// by binding name, lists of words item by item; any other value is taken whole.
export function mergeConfig(mine: unknown, base: unknown, next: unknown): unknown {
  if (same(mine, base)) return next;
  if (same(base, next)) return mine;
  if (isObject(mine) && isObject(next)) return mergeObjects(mine, base, next);
  const mineList = byBinding(mine);
  const nextList = byBinding(next);
  if (mineList && nextList) return Object.values(mergeObjects(mineList, byBinding(base), nextList));
  if (isWordList(mine) && isWordList(base) && isWordList(next)) return mergeWords(mine, base, next);
  return mine;
}

export interface UpdatePlan {
  readonly write: readonly string[];
  readonly remove: readonly string[];
  // Files the owner changed that the update leaves alone.
  readonly kept: readonly string[];
  // Files both sides changed: nobody can pick for the owner, so stop.
  readonly clashes: readonly string[];
}

// current: the copy's hashes today. A missing path was deleted, by the owner or
// by whatever made the copy; it comes back only when the new version changes it.
export function planUpdate(current: Hashes, base: Hashes, next: Hashes): UpdatePlan {
  const plan = { write: [] as string[], remove: [] as string[], kept: [] as string[], clashes: [] as string[] };
  for (const path of [...new Set([...Object.keys(next), ...Object.keys(base)])].sort()) {
    const mine = current[path];
    const before = base[path];
    const after = next[path];
    if (mine === after) continue;
    if (mine === before || (mine === undefined && before !== after)) (after === undefined ? plan.remove : plan.write).push(path);
    else if (before === after) plan.kept.push(path);
    else plan.clashes.push(path);
  }
  return plan;
}

// Migrations the database already has that this code doesn't know. Any entry
// means older code is about to run on a newer database.
export function unknownMigrations(applied: readonly string[], shipped: readonly string[]): string[] {
  const known = new Set(shipped);
  return applied.filter((name) => !known.has(name));
}

export type PepperStep = "keep" | "make" | "stop";

// The pepper is made once, for a forum nobody has joined. Making a second one
// would lock every member out, so a missing pepper on a used forum stops. A
// member count that isn't a number stops too.
export function pepperStep(secretNames: readonly string[], members: number): PepperStep {
  if (secretNames.includes("PASSWORD_PEPPER")) return "keep";
  return members === 0 ? "make" : "stop";
}
