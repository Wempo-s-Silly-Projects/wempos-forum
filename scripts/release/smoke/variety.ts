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

// Which threads to open besides the first one. A fault can sit in one kind of
// thread only: with a poll, with a picture, in one board, from years ago. So
// this takes the few that differ most from each other.
import { record } from "./http.ts";
import type { Json } from "./judge.ts";

const MAX_LABEL_CHARS = 24;
const TEXT_MARKS: ReadonlyArray<readonly [string, RegExp]> = [
  ["picture", /!\[/], ["link", /https?:\/\//], ["code", /`/], ["quote", /^\s*>/m], ["mention", /@\w/], ["list", /^\s*(?:[-*]|\d+\.)\s/m],
  ["heading", /^#+\s/m], ["table", /^\|/m], ["spoiler", /\|\|/], ["emoji", /:\w+:/], ["math", /\$/], ["other script", /(?!\p{Script=Latin})\p{L}/u],
];
// Differ on every thread, so they say nothing about its kind.
const ALWAYS_NEW: ReadonlySet<string> = new Set(["id", "createdAt", "lastActivityAt", "updatedAt", "excerpt"]);

const size = (count: number): string => (count === 0 ? "0" : `10^${Math.floor(Math.log10(Math.abs(count)))}`);

function traitsOf(name: string, value: unknown): readonly string[] {
  if (value === null || value === undefined || value === false || value === "") return [];
  if (typeof value === "number") return [`${name}:${size(value)}`];
  if (typeof value === "string") return value.length <= MAX_LABEL_CHARS ? [`${name}:${value}`] : [name];
  if (Array.isArray(value)) return value.length ? [name] : [];
  const nested = record(value);
  // One level is enough: a poll, an author's badges, a solved mark.
  return nested ? [name, ...Object.entries(nested).filter(([, inner]) => inner === true).map(([inner]) => `${name}.${inner}`)] : [name];
}

export function traits(post: Json): ReadonlySet<string> {
  const text = typeof post.body === "string" ? post.body : "";
  return new Set([
    ...Object.entries(post).filter(([name]) => name !== "body" && !ALWAYS_NEW.has(name)).flatMap(([name, value]) => traitsOf(name, value)),
    ...TEXT_MARKS.filter(([, pattern]) => pattern.test(text)).map(([name]) => `text:${name}`),
    `text:${size(text.length)}`, `year:${String(post.createdAt).slice(0, 4)}`,
  ]);
}

// Up to `count` posts; each one adds the most that the ones before it lack.
export function mostDifferent(posts: readonly Json[], count: number, already: readonly Json[] = []): readonly Json[] {
  const kinds = new Map(posts.map((post) => [post, traits(post)]));
  const seen = new Set(already.flatMap((post) => [...traits(post)]));
  const chosen: Json[] = [];
  while (chosen.length < count) {
    const news = (post: Json): number => [...kinds.get(post) ?? []].filter((trait) => !seen.has(trait)).length;
    const best = posts.filter((post) => !chosen.includes(post)).reduce<Json | null>((a, b) => (a && news(a) >= news(b) ? a : b), null);
    if (!best || news(best) === 0) break;
    chosen.push(best);
    for (const trait of kinds.get(best) ?? []) seen.add(trait);
  }
  return chosen;
}
