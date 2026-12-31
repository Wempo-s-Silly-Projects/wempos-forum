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
// Where a topic's posts stood on the old forum. Its page 3 or reply 41 is
// counted in the order things were written, and here a reply's own replies come
// right after it (thread-pack.js). Most topics have the same order in both, and
// nothing is kept for those. For the rest there are runs, three numbers each:
//   [old place, place here, how many follow on from there, ...]
// Old places count from 1, or are the numbers Discourse and Flarum gave their
// posts. Places here count from 0, so the post's id is the topic's plus that.
// A place with no run was a post that didn't come over.

/** Runs kept for one topic at most. What lies behind them leads to the topic itself. */
const MAX_RUNS = 20_000;

/**
 * The runs, or null when both orders are the same. `posts` are { key, createdAt,
 * position?, order? }, the topic's first one first; `position` is the old
 * forum's own number and `order` what it sorts by when that isn't the time.
 * `placeOf(key)` answers the place here, or undefined for a post that stayed behind.
 */
export function runsOf(posts, placeOf) {
  const isNumbered = posts.some(({ position }) => position > 0);
  const first = posts[0].key;
  const by = ({ order, createdAt }) => order ?? createdAt;
  const sorted = isNumbered ? posts.filter(({ position }) => position > 0).toSorted((a, b) => a.position - b.position)
    : posts.toSorted((a, b) => (b.key === first) - (a.key === first) || by(a) - by(b) || (Number(a.key) - Number(b.key) || 0));
  const runs = [];
  for (const [index, { key, position }] of sorted.entries()) {
    const here = placeOf(key);
    if (here === undefined) continue;
    const old = isNumbered ? position : index + 1;
    const last = runs.length - 3;
    if (last >= 0 && runs[last] + runs[last + 2] === old && runs[last + 1] + runs[last + 2] === here) runs[last + 2] += 1;
    else runs.push(old, here, 1);
  }
  return runs.length === 3 && runs[0] === 1 && runs[1] === 0 ? null : runs.slice(0, MAX_RUNS * 3);
}

/** The places here from an old one on, `most` at most; the last one when nothing comes after. */
export function placesFrom(runs, old, most) {
  if (!runs) return Array.from({ length: most }, (_, n) => old - 1 + n);
  const places = [];
  for (let at = 0; at < runs.length && places.length < most; at += 3) {
    const [start, here, count] = runs.slice(at, at + 3);
    for (let skip = Math.max(0, old - start); skip < count && places.length < most; skip += 1) places.push(here + skip);
  }
  return places.length || !runs.length ? places : [runs.at(-2) + runs.at(-1) - 1];
}
