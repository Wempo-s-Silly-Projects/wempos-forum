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

// Which package a path in node_modules belongs to. Used by both recorders
// (trace-inputs.ts and program-trace.ts), so they put down the same names.

import { sep } from "node:path";

// Folders tools keep their own caches in.
const CACHES = new Set([".cache", ".mf"]);

const NAME = /^(?:@[\w.~-]+\/)?[\w~-][\w.~-]*$/;

// "name" for one the repo asks for itself, "?name" for one that came along with
// another, "*" when it can't be told, null when no package matters: a cache, or
// a folder of packages that was only walked through. `path` is the part after
// node_modules; `listed` says someone asked what is in it.
export function packageAt(path: string, listed: boolean): string | null {
  const parts = path.split(sep).filter((part) => part !== "");
  if (CACHES.has(parts[0] ?? "")) return null;
  const store = parts[0] === ".pnpm";
  // .pnpm/<name and version>/node_modules/<name>; .pnpm/node_modules/<name>
  // has what any package can find without listing it.
  const own = store && parts[1] !== "node_modules" ? /^(?:(@[^+@]+)\+)?([^@]+)@/.exec(parts[1] ?? "") : null;
  const inner = store ? parts.slice(parts[1] === "node_modules" ? 2 : 3) : parts;
  const name = inner.slice(0, inner[0]?.startsWith("@") ? 2 : 1).join("/");
  if (NAME.test(name)) return store ? `?${name}` : name;
  const owner = own ? `${own[1] === undefined ? "" : `${own[1]}/`}${own[2] ?? ""}` : "";
  if (NAME.test(owner)) return `?${owner}`;
  return !listed && /^(?:@[^/]*)?$/.test(name) && (!store || parts.length < 2 || parts[1] === "node_modules") ? null : "*";
}
