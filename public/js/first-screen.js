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

// First screen hand-over (api/first-screen.ts). The worker paints the first
// posts into <main>; the first route render keeps them on screen until it
// puts its own content in, then drops them in that same step (a
// MutationObserver runs before the next paint), so there is no blank flash
// between the server's posts and the app's.

let used = false;

                              
const fieldsOf = (nodes                 )          =>
  nodes.flatMap((node) => Array.from((node                       ).querySelectorAll?.       ("input[id]") ?? []));

// The sign-in form is typed into before the app is up: what's in it, and the
// cursor, move to the app's own form. The app's own values always win.
export function carryTyping(old                 , fresh                 , active                 = globalThis.document?.activeElement ?? null)       {
  const targets = new Map(fieldsOf(fresh).map((field) => [field.id, field]));
  for (const field of fieldsOf(old)) {
    const target = targets.get(field.id);
    if (!target) continue;
    if (field.value && !target.value) target.value = field.value;
    if (field !== active) continue;
    const { selectionStart, selectionEnd } = field;
    target.focus();
    if (selectionStart !== null && target.value === field.value) target.setSelectionRange(selectionStart, selectionEnd);
  }
}

// holdFirstScreen(main) -> true when main still shows the server's first
// screen and the caller should NOT clear main; only ever true once.
export function holdFirstScreen(main             , Observer                          = MutationObserver)          {
  if (used) return false;
  used = true;
  if (!main.querySelector(":scope > [data-first-screen]")) return false;
  const old = Array.from(main.childNodes);
  const observer = new Observer((records) => {
    const added = records.some((record) => Array.from(record.addedNodes).some((node) => !old.includes(node             )));
    const cleared = old.every((node) => node.parentNode !== main);
    if (!added && !cleared) return;
    observer.disconnect();
    carryTyping(old, Array.from(main.childNodes).filter((node) => !old.includes(node)));
    for (const node of old) if (node.parentNode === main) node.remove();
  });
  observer.observe(main, { childList: true });
  return true;
}

export function resetFirstScreenForTests()       {
  used = false;
}
