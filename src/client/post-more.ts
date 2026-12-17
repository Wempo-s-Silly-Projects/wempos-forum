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

// Per-post "More" (⋯) menu (v5.95, owner plan items 1 and 6): feed cards and
// replies keep Like, Reply and Quote in sight; copy link, read aloud, quote
// card, bookmark, subscribe, mute, report, edit and delete move, unchanged,
// into one WAI-ARIA menu button. Controls keep their data-action, so the
// page's one click handler still reaches them. The thread page's root card
// keeps its grouped More (thread-actions.js) instead. Page view only: nothing
// is stored or fetched here.
import { t } from "./i18n.ts";
import { vendorIcon } from "./icons.ts";

export const MOVED_ACTION_LABEL = "threadActions.more";
const MOVED_CLASSES = Object.freeze(["copy-link-wrap", "quote-card-action", "bookmark-toggle",
  "subscribe-toggle", "thread-mute-toggle"]);
const MOVED_ACTIONS = Object.freeze(new Set(["report", "edit-post", "delete-post"]));
// Toggles become menuitemcheckbox; inside role=menu their state is
// aria-checked alone (v5.96.0: aria-pressed is not valid on menu items).
const CHECKBOX_CLASSES = Object.freeze(["bookmark-toggle", "subscribe-toggle", "thread-mute-toggle"]);
// Worded controls get an icon so every row of the menu reads the same way.
const ADDED_ICONS = Object.freeze({ "quote-card-action": "message-square-quote", "thread-mute-toggle": "bell-off" });

// A control in a card's action row (fake DOMs in tests may omit dataset).
type MenuNode = Element & { dataset?: DOMStringMap };

interface MenuController {
  open(index: number): void;
  close(returnFocus: boolean): void;
}

// Keys on the toggle that open the menu, and the item each one focuses.
const OPEN_KEYS: Readonly<Record<string, number>> = Object.freeze({ Enter: 0, " ": 0, ArrowDown: 0, ArrowUp: -1 });

let menuSerial = 0;
let openMenu: MenuController | null = null;

const classesOf = (node: MenuNode | null | undefined): string[] => String(node?.className ?? "").split(/\s+/);
const hasClass = (node: MenuNode | null | undefined, names: readonly string[]): boolean =>
  classesOf(node).some((name) => names.includes(name));
const isRiskyAction = (node: MenuNode): boolean => {
  const action = node.dataset?.action;
  return action !== undefined && MOVED_ACTIONS.has(action);
};
const isMoved = (node: MenuNode): boolean => hasClass(node, MOVED_CLASSES) || isRiskyAction(node);
const isButtonNode = (node: Element): node is HTMLButtonElement => node.tagName === "BUTTON";
const buttonOf = (node: MenuNode): HTMLButtonElement | null => (isButtonNode(node) ? node : node.querySelector("button"));
const actionRowOf = (card: Element | null | undefined): Element | null =>
  Array.from(card?.children ?? []).find((node) => hasClass(node, ["post-actions"])) ?? null;
const menuItems = (menu: ParentNode): HTMLButtonElement[] => Array.from(menu.querySelectorAll("button"))
  .filter((node) => String(node.getAttribute("role") ?? "").startsWith("menuitem") && !node.disabled);

interface AttributeNode {
  getAttribute(name: string): string | null;
  parentNode: unknown;
}

const isAttributeNode = (node: unknown): node is AttributeNode =>
  typeof node === "object" && node !== null && typeof Reflect.get(node, "getAttribute") === "function";

function itemFrom(event: Event): AttributeNode | null {
  let node: unknown = event.target;
  while (isAttributeNode(node)) {
    if (String(node.getAttribute("role") ?? "").startsWith("menuitem")) return node;
    node = node.parentNode;
  }
  return null;
}

// One menu row: the control itself (or its wrapper with role="none"); a
// wrapper's live status leaves the menu so it is still announced once the
// menu closes.
function addItem(document: Document, wrap: HTMLElement, menu: HTMLElement, node: MenuNode): void {
  const button = buttonOf(node);
  if (!button) return;
  if (node !== button) {
    node.setAttribute("role", "none");
    for (const status of Array.from(node.children).filter((child) => child.getAttribute("role") === "status")) {
      wrap.append(status);
    }
  }
  const checkbox = hasClass(node, CHECKBOX_CLASSES);
  button.setAttribute("role", checkbox ? "menuitemcheckbox" : "menuitem");
  if (checkbox) {
    button.setAttribute("aria-checked", String(button.getAttribute("aria-pressed") === "true"));
    button.removeAttribute("aria-pressed");
  }
  button.tabIndex = -1;
  const added = Object.entries(ADDED_ICONS).find(([name]) => hasClass(node, [name]));
  if (added) button.replaceChildren(vendorIcon(document, added[1]), document.createTextNode(button.textContent ?? ""));
  menu.append(node);
}

function createMenuButton(document: Document): { wrap: HTMLDivElement; menu: HTMLDivElement } {
  menuSerial += 1;
  const id = "post-more-" + menuSerial;
  const wrap = document.createElement("div");
  wrap.className = "post-more";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "button button-quiet icon-button post-more-toggle";
  toggle.id = id + "-toggle";
  toggle.setAttribute("aria-haspopup", "menu");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", id);
  toggle.setAttribute("aria-label", t(MOVED_ACTION_LABEL));
  toggle.title = t(MOVED_ACTION_LABEL);
  toggle.append(vendorIcon(document, "ellipsis"));
  const menu = document.createElement("div");
  menu.className = "post-more-menu";
  menu.id = id;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-labelledby", toggle.id);
  menu.hidden = true;
  wrap.append(toggle, menu);
  wireMenu(document, wrap, toggle, menu);
  return { wrap, menu };
}

function wireMenu(document: Document, wrap: HTMLElement, toggle: HTMLButtonElement, menu: HTMLElement): void {
  const isOpen = () => toggle.getAttribute("aria-expanded") === "true";
  const onOutside = (event: MouseEvent) => {
    // Every click target in a document is a Node.
    if (!wrap.contains(event.target as Node | null)) controller.close(false);
  };
  const controller: MenuController = {
    open(index: number) {
      if (openMenu && openMenu !== controller) openMenu.close(false);
      openMenu = controller;
      menu.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      document.addEventListener?.("click", onOutside);
      const list = menuItems(menu);
      list.at(index)?.focus();
    },
    close(returnFocus: boolean) {
      menu.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
      document.removeEventListener?.("click", onOutside);
      if (openMenu === controller) openMenu = null;
      if (returnFocus) toggle.focus();
    },
  };
  toggle.addEventListener("keydown", (event: KeyboardEvent) => {
    const index = OPEN_KEYS[event.key];
    if (index !== undefined) {
      event.preventDefault();
      controller.open(index);
    } else if (event.key === "Escape" && isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      controller.close(true);
    }
  });
  // detail 0 = the click a key press synthesizes after keydown already opened.
  toggle.addEventListener("click", (event: MouseEvent) => {
    if (isOpen() && event.detail === 0) return;
    if (isOpen()) controller.close(false);
    else controller.open(0);
  });
  menu.addEventListener("keydown", (event: KeyboardEvent) => roveOrClose(event, menu, controller));
  // Choosing an item closes the menu first; the page's click handler then
  // runs the action, and any dialog it opens hands focus back to More.
  menu.addEventListener("click", (event: MouseEvent) => {
    if (itemFrom(event)) controller.close(true);
  });
  wrap.addEventListener("focusout", (event: FocusEvent) => {
    // A focus target is always a Node.
    if (isOpen() && event.relatedTarget && !wrap.contains(event.relatedTarget as Node)) controller.close(false);
  });
}

function roveOrClose(event: KeyboardEvent, menu: HTMLElement, controller: MenuController): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    controller.close(true);
    return;
  }
  if (event.key === "Tab") {
    controller.close(false);
    return;
  }
  const list = menuItems(menu);
  const item = itemFrom(event);
  const index = list.findIndex((button) => button === item);
  const steps: Readonly<Record<string, number>> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: list.length - 1 };
  const next = steps[event.key];
  if (next === undefined || !list.length) return;
  event.preventDefault();
  list[(next + list.length) % list.length]?.focus();
}

// organizePostActions(document, card) moves the card's secondary controls
// into a ⋯ menu at the end of its action row. Returns the menu wrapper, or
// null when the card has nothing to move.
export function organizePostActions(document: Document, card: Element | null | undefined): HTMLDivElement | null {
  const row = actionRowOf(card);
  if (!row) return null;
  const moved = Array.from(row.children).filter(isMoved);
  if (!moved.length) return null;
  const { wrap, menu } = createMenuButton(document);
  // Everyday items first; report, edit and delete sit below a divider.
  const isRisky = isRiskyAction;
  const everyday = moved.filter((node) => !isRisky(node));
  const risky = moved.filter(isRisky);
  for (const node of everyday) addItem(document, wrap, menu, node);
  if (everyday.length && risky.length) {
    const divider = document.createElement("div");
    divider.className = "post-more-divider";
    divider.setAttribute("role", "separator");
    menu.append(divider);
  }
  for (const node of risky) addItem(document, wrap, menu, node);
  row.append(wrap);
  return wrap;
}
