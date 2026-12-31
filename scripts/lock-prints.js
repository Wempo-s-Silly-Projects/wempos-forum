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

// Reads pnpm's lockfile package by package, so an update of one package only
// counts for what uses it. A package stands for itself and everything it
// brings along: the hash changes when any of those does.
//
// Reads the layout of lockfile version 9 and nothing else. pnpm 13 still writes
// its own copy in node_modules that way and only calls it 13.0 (13.0.0-alpha.1,
// 12-31); the pnpm-lock.yaml in the repo is JSON there. With any other layout,
// or when something in it doesn't add up, there is no answer, and the caller
// goes by the whole file.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sha = (text) => createHash("sha256").update(text).digest("hex").slice(0, 24);
const unquote = (text) => text.replace(/^'(.*)'$/s, "$1");

// The blocks of lines under each heading at this depth, by heading.
function blocks(text, depth) {
  const found = new Map();
  let heading = null;
  const start = new RegExp(`^ {${depth}}(\\S.*?):(?: (.*))?$`);
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const match = start.exec(line);
    if (match) {
      heading = unquote(match[1] ?? "");
      if (found.has(heading)) return null;
      found.set(heading, match[2] ?? "");
    } else if (heading === null || !line.startsWith(" ".repeat(depth + 1))) return null;
    else found.set(heading, `${found.get(heading) ?? ""}\n${line}`);
  }
  return found;
}

// The packages one entry brings along: name and version of each.
function brings(entry) {
  const parts = blocks(entry.replace(/^.*\n?/, ""), 4);
  if (parts === null) return null;
  const lists = ["dependencies", "optionalDependencies"].map((kind) => blocks((parts.get(kind) ?? "").replace(/^\n/, ""), 6));
  return lists.includes(null) ? null : lists.flatMap((list) => [...list ?? []].map(([name, version]) => [name, unquote(version)]));
}

export function readLock(text) {
  const parts = blocks(text, 0);
  if (!["'9.0'", "'13.0'"].includes(parts?.get("lockfileVersion"))) return null;
  const section = (name, depth) => blocks((parts.get(name) ?? "").replace(/^\n/, ""), depth);
  const [importers, packages, snapshots] = [section("importers", 2), section("packages", 2), section("snapshots", 2)];
  if (!importers || !packages || !snapshots || importers.size !== 1) return null;
  const asked = blocks((importers.get(".") ?? "").replace(/^\n/, ""), 4);
  if (!asked) return null;
  const direct = new Map();
  for (const list of asked.values()) {
    const entries = blocks(list.replace(/^\n/, ""), 6);
    if (!entries) return null;
    for (const [name, entry] of entries) {
      const version = /^ {8}version: (.*)$/m.exec(entry)?.[1];
      if (version === undefined) return null;
      direct.set(name, unquote(version));
    }
  }
  // Under another name, the version is the whole entry's name.
  const entryOf = (name, version) => [`${name}@${version}`, version].find((key) => snapshots.has(key)) ?? null;
  const below = (start) => {
    const seen = new Set();
    const queue = [start];
    for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
      if (key === null) return sha(text);
      if (seen.has(key)) continue;
      seen.add(key);
      const next = brings(snapshots.get(key) ?? "");
      if (next === null || !packages.has(key.replace(/\(.*$/s, ""))) return sha(text);
      queue.push(...next.map(([from, at]) => entryOf(from, at)));
    }
    return sha([...seen].sort().map((key) => `${key}\0${packages.get(key.replace(/\(.*$/s, "")) ?? ""}\0${snapshots.get(key) ?? ""}`).join("\0\0"));
  };
  const print = (name) => {
    const version = direct.get(name);
    return version === undefined ? null : below(entryOf(name, version));
  };
  // Any line that mentions the name counts too: it can be another package's
  // second name.
  const anywhere = (name) => sha([
    ...text.split("\n").filter((line) => line.includes(name)),
    ...[...snapshots.keys()].filter((key) => key.startsWith(`${name}@`)).map(below),
  ].join("\0"));
  const rest = [...parts].filter(([name]) => !["importers", "packages", "snapshots"].includes(name));
  return { settings: JSON.stringify(rest), names: [...direct.keys()].sort(), print, anywhere };
}

// What is installed right now: pnpm keeps its own copy of the lockfile. `text`
// is the whole of it, and `lock` null when only that can be used.
export function installed(root) {
  const read = (path) => { try { return readFileSync(join(root, path), "utf8"); } catch { return null; } };
  const text = read("node_modules/.pnpm/lock.yaml");
  if (text === null) return { text: read("pnpm-lock.yaml") ?? "missing", lock: null };
  return { text, lock: readLock(text) };
}
