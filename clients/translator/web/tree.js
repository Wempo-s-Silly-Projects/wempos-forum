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

// The same el() as dom.js, but it answers plain data instead of a page. Tests
// use it to know what JavaScript itself makes of a screen, so every
// translation can be held against it.
const skipped = (value) => value === null || value === undefined || value === false;

let calls = null;
/** act.openPost(5): remembered while a handler runs, so it can be written down. */
export const act = new Proxy({}, {
  get: (_, name) => (...given) => {
    if (!calls) throw new Error(`act.${name} only works inside a handler`);
    calls.push({ do: name, with: given });
  },
});

function whatItDoes(handler) {
  calls = [];
  try {
    handler();
    return calls;
  } finally {
    calls = null;
  }
}

export function el(tag, { on, text, ...options } = {}, ...children) {
  return {
    tag,
    props: Object.fromEntries(Object.entries(options).filter(([, value]) => !skipped(value))),
    on: Object.fromEntries(Object.entries(on ?? {}).map(([event, handler]) => [event, whatItDoes(handler)])),
    children: [text, ...children].flat(Infinity).filter((child) => !skipped(child) && child !== "").map((child) => (typeof child === "object" ? child : String(child))),
  };
}
