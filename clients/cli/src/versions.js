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

// What an older forum doesn't have, from versions.txt, which explains the
// format. The shared Rust part (clients/core/src/server.rs) reads the same file.
import { readFileSync } from "node:fs";

/** An address without the names in it: "GET /api/posts/{}". */
const plain = (method, path) => `${method} ${path.split("?")[0].replace(/\{[^}]+\}/g, "{}")}`;

export function readVersions(text = readFileSync(new URL("../versions.txt", import.meta.url), "utf8")) {
  const names = [];
  const since = new Map();
  const others = new Map();
  let other = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("## ")) {
      const [name, like] = line.slice(3).split(" like ");
      other = like ? { like, without: new Set() } : null;
      if (other) others.set(name, other);
      else names.push(name);
    } else if (line && !line.startsWith("#")) {
      const [method, path, ...inputs] = line.replace(/^- /, "").split(" ");
      const address = plain(method, path);
      if (other) other.without.add(address);
      else for (const what of inputs.length ? inputs.map((input) => `${address} ${input}`) : [address]) since.set(what, names.length - 1);
    }
  }
  return { names, since, others };
}

const NUMBER = /^(\d+)\.(\d+)\.(\d+)$/;
const isUpTo = (one, other) => {
  const at = one.findIndex((part, index) => part !== other[index]);
  return at < 0 || one[at] < other[at];
};
const numbers = (name) => NUMBER.exec(name)?.slice(1).map(Number);

/** The place of a version in the list. One nobody knows counts as the newest. */
function placeOf({ names }, version) {
  const exact = names.indexOf(version);
  if (exact >= 0) return exact;
  const wanted = numbers(version);
  return wanted ? names.findLastIndex((name) => numbers(name) && isUpTo(numbers(name), wanted)) : names.length;
}

/**
 * null when a forum with that version has the address (and takes that input),
 * or else the version it came with. Something the list doesn't know is there.
 */
export function missingSince(list, version, method, path, input) {
  // A copy of the forum may put its own mark behind the version: 5.97.0+my.fork
  const [clean] = version.split("+");
  const other = list.others.get(clean);
  const address = plain(method, path);
  const came = Math.max(...[address, input && `${address} ${input}`].map((what) => list.since.get(what) ?? -1));
  return other?.without.has(address) || came > placeOf(list, other?.like ?? clean) ? list.names[Math.max(came, 0)] : null;
}

/** "that came with 5.39.0", or "that came after 5.1XTENDED". */
export const cameWith = (name) => (name.startsWith("after ") ? `came ${name}` : `came with ${name}`);
