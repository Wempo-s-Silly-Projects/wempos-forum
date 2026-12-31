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

// The owner's own wording: pick a language, find a line, write another one.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { LOCALES } from "../shared/locales.js";
import { button, errorText, list, picker } from "./parts.js";

const PATH = "/api/admin/site-texts";
const MOST_RESULTS = 30;
const LONGEST = 1000;

const blanks = (text) => new Set([...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name));
/** The {names} that went missing or turned up. A line has to keep its own. */
export const changedBlanks = (original, text) => [...blanks(original).symmetricDifference(blanks(text))].sort();

/** The keys whose name, wording or own wording has the words in it. */
export function findTexts(texts, own, query, most = MOST_RESULTS) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  return Object.keys(texts).filter((key) => [key, texts[key], own.get(key) ?? ""].join("\n").toLocaleLowerCase().includes(needle)).slice(0, most);
}

function textRow(key, original, own, save) {
  const box = el("textarea", { class: "site-text-input", rows: 2, maxlength: LONGEST, "aria-label": key, value: own ?? original });
  const status = el("p", { class: "site-text-status", "aria-live": "polite", text: own === undefined ? "" : t("siteTexts.changed") });
  const buttons = [];
  const store = async (value) => {
    for (const each of buttons) each.disabled = true;
    try {
      await save(key, value);
      status.textContent = t("siteTexts.saved");
    } catch (error) {
      status.textContent = errorText(error, "siteTexts.failed");
    }
    for (const each of buttons) each.disabled = false;
  };
  buttons.push(button(t("siteTexts.save"), "save", () => {
    const value = box.value.trim();
    if (!value) return;
    const changed = changedBlanks(original, value);
    if (changed.length) status.textContent = t("siteTexts.placeholders", { names: changed.map((name) => `{${name}}`).join(" ") });
    else store(value);
  }, "button site-text-save"));
  if (own !== undefined) buttons.push(button(t("siteTexts.reset"), "undo-2", () => store(null), "button button-quiet site-text-reset"));
  return el("li", { class: "site-text-row" }, el("code", { class: "site-text-key", text: key }),
    el("p", { class: "site-text-original", text: t("siteTexts.original", { text: original }) }), box, buttons, status);
}

function siteTextsPage(first) {
  let saved = list(first.texts);
  let texts = {};
  let locale = currentLocale();
  const own = () => new Map(saved.filter((row) => row.locale === locale).map((row) => [row.key, row.value]));
  const nothing = (tag, key) => el(tag, { class: "site-texts-empty", text: t(key) });
  const results = el("ul", { class: "site-texts-results" });
  const changed = el("section", { class: "site-texts-changed" });

  const save = async (key, value) => {
    const where = { locale, key };
    if (value === null) await api(`${PATH}?${new URLSearchParams(where)}`, { method: "DELETE" });
    else await api(PATH, { method: "PUT", body: { ...where, value } });
    const others = saved.filter((row) => row.locale !== where.locale || row.key !== key);
    saved = value === null ? others : [...others, { ...where, value }];
    paintChanged();
  };
  const row = (key, value) => textRow(key, texts[key] ?? "", value, save);
  const paintResults = () => {
    const mine = own();
    const found = findTexts(texts, mine, search.value);
    if (!search.value.trim()) results.replaceChildren();
    else results.replaceChildren(...(found.length ? found.map((key) => row(key, mine.get(key))) : [nothing("li", "siteTexts.noMatch")]));
  };
  const paintChanged = () => {
    const mine = [...own()];
    changed.replaceChildren(el("h2", { icon: "check", text: t("siteTexts.overridden") }),
      mine.length ? el("ul", {}, mine.map(([key, value]) => row(key, value))) : nothing("p", "siteTexts.none"));
  };
  const loadTexts = async () => {
    const asked = locale;
    try {
      const answer = await api(`/locales/${asked}.json`);
      if (locale !== asked) return;
      texts = answer;
      paintResults();
      paintChanged();
    } catch {
      results.replaceChildren(nothing("li", "siteTexts.failed"));
    }
  };

  const language = picker(LOCALES.map(({ code, name }) => [code, name]), { class: "site-texts-locale", "aria-label": t("siteTexts.locale"), value: locale });
  language.addEventListener("change", () => {
    locale = language.value;
    loadTexts();
  });
  const search = el("input", { type: "search", class: "site-texts-search", placeholder: t("siteTexts.search"), "aria-label": t("siteTexts.search"), on: { input: paintResults } });
  paintChanged();
  loadTexts();
  return el("div", { class: "site-texts-panel" }, language, search, results, changed);
}

export const siteTexts = { load: (ask) => ask(PATH), build: siteTextsPage };
