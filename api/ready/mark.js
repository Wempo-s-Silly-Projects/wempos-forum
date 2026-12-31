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
// Marks a request as "make the page for the ready-made files". Only code in
// this process can: the mark is not in the request, so no visitor can send it.
//
// A marked request gets what every guest gets: no like or view counts (they're
// left out for some countries, and a file is the same everywhere), nothing from
// the shared cache, and it counts as nobody's visit.
const marked = new WeakSet();

export function markReady(request) {
  marked.add(request);
  return request;
}

export const isMarkedReady = (request) => marked.has(request);

/** The mark goes along when a request is made out of another. */
export const passMark = (from, to) => (marked.has(from) ? markReady(to) : to);
