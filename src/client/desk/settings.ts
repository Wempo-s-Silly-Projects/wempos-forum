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

// The desk's owner-only Site settings page (docs/site-settings.md), modelled
// on Discourse's admin site settings: categories down the side, a search
// box, "only show what I changed", and one row per setting with its label,
// its key, a description, its default and "reset to default". Module
// switches and typed settings share the list (GET /api/admin/settings) and
// save through PUT. Everything is painted with textContent.
import { api, fieldOf } from "../api.ts";
import type { ApiOptions } from "../api.ts";
import { t } from "../i18n.ts";
import { createInviteCodesPanel } from "./invite-codes.ts";
import { createPermalinksPanel } from "./permalinks.ts";
import { createScreenedUrlsPanel } from "./screened-urls.ts";
import { createCannedRepliesPanel } from "./canned-replies.ts";
import { createBoardTemplatesPanel } from "./board-templates.ts";
import { createDsaReportsPanel } from "./dsa-reports.ts";

const ALL = "all";

export interface SettingRow {
  key: string;
  labelKey: string;
  descriptionKey: string;
  type?: string;
  value?: unknown;
  default?: unknown;
  category?: string;
  locked?: boolean;
  changed?: boolean;
  choices?: readonly string[] | null;
  min?: unknown;
  max?: unknown;
  maxLength?: number;
  deps?: readonly string[] | null;
  dependents?: readonly string[] | null;
}

interface SettingCategory {
  id: string;
  labelKey: string;
}

export interface SettingsData {
  categories?: readonly SettingCategory[] | null;
  settings?: readonly SettingRow[] | null;
  siteLockUrl?: string | null;
}

interface SettingsPayload {
  categories: readonly SettingCategory[];
  settings: readonly SettingRow[];
}

interface SaveBody {
  key: string;
  value?: unknown;
  reset?: boolean;
}

type Busy = HTMLButtonElement | HTMLInputElement;
type SettingsRequest = (path: string, options?: ApiOptions) => Promise<unknown>;
type SaveSetting = (body: SaveBody, busy: Busy | null) => unknown;

const listOf = <T>(value: unknown): readonly T[] => (Array.isArray(value) ? value : []);

const readPayload = (value: unknown): SettingsPayload => ({
  categories: listOf<SettingCategory>(fieldOf(value, "categories")),
  settings: listOf<SettingRow>(fieldOf(value, "settings")),
});

const shown = (row: SettingRow, value: unknown): string => {
  if (row.type === "bool") return t(value ? "readingComfort.contrastOn" : "readingComfort.contrastOff");
  return value === "" ? t("siteSettings.blank") : String(value);
};

function text<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, value: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = value;
  return node;
}

function labelOf(rows: readonly SettingRow[], key: string): string {
  const row = rows.find((candidate) => candidate.key === key);
  return row ? t(row.labelKey) : key;
}

// The control for one row; commit(value) saves it.
function control(document: Document, row: SettingRow, commit: (value: unknown, busy: Busy) => unknown): HTMLElement {
  if (row.type === "bool") {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = row.value === true;
    input.disabled = row.locked === true;
    input.addEventListener("change", () => commit(input.checked, input));
    return input;
  }
  const wrap = document.createElement("span");
  wrap.className = "desk-setting-edit";
  let input: HTMLSelectElement | HTMLInputElement;
  if (row.type === "enum") {
    input = document.createElement("select");
    for (const choice of row.choices || []) {
      const option = text(document, "option", choice);
      option.value = choice;
      option.selected = choice === row.value;
      input.append(option);
    }
  } else {
    input = document.createElement("input");
    const numeric = row.type === "int" || row.type === "float";
    input.type = numeric ? "number" : "text";
    if (numeric) {
      Object.assign(input, { min: String(row.min), max: String(row.max), step: row.type === "int" ? "1" : "any" });
    }
    if (row.maxLength) input.maxLength = row.maxLength;
    input.value = String(row.value);
  }
  input.disabled = row.locked === true;
  const save = text(document, "button", t("common.save"), "button");
  save.type = "button";
  save.disabled = row.locked === true;
  const read = () => (row.type === "int" || row.type === "float" ? Number(input.value) : input.value);
  save.addEventListener("click", () => commit(read(), save));
  wrap.append(input, save);
  return wrap;
}

function settingRow(document: Document, row: SettingRow, rows: readonly SettingRow[], onSave: SaveSetting, request: SettingsRequest = api): HTMLElement {
  const item = document.createElement("li");
  item.className = "desk-setting" + (row.changed ? " is-changed" : "");
  item.dataset.key = row.key;
  const head = document.createElement("label");
  head.className = "desk-setting-head";
  const commit = (value: unknown, busy: Busy) => onSave({ key: row.key, value }, busy);
  const edit = control(document, row, commit);
  if (row.type === "bool") head.append(edit);
  head.append(text(document, "span", t(row.labelKey), "desk-setting-label"));
  head.append(text(document, "code", row.key, "desk-setting-key"));
  item.append(head);
  item.append(text(document, "p", t(row.descriptionKey), "muted"));
  if (row.type !== "bool") item.append(edit);
  const meta = document.createElement("p");
  meta.className = "desk-setting-meta";
  meta.append(text(document, "span", t("siteSettings.default", { value: shown(row, row.default) })));
  if (row.changed && !row.locked) {
    const reset = text(document, "button", t("siteSettings.reset"), "button-link");
    reset.type = "button";
    reset.addEventListener("click", () => onSave({ key: row.key, reset: true }, reset));
    meta.append(reset);
  }
  item.append(meta);
  if (row.locked) item.append(text(document, "p", t("modules.locked"), "desk-module-note"));
  // invite_only (E2): its codes live right under the switch.
  if (row.key === "invite_only" && row.value === true) item.append(createInviteCodesPanel(document, request));
  // permalinks (G6): the mappings live right under the switch.
  if (row.key === "permalinks" && row.value === true) item.append(createPermalinksPanel(document, request));
  // screened links (F7): the list lives right under the switch.
  if (row.key === "screened-urls" && row.value === true) item.append(createScreenedUrlsPanel(document, request));
  // canned replies (C6): the library lives right under the switch.
  if (row.key === "discourse-templates" && row.value === true) item.append(createCannedRepliesPanel(document, request));
  // post templates (A12): one box per board under the switch.
  if (row.key === "topic-templates" && row.value === true) item.append(createBoardTemplatesPanel(document, request));
  // illegal-content reports (F9): the staff-only audit trail under the switch.
  if (row.key === "dsa-reporting" && row.value === true) item.append(createDsaReportsPanel(document, request));
  if (row.deps?.length) {
    const list = row.deps.map((key) => labelOf(rows, key)).join(", ");
    item.append(text(document, "p", t("modules.needs", { list }), "desk-module-note"));
  }
  if (row.value === true && row.dependents?.length) {
    const list = row.dependents.map((key) => labelOf(rows, key)).join(", ");
    item.append(text(document, "p", t("modules.alsoOff", { list }), "desk-module-note"));
  }
  return item;
}

const matches = (row: SettingRow, query: string): boolean => {
  if (!query) return true;
  const haystack = [t(row.labelKey), t(row.descriptionKey), row.key].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
};

// createSettingsPanel(data, document, request) -> the page body. Each save
// repaints from the server's answer, keeping the category, search and filter.
export function createSettingsPanel(data: SettingsData | null | undefined, document: Document, request: SettingsRequest = api): HTMLElement {
  const view = { category: ALL, query: "", onlyChanged: false };
  let payload: SettingsPayload = { categories: data?.categories || [], settings: data?.settings || [] };
  const panel = text(document, "div", "", "desk-settings");
  const status = text(document, "p", "", "desk-settings-status");
  status.setAttribute("role", "status");

  const tools = text(document, "div", "", "desk-settings-tools");
  const searchLabel = text(document, "label", "", "desk-settings-search");
  const search = document.createElement("input");
  search.type = "search";
  search.setAttribute("aria-label", t("settings.filterLabel"));
  search.placeholder = t("settings.filterLabel");
  searchLabel.append(search);
  const changedLabel = text(document, "label", "", "desk-settings-changed");
  const changed = document.createElement("input");
  changed.type = "checkbox";
  changedLabel.append(changed, text(document, "span", t("siteSettings.onlyChanged")));
  tools.append(searchLabel, changedLabel);

  // Beta only (api/site-lock.js): the page where the owner sets the site code.
  if (typeof data?.siteLockUrl === "string") {
    const lock = text(document, "a", t("siteLock.link"), "button");
    lock.href = data.siteLockUrl;
    tools.append(lock);
  }

  const layout = text(document, "div", "", "desk-settings-layout");
  const rail = document.createElement("nav");
  rail.className = "desk-settings-rail";
  rail.setAttribute("aria-label", t("admin.section.siteSettings"));
  const list = text(document, "ul", "", "desk-setting-list");
  layout.append(rail, list);

  const visible = (row: SettingRow): boolean => (view.category === ALL || row.category === view.category)
    && (!view.onlyChanged || row.changed === true) && matches(row, view.query);

  function paintRail() {
    const entries: SettingCategory[] = [{ id: ALL, labelKey: "desk.reports.all" }, ...payload.categories];
    rail.replaceChildren(...entries.map((category) => {
      const count = payload.settings.filter((row) => (category.id === ALL || row.category === category.id)
        && (!view.onlyChanged || row.changed) && matches(row, view.query)).length;
      const button = text(document, "button", t(category.labelKey) + " (" + count + ")", "desk-settings-cat");
      button.type = "button";
      button.dataset.category = category.id;
      if (category.id === view.category) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => {
        view.category = category.id;
        paint();
      });
      return button;
    }));
  }

  function paint() {
    paintRail();
    const rows = payload.settings.filter(visible);
    list.replaceChildren(...(rows.length
      ? rows.map((row) => settingRow(document, row, payload.settings, save, request))
      : [text(document, "li", t("siteSettings.empty"), "muted")]));
  }

  async function save(body: SaveBody, busy: Busy | null): Promise<void> {
    if (busy) busy.disabled = true;
    try {
      const result = await request("/api/admin/settings", { method: "PUT", body });
      payload = readPayload(result);
      paint();
      status.textContent = t("feed.bookmarkSaved");
    } catch (error: unknown) {
      paint();
      const message = fieldOf(error, "message");
      status.textContent = typeof message === "string" && message ? message : t("api.requestFailed", { status: 0 });
    }
  }

  search.addEventListener("input", () => {
    view.query = search.value.trim();
    paint();
  });
  changed.addEventListener("change", () => {
    view.onlyChanged = changed.checked;
    paint();
  });
  paint();
  panel.append(tools, status, layout);
  return panel;
}
