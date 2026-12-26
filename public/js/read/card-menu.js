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

// The "..." menu on a card. Like, Reply and Quote stay in sight; the rest of
// the buttons move in here as they are, so they do what they always did.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { menuIcon } from "../core/icons.js";

const EVERYDAY = ".copy-link-wrap, .quote-card-action, .bookmark-toggle, .subscribe-toggle, .thread-mute-toggle";
// These come last, under a line.
const RISKY = "[data-action='report'], [data-action='edit-post'], [data-action='delete-post']";
const SWITCHES = ".bookmark-toggle, .subscribe-toggle, .thread-mute-toggle";
// Buttons with words get a picture too, so every row reads the same way.
const EXTRA_ICONS = [[".quote-card-action", "message-square-quote"], [".thread-mute-toggle", "bell-off"]];
const ITEMS = "button[role^='menuitem']:not(:disabled)";

let made = 0;
let closeOpen = null;

function toMenuItem(node, wrap) {
  const button = node.matches("button") ? node : node.querySelector("button");
  if (node !== button) {
    node.setAttribute("role", "none");
    // What it says afterwards ("copied!") has to stay visible once the menu is closed.
    wrap.append(...node.querySelectorAll(":scope > [role='status']"));
  }
  if (node.matches(SWITCHES)) {
    button.setAttribute("role", "menuitemcheckbox");
    button.setAttribute("aria-checked", String(button.getAttribute("aria-pressed") === "true"));
    button.removeAttribute("aria-pressed");
  } else button.setAttribute("role", "menuitem");
  button.tabIndex = -1;
  const extra = EXTRA_ICONS.find(([selector]) => node.matches(selector));
  if (extra) button.prepend(menuIcon(extra[1]));
  return node;
}

function wire(wrap, toggle, menu) {
  const isOpen = () => !menu.hidden;
  const outside = ({ target }) => { if (!wrap.contains(target)) close(); };
  function close(backToButton = false) {
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    document.removeEventListener("click", outside);
    if (closeOpen === close) closeOpen = null;
    if (backToButton) toggle.focus();
  }
  function open(index) {
    if (closeOpen !== close) closeOpen?.();
    closeOpen = close;
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    document.addEventListener("click", outside);
    [...menu.querySelectorAll(ITEMS)].at(index)?.focus();
  }
  toggle.addEventListener("click", () => (isOpen() ? close() : open(0)));
  wrap.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) {
      event.stopPropagation();
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") close();
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (isOpen()) move(menu, event);
      else open(event.key === "ArrowUp" || event.key === "End" ? -1 : 0);
    }
  });
  // Closed first: a question the button asks gives the keyboard back to the "..." button.
  menu.addEventListener("click", ({ target }) => { if (target.closest("[role^='menuitem']")) close(true); });
  wrap.addEventListener("focusout", ({ relatedTarget }) => { if (isOpen() && relatedTarget && !wrap.contains(relatedTarget)) close(); });
}

function move(menu, { key, target }) {
  const items = [...menu.querySelectorAll(ITEMS)];
  const at = items.indexOf(target.closest("[role^='menuitem']"));
  const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[key];
  items[(next + items.length) % items.length]?.focus();
}

/** Moves a card's extra buttons into a menu at the end of its row. */
export function addMenu(card) {
  const row = card.querySelector(":scope > .post-actions");
  const pick = (selector) => [...row.children].filter((node) => node.matches(selector));
  const [everyday, risky] = [pick(EVERYDAY), pick(RISKY)];
  if (!everyday.length && !risky.length) return;
  made += 1;
  const id = `post-more-${made}`;
  const label = t("threadActions.more");
  const toggle = el("button", {
    type: "button", id: `${id}-toggle`, class: "button button-quiet icon-button post-more-toggle",
    "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": id, "aria-label": label, title: label,
  }, menuIcon("ellipsis"));
  const menu = el("div", { id, class: "post-more-menu", role: "menu", "aria-labelledby": toggle.id, hidden: true });
  const wrap = el("div", { class: "post-more" }, toggle, menu);
  menu.append(...everyday.map((node) => toMenuItem(node, wrap)));
  if (everyday.length && risky.length) menu.append(el("div", { class: "post-more-divider", role: "separator" }));
  menu.append(...risky.map((node) => toMenuItem(node, wrap)));
  wire(wrap, toggle, menu);
  row.append(wrap);
}
