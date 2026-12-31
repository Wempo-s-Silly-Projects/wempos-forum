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

// The word filter's plain entries, looked up instead of tried one by one. An
// entry matches letters that may be stretched: "book" matches "bbooook" but
// not "bok". So a word is written down as its runs: "book" is the key "bok"
// with the counts [1, 2, 1], and a match has the same key and no lower count.

function runsOf(text) {
  let key = "";
  const counts = [];
  for (let i = 0; i < text.length; i++) {
    if (i > 0 && text[i] === text[i - 1]) {
      counts[counts.length - 1] += 1;
      continue;
    }
    key += text[i];
    counts.push(1);
  }
  return { key, counts };
}

const coveredBy = (needed, counts, from = 0) => needed.every((count, i) => counts[from + i] >= count);

/** The entries as { key, counts, length }, grouped by key. */
export function stretchedWords(skeletons) {
  const byKey = new Map();
  for (const skeleton of skeletons) {
    const { key, counts } = runsOf(skeleton);
    byKey.set(key, [...(byKey.get(key) ?? []), { key, counts, length: skeleton.length }]);
  }
  return byKey;
}

/** Is the whole text one entry of at least `minLength` letters? */
export function isStretchedWord(text, byKey, minLength = 0) {
  const { key, counts } = runsOf(text);
  return (byKey.get(key) ?? []).some((entry) => entry.length >= minLength && coveredBy(entry.counts, counts));
}

/** Is an entry anywhere inside the text? */
export function hasStretchedWord(text, byKey) {
  const { key, counts } = runsOf(text);
  for (const [wanted, entries] of byKey) {
    for (let at = key.indexOf(wanted); at !== -1; at = key.indexOf(wanted, at + 1)) {
      if (entries.some((entry) => coveredBy(entry.counts, counts, at))) return true;
    }
  }
  return false;
}
