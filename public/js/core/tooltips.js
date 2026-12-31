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

// Small explanations for the badges next to a name ("New", "You"). Unlike a
// plain title they also show for the keyboard, stay while the pointer is on
// them, and Escape hides them (WCAG 1.4.13).
import { el } from "./dom.js";

const BADGES = ".role-badge[title], [data-tooltip]";
const GAP = 6;
const EDGE = 8;
const HIDE_AFTER_MS = 120;

const showing = new Map();
let made = 0;

// The title moves over, so the browser doesn't show its own on top.
function prepare(badge) {
  if (badge.title) {
    badge.dataset.tooltip = badge.title;
    badge.removeAttribute("title");
  }
  if (!badge.hasAttribute("tabindex") && !["BUTTON", "A"].includes(badge.tagName)) badge.tabIndex = 0;
}
export const prepareTooltips = (root) => root.querySelectorAll(BADGES).forEach(prepare);

/** Above the badge, or below when there's no room, and never off the side. */
export function tooltipPlace(badge, tip, width) {
  const above = badge.top - tip.height - GAP;
  const centred = badge.left + badge.width / 2 - tip.width / 2;
  return { left: Math.max(EDGE, Math.min(centred, width - tip.width - EDGE)), top: above >= 0 ? above : badge.bottom + GAP };
}

function hide(badge) {
  const entry = showing.get(badge);
  if (!entry) return;
  clearTimeout(entry.timer);
  showing.delete(badge);
  badge.removeAttribute("aria-describedby");
  entry.tip.remove();
}
function hideSoon(badge) {
  const entry = showing.get(badge);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.timer = setTimeout(hide, HIDE_AFTER_MS, badge);
}

function show(badge) {
  prepare(badge);
  if (showing.has(badge)) {
    clearTimeout(showing.get(badge).timer);
    return;
  }
  if (!badge.dataset.tooltip) return;
  made += 1;
  const tip = el("div", { class: "forum-tooltip", id: `forum-tooltip-${made}`, role: "tooltip", text: badge.dataset.tooltip });
  document.body.append(tip);
  badge.setAttribute("aria-describedby", tip.id);
  showing.set(badge, { tip, timer: null });
  tip.addEventListener("pointerenter", () => clearTimeout(showing.get(badge)?.timer));
  tip.addEventListener("pointerleave", () => hideSoon(badge));
  const { left, top } = tooltipPlace(badge.getBoundingClientRect(), tip.getBoundingClientRect(), document.documentElement.clientWidth);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

/** Badges can be drawn at any time, so the whole page listens. */
export function startTooltips() {
  const onBadge = (run) => ({ target }) => {
    const badge = target instanceof Element ? target.closest(BADGES) : null;
    if (badge) run(badge);
  };
  for (const name of ["pointerover", "focusin"]) document.addEventListener(name, onBadge(show));
  for (const name of ["pointerout", "focusout"]) document.addEventListener(name, onBadge(hideSoon));
  document.addEventListener("keydown", ({ key }) => { if (key === "Escape") [...showing.keys()].forEach(hide); });
}
