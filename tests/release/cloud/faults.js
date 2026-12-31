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

// Ways Cloudflare itself can fail during a release.

export class Faults {
  #left = new Map();

  // The next `times` calls fail; Infinity for all of them.
  inject(fault, times = 1) {
    this.#left.set(fault, times);
  }

  clear() {
    this.#left.clear();
  }

  take(fault) {
    const left = this.#left.get(fault) ?? 0;
    if (left <= 0) return false;
    this.#left.set(fault, left - 1);
    return true;
  }

  check(fault, message) {
    if (this.take(fault)) throw new Error(message);
  }
}

export function lostAnswer(what) {
  return new DOMException(`${what}: the request timed out`, "TimeoutError");
}
