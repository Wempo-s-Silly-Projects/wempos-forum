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

// Keyboard shortcuts that work on every page: g h goes home, g c opens or
// closes the chat, / goes to the search box, ? shows them all. They're single
// letters, so there's a switch to turn them off (WCAG 2.1.4).
import { el, isPickingWord, isTyping } from "./dom.js";
import { t } from "./i18n.js";
import { device } from "./storage.js";

const PREF = "forum-global-keys";
const SECOND_KEY_MS = 1000;
const GLOBAL_ROWS = ["ux.keysHome", "ux.keysChat", "ux.keysSearch", "ux.keysHelp"];
const PAGE_ROWS = ["shortcuts.posts", "shortcuts.submit", "shortcuts.images", "shortcuts.mentions", "shortcuts.close"];

const keysOn = () => device.get(PREF) !== "off";
const rows = (keys) => keys.map((key) => el("li", { text: t(key) }));

/** The folded list of shortcuts, for a menu or a page. */
export const shortcutSheet = () => el("details", { class: "shortcut-sheet" },
  el("summary", { text: t("shortcuts.title") }), el("ul", { class: "shortcut-sheet-list" }, rows(PAGE_ROWS)));

function helpDialog() {
  const toggle = el("input", { type: "checkbox", class: "shortcut-help-toggle", checked: keysOn(), on: { change: () => device.set(PREF, toggle.checked ? "on" : "off") } });
  const dialog = el("dialog", { class: "shortcut-help", "aria-labelledby": "shortcut-help-title" },
    el("h2", { id: "shortcut-help-title", text: t("shortcuts.title") }),
    el("ul", { class: "shortcut-help-list" }, rows([...GLOBAL_ROWS, ...PAGE_ROWS])),
    el("label", { class: "shortcut-help-switch" }, toggle, " " + t("ux.keysToggle")),
    el("button", { type: "button", class: "button button-secondary shortcut-help-close", text: t("common.close"), on: { click: () => dialog.close() } }));
  return dialog;
}

let help = null;
// A dialog gives the focus back by itself when it closes.
function showHelp() {
  if (!help) {
    help = helpDialog();
    document.body.append(help);
  }
  if (!help.open) help.showModal();
}

function toSearch() {
  const box = document.querySelector("#search-query");
  box?.focus();
  box?.select();
}

/** Two keys in a row, or one: which shortcut is it? Answers a function that takes each key. */
export function createKeyReader(shortcuts) {
  let first = null;
  return (key, now = Date.now()) => {
    const pair = first && now - first.at <= SECOND_KEY_MS ? `${first.key} ${key}` : null;
    first = null;
    if (pair && Object.hasOwn(shortcuts, pair)) return pair;
    if (Object.hasOwn(shortcuts, key)) return key;
    if (Object.keys(shortcuts).some((name) => name.startsWith(`${key} `))) first = { key, at: now };
    return null;
  };
}

export function startKeys({ navigate }) {
  const shortcuts = {
    "g h": () => navigate("/"),
    "g c": () => document.querySelector(".chat-widget-launcher")?.click(),
    "/": toSearch,
    "?": showHelp,
  };
  const read = createKeyReader(shortcuts);
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (["Shift", "AltGraph"].includes(event.key) || isPickingWord(event) || isTyping(event.target) || !keysOn()) return;
    // Caps Lock makes capitals; they count too.
    const name = read(event.key.length === 1 ? event.key.toLowerCase() : event.key);
    if (!name) return;
    event.preventDefault();
    shortcuts[name]();
  });
}
