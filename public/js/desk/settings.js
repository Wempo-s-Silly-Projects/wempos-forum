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

// The owner's Site settings: categories at the side, a search box, "only what
// I changed", and one row per setting.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, errorText, list, muted, picker, statusLine, tick, whileBusy } from "./parts.js";
import { SETTING_PANELS } from "./setting-panels.js";

const PATH = "/api/admin/settings";
const ALL = "all";
const CATEGORY_ICONS = Object.freeze({
  all: "list", basic: "home", posting: "pen", users: "users", onebox: "link", search: "magnifier", spam: "shield-alert", ai: "sparkles", localization: "languages", dashboard: "chart-line",
});
const isNumber = (row) => row.type === "int" || row.type === "float";

function shownValue(row, value) {
  if (row.type === "bool") return t(value ? "readingComfort.contrastOn" : "readingComfort.contrastOff");
  return value === "" ? t("siteSettings.blank") : String(value);
}

export function settingMatches(row, query) {
  const about = [t(row.labelKey), t(row.descriptionKey), row.key].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => about.includes(word));
}

function valueInput(row) {
  if (row.type === "enum") return picker(list(row.choices).map((choice) => [choice, choice]), { value: row.value, disabled: row.locked === true });
  const limits = isNumber(row) ? { type: "number", min: row.min, max: row.max, step: row.type === "int" ? 1 : "any" } : { type: "text", maxlength: row.maxLength || null };
  return el("input", { ...limits, value: String(row.value), disabled: row.locked === true });
}

function head(row, save) {
  const words = [el("span", { class: "desk-setting-label", text: t(row.labelKey) }), el("code", { class: "desk-setting-key", text: row.key })];
  if (row.type === "bool") {
    const box = el("input", { type: "checkbox", checked: row.value === true, disabled: row.locked === true });
    box.addEventListener("change", () => save({ value: box.checked }, box));
    return [el("label", { class: "desk-setting-head" }, box, words), muted(t(row.descriptionKey))];
  }
  const input = valueInput(row);
  const saver = button(t("common.save"), "save", () => save({ value: isNumber(row) ? Number(input.value) : input.value }, saver));
  saver.disabled = row.locked === true;
  input.id = `setting-${row.key}`;
  return [el("label", { class: "desk-setting-head", for: input.id }, words), muted(t(row.descriptionKey)),
    el("span", { class: "desk-setting-edit" }, input, saver)];
}

function settingRow(row, labels, saveSetting) {
  const save = (change, control) => saveSetting({ key: row.key, ...change }, control);
  const note = (text) => el("p", { class: "desk-module-note", text });
  const names = (keys) => ({ list: keys.map((key) => labels.get(key) ?? key).join(", ") });
  const reset = row.changed && !row.locked && button(t("siteSettings.reset"), "undo-2", (event) => save({ reset: true }, event.currentTarget), "button-link");
  return el("li", { class: `desk-setting${row.changed ? " is-changed" : ""}`, data: { key: row.key } },
    head(row, save),
    el("p", { class: "desk-setting-meta" }, el("span", { text: t("siteSettings.default", { value: shownValue(row, row.default) }) }), reset),
    row.locked && note(t("modules.locked")),
    row.value === true && SETTING_PANELS[row.key]?.(),
    list(row.deps).length > 0 && note(t("modules.needs", names(row.deps))),
    row.value === true && list(row.dependents).length > 0 && note(t("modules.alsoOff", names(row.dependents))));
}

function settingsPage(first) {
  let { categories, settings } = first;
  let [category, query, onlyChanged] = [ALL, "", false];
  const status = statusLine("desk-settings-status");
  const rail = el("nav", { class: "desk-settings-rail", "aria-label": t("admin.section.siteSettings") });
  const rows = el("ul", { class: "desk-setting-list" });

  const shown = (id) => settings.filter((row) => (id === ALL || row.category === id) && (!onlyChanged || row.changed) && settingMatches(row, query));
  const paintRail = () => rail.replaceChildren(...[{ id: ALL, labelKey: "desk.reports.all" }, ...categories].map(({ id, labelKey }) => {
    const pick = button(`${t(labelKey)} (${shown(id).length})`, CATEGORY_ICONS[id], () => {
      category = id;
      paint();
      rail.querySelector("[aria-current]").focus();
    }, "desk-settings-cat");
    if (id === category) pick.setAttribute("aria-current", "true");
    return pick;
  }));
  const paint = () => {
    paintRail();
    const labels = new Map(settings.map((row) => [row.key, t(row.labelKey)]));
    const found = shown(category);
    rows.replaceChildren(...(found.length ? found.map((row) => settingRow(row, labels, save)) : [el("li", { class: "muted", text: t("siteSettings.empty") })]));
  };
  async function save(change, control) {
    try {
      ({ categories, settings } = await whileBusy(control, () => api(PATH, { method: "PUT", body: change })));
      status.textContent = t("feed.bookmarkSaved");
    } catch (error) {
      status.textContent = errorText(error);
    }
    paint();
    rows.querySelector(`[data-key="${CSS.escape(change.key)}"] :is(input, select)`)?.focus();
  }

  const search = el("input", { type: "search", "aria-label": t("settings.filterLabel"), placeholder: t("settings.filterLabel"), on: { input: () => {
    query = search.value.trim();
    paint();
  } } });
  const { box, label } = tick("desk-settings-changed", t("siteSettings.onlyChanged"), { on: { change: () => {
    onlyChanged = box.checked;
    paint();
  } } });
  paint();
  return el("div", { class: "desk-settings" },
    el("div", { class: "desk-settings-tools" }, el("label", { class: "desk-settings-search" }, search), label,
      typeof first.siteLockUrl === "string" && el("a", { class: "button button-secondary", icon: "open", href: first.siteLockUrl, text: t("siteLock.link") })),
    status, el("div", { class: "desk-settings-layout" }, rail, rows));
}

export const settings = { load: (ask) => ask(PATH), build: settingsPage };
