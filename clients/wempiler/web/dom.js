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

// Runs a screen in a browser as it is, to try it without building an app.
// `act` sends what was clicked to whoever listens with onAct().
const { document, Node } = globalThis;

// What's in a text box goes along as the last value, like in an app.
let typed = [];
let listener = () => {};
export const onAct = (next) => { listener = next; };
export const act = new Proxy({}, { get: (_, name) => (...given) => listener({ do: name, with: [...given, ...typed] }) });

const skipped = (value) => value === null || value === undefined || value === false;

function listen(node, event, handler) {
  if (!["enter", "input", "select"].includes(event)) {
    return node.addEventListener(event, (happened) => {
      // A button on a card that is a button itself only does its own thing.
      happened.stopPropagation();
      if (event === "contextmenu") happened.preventDefault();
      handler();
    });
  }
  return node.addEventListener(event === "enter" ? "keydown" : event, (happened) => {
    const sends = happened.key === "Enter" && !happened.isComposing && (node.tagName !== "TEXTAREA" || happened.ctrlKey || happened.metaKey);
    if (event === "enter" && !sends) return;
    typed = [event === "select" ? node.value.slice(node.selectionStart, node.selectionEnd) : node.value];
    handler();
    typed = [];
  });
}

export function el(tag, { on, text, class: classes, style, ...options } = {}, ...children) {
  const node = document.createElement(tag);
  if (!skipped(classes)) node.className = classes;
  Object.assign(node.style, style);
  for (const [name, value] of Object.entries(options)) if (!skipped(value)) node.setAttribute(name, value === true ? "" : value);
  for (const [event, handler] of Object.entries(on ?? {})) listen(node, event, handler);
  node.append(...[text, ...children].flat(Infinity).filter((child) => !skipped(child)).map((child) => (child instanceof Node ? child : String(child))));
  return node;
}
