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

// Building pages. Text always goes in as text, so nothing anybody wrote can
// turn into markup.

const isNode = (value) => value instanceof Node;

/**
 * An element: el("a", { class: "button button-quiet", href: "/" }, "home").
 *   class, text       as they say
 *   data              { postId: 5 } -> data-post-id="5"
 *   icon              the icon in front of its words, by name (docs/svgkit-icons.md).
 *                     CSS draws it, so the words can change without losing it.
 *   on                { click: handler }
 *   value, checked, disabled, hidden, selected...  set as properties
 *   anything else     an attribute; null, undefined and false leave it out
 * Children can be elements, text, or nested lists; null and false are skipped.
 */
export function el(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(options)) {
    if (name === "value" || value === undefined || value === null) continue;
    if (name === "class") node.className = value;
    else if (name === "text") node.textContent = value;
    else if (name === "data") setData(node, value);
    else if (name === "icon") node.dataset.icon = value;
    else if (name === "on") listen(node, value);
    else if (PROPERTIES.has(name)) node[name] = value;
    else if (value !== false) node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false).map((child) => (isNode(child) ? child : String(child))));
  // Last: a <select> can only pick an option it has.
  if (options.value !== undefined && options.value !== null) node.value = options.value;
  return node;
}

const PROPERTIES = new Set(["checked", "disabled", "hidden", "selected", "required", "readOnly", "multiple", "open", "indeterminate"]);

function setData(node, data) {
  for (const [key, value] of Object.entries(data)) if (value !== undefined && value !== null) node.dataset[key] = value;
}

function listen(node, handlers) {
  for (const [event, handler] of Object.entries(handlers)) node.addEventListener(event, handler);
}

export const main = () => document.querySelector("#main-content");

/** The line under the header: what just happened, or what went wrong. No text clears it. */
export function setMessage(text = "", isError = false) {
  document.querySelector("#status-message").textContent = isError ? "" : text;
  document.querySelector("#error-message").textContent = isError ? text : "";
}

/** title: words, or { icon, text }. */
export const heading = (title, level = 1) => el(`h${level}`, { class: level === 1 ? "page-heading" : null, ...(typeof title === "string" ? { text: title } : title) });

/** A titled box. */
export const panel = (title, description = "", ...children) => el("section", { class: "panel" },
  heading(title, 2), description && el("p", { class: "muted", text: description }), ...children);

/** Holds a place on the page for something that comes later; nothing comes when it fails. */
export function later(parts) {
  const spot = el("div", { hidden: true });
  parts.then((nodes) => spot.replaceWith(...nodes), () => spot.remove());
  return spot;
}

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Scrolls to something and puts the keyboard focus there too. */
export function jumpTo(node, block = "start") {
  if (!node) return;
  if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1");
  node.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block });
  node.focus({ preventScroll: true });
}

const TYPING = ["INPUT", "TEXTAREA", "SELECT"];
export const isTyping = (target) => TYPING.includes(target?.tagName) || target?.isContentEditable === true;

// Safari says a key that picks a word (Japanese, Chinese, Korean) is code 229.
const IME_KEY = 229;
/** This Enter picks a word; it doesn't send. */
export const isPickingWord = (event) => event.isComposing || event.keyCode === IME_KEY;

/** Where the keyboard was, to put it back after the inside of `root` is rebuilt. */
export function keepFocus(root) {
  const active = document.activeElement;
  if (!active || active === root || !root.contains(active)) return () => {};
  const name = [...active.classList].find((token) => !token.startsWith("button"));
  const [start, end] = [active.selectionStart, active.selectionEnd];
  return () => {
    const again = name && root.querySelector(`.${CSS.escape(name)}`);
    if (!again || again.disabled) return;
    again.focus();
    if (typeof start === "number") again.setSelectionRange?.(start, end);
  };
}

/** A button that opens and closes a box. Escape closes it and goes back to the button. */
export function disclosure({ id, label, icon, wrapClass, toggleClass, panelClass }, ...content) {
  const box = el("div", { id, class: panelClass, hidden: true }, ...content);
  const toggle = el("button", { type: "button", class: toggleClass, icon, "aria-controls": id, "aria-expanded": "false" }, label);
  const setOpen = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    box.hidden = !open;
  };
  toggle.addEventListener("click", () => setOpen(box.hidden));
  const wrap = el("div", { class: wrapClass }, toggle, box);
  wrap.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || box.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
    toggle.focus();
  });
  return { wrap, toggle, box, setOpen };
}
