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

// The server can paint a page's first posts into it (api/first-screen.js).
// They stay on screen until the app has something to put there itself, so
// nothing goes blank in between.
const WAYS_IN = ["append", "prepend", "replaceChildren"];
let looked = false;

/** Moves what somebody typed, and where they were typing, to the app's own fields. */
function carryTyping(old, root) {
  for (const { field, isActive, start, end } of old) {
    const fresh = root.querySelector(`#${CSS.escape(field.id)}`);
    // The app's own field may start with other words than the painted one.
    if (!fresh || fresh.value !== field.defaultValue) continue;
    fresh.value = field.value;
    // Whatever listens to typing hears about it as well.
    fresh.dispatchEvent(new Event("input", { bubbles: true }));
    if (!isActive) continue;
    fresh.focus();
    if (start !== null) fresh.setSelectionRange(start, end);
  }
}

/**
 * True when `root` shows the server's first screen, on the first page only:
 * don't empty it then. The first thing that's put into root takes its place,
 * in the same step, so no code ever finds both.
 */
export function keepFirstScreen(root) {
  if (looked) return false;
  looked = true;
  const painted = root.querySelector(":scope > .first-screen");
  if (!painted) return false;
  for (const name of WAYS_IN) {
    root[name] = (...nodes) => {
      // From here on it's an ordinary element again.
      for (const own of WAYS_IN) delete root[own];
      const typed = [...painted.querySelectorAll("input[id]")].map((field) => ({
        field, isActive: field === document.activeElement, start: field.selectionStart, end: field.selectionEnd,
      }));
      painted.remove();
      root[name](...nodes);
      carryTyping(typed, root);
    };
  }
  return true;
}
