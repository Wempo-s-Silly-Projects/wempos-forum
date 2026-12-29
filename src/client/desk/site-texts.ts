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

// Customise text on the desk (Discourse-parity G2, module site-texts;
// api/site-texts.ts): the owner picks a language, searches the forum's
// wording, and swaps any line for their own. Overrides are plain text and
// painted with textContent, like every t() string, so they can't become markup.
import { api } from "../api.ts";
import { currentLocale, LOCALES, t } from "../i18n.ts";

export const SITE_TEXTS_MODULE = "site-texts";
export const SITE_TEXTS_ADMIN_PATH = "/api/admin/site-texts";
export const SITE_TEXT_RESULTS = 30;
export type SiteTextsRequest = (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
export interface SiteTextOverride { locale: string; key: string; value: string }
type Table = Readonly<Record<string, string>>;

const text = (key: string, params?: Record<string, unknown>): string => String(t(key, params));
const defaultRequest: SiteTextsRequest = (path, init) => api(path, init);

export function readOverrides(data: unknown): SiteTextOverride[] {
  const list = (data as Record<string, unknown> | null)?.texts;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw: unknown) => {
    const row = raw as Record<string, unknown> | null;
    return row && typeof row.locale === "string" && typeof row.key === "string" && typeof row.value === "string"
      ? [{ locale: row.locale, key: row.key, value: row.value }]
      : [];
  });
}

function readTable(data: unknown): Table {
  const table: Record<string, string> = {};
  if (data && typeof data === "object") {
    for (const [key, value] of Object.entries(data)) if (typeof value === "string") table[key] = value;
  }
  return table;
}

// The {name} bits a line fills in; an override has to keep the same set.
export function placeholders(value: string): string[] {
  return [...new Set([...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? ""))].sort();
}

export function samePlaceholders(original: string, value: string): boolean {
  return placeholders(original).join(",") === placeholders(value).join(",");
}

// The {name} bits that went missing or showed up, so the warning names them.
export function placeholderDiff(original: string, value: string): string[] {
  const before = placeholders(original);
  const after = placeholders(value);
  return [...before.filter((name) => !after.includes(name)), ...after.filter((name) => !before.includes(name))];
}

// Keys whose name, original or current wording contains the query.
export function searchTexts(table: Table, overrides: Table, query: string, limit = SITE_TEXT_RESULTS): string[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const hits: string[] = [];
  for (const [key, value] of Object.entries(table)) {
    const haystack = [key, value, overrides[key] ?? ""].join("\n").toLocaleLowerCase();
    if (haystack.includes(needle)) hits.push(key);
    if (hits.length >= limit) break;
  }
  return hits;
}

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

interface PanelState {
  locale: string;
  table: Table;
  overrides: SiteTextOverride[];
}

function localeOverrides(state: PanelState): Table {
  const table: Record<string, string> = {};
  for (const row of state.overrides) if (row.locale === state.locale) table[row.key] = row.value;
  return table;
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : text("siteTexts.failed");
}

function editRow(doc: Document, key: string, original: string, current: string | undefined,
  save: (key: string, value: string | null) => Promise<void>): HTMLLIElement {
  const item = node(doc, "li", undefined, "site-text-row");
  const name = node(doc, "code", key, "site-text-key");
  const was = node(doc, "p", text("siteTexts.original", { text: original }), "site-text-original");
  const input = node(doc, "textarea", undefined, "site-text-input");
  input.value = current ?? original;
  input.rows = 2;
  input.maxLength = 1000;
  input.setAttribute("aria-label", key);
  const status = node(doc, "p", current === undefined ? "" : text("siteTexts.changed"), "site-text-status");
  status.setAttribute("aria-live", "polite");
  const saveButton = node(doc, "button", text("siteTexts.save"), "button site-text-save");
  saveButton.type = "button";
  const resetButton = node(doc, "button", text("siteTexts.reset"), "button button-quiet site-text-reset");
  resetButton.type = "button";
  resetButton.hidden = current === undefined;
  const run = (value: string | null): void => {
    saveButton.disabled = true;
    resetButton.disabled = true;
    save(key, value).then(() => {
      status.textContent = text("siteTexts.saved");
    }, (error: unknown) => {
      status.textContent = errorText(error);
      saveButton.disabled = false;
      resetButton.disabled = false;
    });
  };
  saveButton.addEventListener("click", () => {
    const value = input.value.trim();
    if (!value) return;
    if (!samePlaceholders(original, value)) {
      status.textContent = text("siteTexts.placeholders", { names: placeholderDiff(original, value).map((p) => "{" + p + "}").join(" ") });
      return;
    }
    run(value);
  });
  resetButton.addEventListener("click", () => run(null));
  item.append(name, was, input, saveButton, resetButton, status);
  return item;
}

// createSiteTextsPanel(data, doc, request) -> the panel. data is the admin list.
export function createSiteTextsPanel(data: unknown, doc: Document, request: SiteTextsRequest = defaultRequest): HTMLElement {
  const panel = node(doc, "div", undefined, "site-texts-panel");
  const state: PanelState = { locale: currentLocale(), table: {}, overrides: readOverrides(data) };
  const picker = node(doc, "select", undefined, "site-texts-locale");
  picker.setAttribute("aria-label", text("siteTexts.locale"));
  for (const locale of LOCALES) {
    const option = node(doc, "option", locale.name);
    option.value = locale.code;
    option.selected = locale.code === state.locale;
    picker.append(option);
  }
  const search = node(doc, "input", undefined, "site-texts-search");
  search.type = "search";
  search.placeholder = text("siteTexts.search");
  search.setAttribute("aria-label", text("siteTexts.search"));
  const results = node(doc, "ul", undefined, "site-texts-results");
  const changed = node(doc, "section", undefined, "site-texts-changed");

  const save = async (key: string, value: string | null): Promise<void> => {
    const locale = state.locale;
    if (value === null) {
      await request(SITE_TEXTS_ADMIN_PATH + "?locale=" + encodeURIComponent(locale) + "&key=" + encodeURIComponent(key), { method: "DELETE" });
      state.overrides = state.overrides.filter((row) => !(row.locale === locale && row.key === key));
    } else {
      await request(SITE_TEXTS_ADMIN_PATH, { method: "PUT", body: { locale, key, value } });
      state.overrides = [...state.overrides.filter((row) => !(row.locale === locale && row.key === key)), { locale, key, value }];
    }
    paintChanged();
  };

  const paintResults = (): void => {
    const mine = localeOverrides(state);
    const hits = searchTexts(state.table, mine, search.value);
    if (!search.value.trim()) {
      results.replaceChildren();
      return;
    }
    if (!hits.length) {
      results.replaceChildren(node(doc, "li", text("siteTexts.noMatch"), "site-texts-empty"));
      return;
    }
    results.replaceChildren(...hits.map((key) => editRow(doc, key, state.table[key] ?? "", mine[key], save)));
  };

  function paintChanged(): void {
    const mine = Object.entries(localeOverrides(state));
    changed.replaceChildren(node(doc, "h2", text("siteTexts.overridden")));
    if (!mine.length) {
      changed.append(node(doc, "p", text("siteTexts.none"), "site-texts-empty"));
      return;
    }
    const list = node(doc, "ul");
    for (const [key, value] of mine) list.append(editRow(doc, key, state.table[key] ?? "", value, save));
    changed.append(list);
  }

  const loadLocale = (): void => {
    const locale = state.locale;
    request("/locales/" + encodeURIComponent(locale) + ".json").then((body) => {
      if (state.locale !== locale) return;
      state.table = readTable(body);
      paintResults();
      paintChanged();
    }, () => {
      results.replaceChildren(node(doc, "li", text("siteTexts.failed"), "site-texts-empty"));
    });
  };

  picker.addEventListener("change", () => {
    state.locale = picker.value;
    loadLocale();
  });
  search.addEventListener("input", paintResults);
  panel.append(picker, search, results, changed);
  paintChanged();
  loadLocale();
  return panel;
}
