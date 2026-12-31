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

// Help while you write: the website's own rules about length, capitals and
// names (public/js/write/limits.js, caps.js and mentions.js).
const MEMBER = 4750;
const STAFF = 50_000;
export const longestText = (role) => (["owner", "admin"].includes(role) ? STAFF : MEMBER);

const LETTERS = 12;
const SHARE = 0.7;
// Links, `code` and @names stay the way they were typed. Splitting on this
// puts them at the odd places.
const KEPT = /(https?:\/\/\S+|`[^`\n]*`|@[\w-]+)/gi;
const LONE_I = /(?<![\p{L}\p{N}_])i(?![\p{L}\p{N}_])/gu;

// Chinese, Arabic and many more have no capitals at all.
const hasCase = (letter) => letter.toLowerCase() !== letter.toUpperCase();

export function isShouting(text) {
  const letters = [...text.split(KEPT).filter((_, index) => index % 2 === 0).join(" ")].filter(hasCase);
  return letters.length >= LETTERS && letters.filter((letter) => letter === letter.toUpperCase()).length / letters.length >= SHARE;
}

/** "HI THERE. I AM HERE" -> "Hi there. I am here" */
export function sentenceCase(text) {
  let starting = true;
  const lower = (part) => [...part.toLowerCase()].map((letter) => {
    const first = starting && hasCase(letter);
    if (/[.!?\n]/.test(letter)) starting = true;
    else if (/\S/.test(letter)) starting = false;
    return first ? letter.toUpperCase() : letter;
  }).join("").replace(LONE_I, "I");
  return text.split(KEPT).map((part, index) => {
    if (index % 2 === 0) return lower(part);
    starting = false;
    return part;
  }).join("");
}

const MOST_NAMES = 6;
// The name itself, then names that start with it, then names that have it in them.
const closeness = (username, wanted) => (username === wanted ? 0 : username.startsWith(wanted) ? 1 : username.includes(wanted) ? 2 : 3);

/** The members somebody most likely means by the start of a name. */
export function bestNames(users, typed) {
  const wanted = typed.replace(/^@/, "").toLowerCase();
  return users.map(({ username }) => ({ username, tier: closeness(username.toLowerCase(), wanted) })).filter(({ tier }) => tier < 3)
    .sort((a, b) => a.tier - b.tier || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1))
    .slice(0, MOST_NAMES).map(({ username }) => username);
}
