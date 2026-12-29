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

// This browser's own storage. It can be blocked (private windows), and then
// everything still works, just without remembering.

const area = (name) => {
  try {
    return globalThis[name] ?? null;
  } catch {
    return null;
  }
};

const store = (name) => ({
  get(key) {
    try {
      return area(name)?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      area(name)?.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      area(name)?.removeItem(key);
    } catch {
      // Nothing was stored either.
    }
  },
  /** Forgets every key that starts like this. */
  removeAll(prefix) {
    try {
      const storage = area(name);
      const keys = Array.from({ length: storage?.length ?? 0 }, (_, index) => storage.key(index));
      for (const key of keys) if (key.startsWith(prefix)) storage.removeItem(key);
    } catch {
      // Nothing was stored either.
    }
  },
});

/** Stays in this browser. */
export const device = Object.freeze(store("localStorage"));
/** Gone with the tab. */
export const tab = Object.freeze(store("sessionStorage"));
