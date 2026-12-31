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

// A toolbar button that opens a small panel under the toolbar (the emoji and
// the canned replies). What's in it is fetched when it opens. Escape or a
// click somewhere else closes it, and so does pressing the button while it's
// still loading.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

let count = 0;

/**
 *   name        the panel's class and the start of the ones inside: `${name}-search`...
 *   sign        what the button shows; label and tooltip say what it does
 *   title       the panel's name
 *   load()      what the panel needs
 *   draw(answer, close)   what's in the panel, a list of elements
 *   failed(error)         what to say when load() didn't work
 */
export function popupButton({ name, sign, label, tooltip = label, title, buttonClass, load, draw, failed }) {
  const id = `${name}-${count += 1}`;
  let panel = null;
  let waiting = null;
  let open = new AbortController();

  const button = el("button", {
    type: "button", class: `composer-tool ${buttonClass}`, "aria-label": label, title: tooltip, "aria-haspopup": "dialog", "aria-expanded": "false",
    on: { mousedown: (event) => event.preventDefault(), click: () => (panel || waiting ? close() : show()) },
  }, sign);

  function close(backToButton = false) {
    waiting = null;
    panel?.remove();
    panel = null;
    open.abort();
    button.setAttribute("aria-expanded", "false");
    for (const attribute of ["aria-controls", "aria-busy"]) button.removeAttribute(attribute);
    if (backToButton) button.focus();
  }

  function mount(className, focusOn, ...content) {
    panel = el("div", { id, class: className, role: "dialog", "aria-label": title }, ...content);
    panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    });
    button.closest(".composer-toolbar").after(panel);
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-controls", id);
    // Only while it's open, so nothing is left behind on the page.
    open = new AbortController();
    const { signal } = open;
    document.addEventListener("mousedown", (event) => { if (!panel.contains(event.target) && !button.contains(event.target)) close(); }, { signal });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !event.defaultPrevented) close(); }, { signal });
    panel.querySelector(focusOn)?.focus();
  }

  function showFailure(error) {
    mount(`${name} ${name}-failed`, `.${name}-retry`,
      el("p", { class: `${name}-empty`, role: "alert", text: failed(error) }),
      el("button", { type: "button", class: `button button-secondary ${name}-retry`, icon: "refresh-cw", text: t("common.retry"), on: { click: () => { close(); show(); } } }));
  }

  async function show() {
    const mine = {};
    waiting = mine;
    button.setAttribute("aria-busy", "true");
    const [answer, error] = await load().then((value) => [value, null], (reason) => [null, reason]);
    if (waiting !== mine) return;
    waiting = null;
    button.removeAttribute("aria-busy");
    // The page changed in the meantime.
    if (!button.isConnected) return;
    if (error) showFailure(error);
    else mount(name, `.${name}-search`, draw(answer, close));
  }

  return button;
}
