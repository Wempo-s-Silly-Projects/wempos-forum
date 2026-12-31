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

// What the tests send that nobody should.
export const SEED = 522;

export const ODD_TEXT = ["", " ", "constructor", "__proto__", "null", "-1", "1e999", "9".repeat(30), "0x10", "\u0000", " \u0000b", "a\u0000b", "\uD800", "%", "%E0%A4%A", "../..", "' OR 1=1 --", "x".repeat(5000)];
export const ODD_VALUES = [...ODD_TEXT, null, true, false, 0, -1, 1.5, 1e308, 2 ** 53, [], [[]], [null], ["x", 1, {}], {}, { id: 1 }, { length: 5 }, { toString: 1 }];

/** Takes turns through a list, so every value gets used and every run is the same. */
export function turns(list, start = 0) {
  let next = SEED + start;
  return () => list[(next += 7) % list.length];
}
