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

// Adds up what the parts of the browser check touched (scripts/e2e-coverage.ts
// runs it once every part is done). An action nobody tried has to be in
// tests/e2e/not-covered.json with its reason, or the check fails: a new
// button can't ship without a check, and nothing is skipped quietly.
export interface PartCoverage {
  readonly tallies: readonly { readonly kind: string; readonly total: number }[];
  readonly missing: readonly string[];
}
export interface Verdict {
  /** Never tried, and nobody said why. These fail the check. */
  readonly unexplained: readonly string[];
  /** In the list, but tried after all (or gone): the line can go. */
  readonly outdated: readonly string[];
  readonly lines: readonly string[];
}

export function judgeCoverage(parts: readonly PartCoverage[], reasons: Readonly<Record<string, string>>): Verdict {
  const [first, ...rest] = parts;
  if (!first) throw new Error("no part left its list of what it touched");
  // Untouched by the whole check = untouched by every part.
  const others = rest.map((part) => new Set(part.missing));
  const missing = first.missing.filter((key) => others.every((part) => part.has(key)));
  const lines = first.tallies.map(({ kind, total }) => {
    const left = missing.filter((key) => key.startsWith(`${kind} `)).length;
    return `touched ${kind}: ${total - left} of ${total}`;
  });
  const untouched = new Set(missing);
  return {
    unexplained: missing.filter((key) => !reasons[key]?.trim()),
    outdated: Object.keys(reasons).filter((key) => !untouched.has(key)),
    lines,
  };
}
