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

// CHANGELOG.md for a release. Production's file keeps its own release
// sections; what's new under development's [Unreleased] is added to the
// section of the version being shipped.

export interface Entry {
  // "Added", "Fixed", ... or "" for text above the first heading.
  readonly heading: string;
  readonly text: string;
}

const UNRELEASED = /^## \[Unreleased\]/i;
const DEFAULT_HEADING = "Changed";

interface Section {
  readonly from: number;
  readonly to: number;
}

// Lines of one "## " section, the title line included.
function section(lines: readonly string[], isTitle: (line: string) => boolean): Section | null {
  const from = lines.findIndex(isTitle);
  if (from === -1) return null;
  const next = lines.findIndex((line, at) => at > from && line.startsWith("## "));
  return { from, to: next === -1 ? lines.length : next };
}

// A bullet with the lines that belong to it, or a paragraph of its own.
export function unreleasedEntries(changelog: string): readonly Entry[] {
  const lines = changelog.split("\n");
  const found = section(lines, (line) => UNRELEASED.test(line));
  if (!found) throw new Error("CHANGELOG.md has no [Unreleased] section");
  const entries: Entry[] = [];
  let heading = "";
  let current: string[] = [];
  const flush = (): void => {
    const text = current.join("\n").trimEnd();
    if (text) entries.push({ heading, text });
    current = [];
  };
  for (const line of lines.slice(found.from + 1, found.to)) {
    const title = /^### (.+?)\s*$/.exec(line)?.[1];
    const startsNew = line.startsWith("- ") || (/^\S/.test(line) && current.at(-1) === "");
    if (title !== undefined || startsNew) flush();
    if (title !== undefined) heading = title;
    else if (line || current.length) current.push(line);
  }
  flush();
  return entries;
}

function flat(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

// What development added since the last release, minus what production's file
// already says (a fix that was shipped early, for example).
export function newEntries(development: string, lastReleased: string, production: string): readonly Entry[] {
  const before = new Set(unreleasedEntries(lastReleased).map(({ text }) => flat(text)));
  const shipped = flat(production);
  return unreleasedEntries(development).filter(({ text }) => !before.has(flat(text)) && !shipped.includes(flat(text)));
}

function withEntry(lines: readonly string[], isTitle: (line: string) => boolean, entry: Entry): readonly string[] {
  const place = section(lines, isTitle);
  if (!place) throw new Error("the release section went missing");
  const heading = `### ${entry.heading || DEFAULT_HEADING}`;
  const body = lines.slice(place.from, place.to);
  const at = body.findIndex((line) => line.trimEnd() === heading);
  if (at !== -1) {
    const first = place.from + at + (body[at + 1] === "" ? 2 : 1);
    return [...lines.slice(0, first), ...entry.text.split("\n"), ...lines.slice(first)];
  }
  // A new heading goes above the first one, below the section's intro.
  const firstHeading = body.findIndex((line) => line.startsWith("### "));
  const spot = firstHeading === -1 ? place.to : place.from + firstHeading;
  const gap = spot > 0 && lines[spot - 1] !== "" ? [""] : [];
  return [...lines.slice(0, spot), ...gap, heading, "", ...entry.text.split("\n"), "", ...lines.slice(spot)];
}

export function releaseChangelog(production: string, version: string, date: string, entries: readonly Entry[]): string {
  if (!entries.length) return production;
  const title = `## [${version}]`;
  const isTitle = (line: string): boolean => line === title || line.startsWith(`${title} - `);
  let lines: readonly string[] = production.split("\n");
  if (!section(lines, isTitle)) {
    const unreleased = section(lines, (line) => UNRELEASED.test(line));
    if (!unreleased) throw new Error("production's CHANGELOG.md has no [Unreleased] section");
    lines = [...lines.slice(0, unreleased.to), `${title} - ${date}`, "", ...lines.slice(unreleased.to)];
  }
  // Each one goes on top of its heading, so go backwards to keep their order.
  for (const entry of [...entries].reverse()) lines = withEntry(lines, isTitle, entry);
  return lines.join("\n");
}
