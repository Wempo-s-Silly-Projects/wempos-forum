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

// Checks the licence of every installed package, plugins and themes included
// (`pnpm lint:licenses`).
//
// Wempo's rule (2026-12-31):
// - OSI approved, and the FSF calls it free or says nothing: yes.
// - Neither the OSI nor the FSF approves it: no.
// - The FSF rejects it: no, even when the OSI approves it.
// - It must also work together with AGPL-3.0, the forum's own licence.
// Before adding one, look it up on https://spdx.org/licenses/ (OSI) and
// https://www.gnu.org/licenses/license-list.html (FSF; the SPDX marks miss some
// of its verdicts, such as MIT-0 and 0BSD). The FSF list also says which ones
// are compatible with GPLv3, and so with AGPLv3.

import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED = new Set([
  // OSI approved and on the FSF's free list
  "0BSD", "AGPL-3.0-only", "AGPL-3.0-or-later", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause",
  "GPL-3.0-or-later", "ISC", "LGPL-3.0-or-later", "MIT", "MIT-0", "MPL-2.0",
  // OSI approved, not on the FSF's list at all. It only asks you to pass on its
  // text or a link, so nothing in it clashes with AGPLv3.
  "BlueOak-1.0.0",
  // Free per the FSF, which advises against both for software, and not OSI
  // approved. The rule doesn't cover these; kept for now.
  "CC0-1.0", "CC-BY-4.0",
]);

// Reads an SPDX expression. AND binds tighter than OR; anything it can't read,
// WITH exceptions included, is refused.
export function isAllowed(expression) {
  const tokens = String(expression ?? "").match(/[()]|[^\s()]+/g) ?? [];
  let position = 0;
  const take = (token) => tokens[position] === token && ++position > 0;
  const group = () => {
    if (!take("(")) return ALLOWED.has(tokens[position++]);
    const inside = either();
    return take(")") && inside;
  };
  const both = () => {
    let ok = group();
    while (take("AND")) ok = group() && ok;
    return ok;
  };
  const either = () => {
    let ok = both();
    while (take("OR")) ok = both() || ok;
    return ok;
  };
  const ok = either();
  return ok && position === tokens.length;
}

// `report` is what `pnpm licenses list --json` prints: licence -> packages.
export function findProblems(report) {
  const packages = Object.values(report).flat();
  if (packages.length === 0) throw new Error("pnpm licenses found no packages. Run pnpm install first.");
  return packages
    .filter(({ license }) => !isAllowed(license))
    .map(({ name, versions, license }) => `${name}@${versions.join(", ")}: ${license ?? "no licence"}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const output = execFileSync("pnpm", ["--recursive", "licenses", "list", "--json"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const problems = findProblems(JSON.parse(output));
  if (problems.length > 0) {
    console.error(`${problems.join("\n")}\n${problems.length} package(s) have a licence our rule doesn't allow (scripts/check-licenses.js).`);
    process.exitCode = 1;
  }
}
