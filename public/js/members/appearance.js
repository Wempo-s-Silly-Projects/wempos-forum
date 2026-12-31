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

// How the forum looks on this device: corners, text, spacing, contrast and
// font. Kept in this browser only; theme-preload.js puts the same choices on
// the page before it's first drawn.
import { el, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { device } from "../core/storage.js";

const root = () => document.documentElement;
const mark = (name) => (value) => { root().dataset[name] = value; };

function showContrast(choice) {
  root().dataset.contrast = choice;
  root().classList.toggle("high-contrast", choice === "on" || (choice === "auto" && matchMedia("(prefers-contrast: more)").matches));
}

// The first choice is what you get without choosing.
export const PICKS = Object.freeze([
  { id: "text-size-pref", key: "forum-text-size", label: "feed.textSize", show: mark("textSize"),
    // Nothing picked yet: then it's the size the owner chose.
    unset: () => root().dataset.textSize,
    choices: { default: "feed.textSizeDefault", large: "feed.textSizeLarge", larger: "feed.textSizeLarger" } },
  { id: "line-spacing-pref", key: "forum-line-spacing", label: "readingComfort.lineSpacing", show: mark("lineSpacing"),
    choices: { default: "readingComfort.lineSpacingDefault", relaxed: "readingComfort.lineSpacingRelaxed", spacious: "readingComfort.lineSpacingSpacious" },
    help: "readingComfort.lineSpacingHelp" },
  { id: "font-pref", key: "forum-font", label: "readingComfort.font", show: mark("font"),
    choices: { default: "readingComfort.fontDefault", standard: "readingComfort.fontStandard" }, help: "readingComfort.fontHelp" },
  { id: "contrast-pref", key: "forum-contrast", label: "readingComfort.contrast", show: showContrast,
    choices: { auto: "readingComfort.contrastAuto", on: "readingComfort.contrastOn", off: "readingComfort.contrastOff" }, help: "readingComfort.contrastHelp" },
]);
export const TICKS = Object.freeze([
  { name: "corner-pref", key: "forum-corners", label: "feed.squareCorners", values: ["round", "square"], show: mark("corners") },
  { name: "link-underline-pref", key: "forum-link-underline", label: "readingComfort.underlineLinks", values: ["off", "on"],
    show: mark("linkUnderline"), help: "readingComfort.underlineLinksHelp" },
  { name: "easy-reading-pref", key: "forum-easy-reading", label: "readingComfort.easyReading", values: ["off", "on"],
    show: (value) => root().classList.toggle("easy-reading", value === "on"), help: "readingComfort.easyReadingHelp" },
]);

const choose = ({ key, show }, value) => {
  device.set(key, value);
  show(value);
};

const help = (text) => text && el("p", { class: "muted reading-comfort-help", text: t(text) });

function pick(pref) {
  const { id, key, label, choices, unset } = pref;
  const values = Object.keys(choices);
  const now = device.get(key) ?? unset?.();
  const select = el("select", { id, value: values.includes(now) ? now : values[0] },
    values.map((value) => el("option", { value, text: t(choices[value]) })));
  select.addEventListener("change", () => choose(pref, select.value));
  return {
    row: [el("label", { class: id, for: id }, `${t(label)} `, select), help(pref.help)],
    reset() {
      select.value = values[0];
      choose(pref, values[0]);
    },
  };
}

function tick(pref) {
  const { name, key, label, values: [off, on] } = pref;
  const box = el("input", { type: "checkbox", checked: device.get(key) === on });
  box.addEventListener("change", () => choose(pref, box.checked ? on : off));
  return {
    row: [el("label", { class: name }, box, ` ${t(label)}`), help(pref.help)],
    reset() {
      box.checked = false;
      choose(pref, off);
    },
  };
}

export function appearancePanel() {
  const [size, spacing, font, contrast] = PICKS.map(pick);
  const [corners, underline, easy] = TICKS.map(tick);
  const all = [corners, size, spacing, font, underline, easy, contrast];
  const status = el("p", { class: "muted appearance-reset-status", role: "status" });
  const putBack = () => {
    for (const { reset } of all) reset();
    status.textContent = t("feed.appearanceResetDone");
  };
  return panel({ icon: "palette", text: t("feed.appearanceTitle") }, t("feed.appearanceNote"), all.map(({ row }) => row).flat(),
    el("div", { class: "appearance-reset" },
      el("button", { type: "button", class: "button button-secondary", icon: "undo-2", on: { click: putBack }, text: t("feed.resetAppearance") }), status));
}
