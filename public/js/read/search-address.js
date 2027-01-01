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

// The addresses of both search pages, and finding the words in what they found.
import { pageModuleOn } from "../core/site.js";
import { SEARCH_SINCE, SEARCH_SORTS } from "../shared/routes.js";

const chosen = (list, value) => (list.includes(value) && value !== list[0] ? value : null);
const query = (values) => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== null && value !== undefined));

/** What the filters add to an address. */
export const searchFilters = ({ since, sort } = {}) => ({ since: chosen(SEARCH_SINCE, since), sort: chosen(SEARCH_SORTS, sort) });
/** The quick search: people, replies and posts. */
export const searchAddress = (q, filters) => `/?${query({ q, ...searchFilters(filters) })}`;
/** The one that looks through every word (module "search"). */
export const fullSearchAddress = (q, sort) => `/search?${query({ q, sort: chosen(SEARCH_SORTS, sort) })}`;
/** Where a search box leads: the page with every word where there is one. */
export const searchPageAddress = (q) => (pageModuleOn("search") ? fullSearchAddress : searchAddress)(q);
export const apiQuery = query;

/** Cuts a text around what was searched: [{ text, hit }]. */
export function highlightParts(text, needle) {
  const [all, small, word] = [String(text ?? ""), String(text ?? "").toLowerCase(), String(needle ?? "").trim().toLowerCase()];
  // A few letters get longer in lower case, and then the places don't fit any more.
  if (!word || small.length !== all.length) return all ? [{ text: all, hit: false }] : [];
  const parts = [];
  let from = 0;
  for (let at = small.indexOf(word); at !== -1; at = small.indexOf(word, from)) {
    if (at > from) parts.push({ text: all.slice(from, at), hit: false });
    from = at + word.length;
    parts.push({ text: all.slice(at, from), hit: true });
  }
  if (from < all.length) parts.push({ text: all.slice(from), hit: false });
  return parts;
}

/** The same for several words. */
export const highlightTerms = (text, terms) => terms.reduce(
  (parts, term) => parts.flatMap((part) => (part.hit ? part : highlightParts(part.text, term))), text ? [{ text: String(text), hit: false }] : []);
