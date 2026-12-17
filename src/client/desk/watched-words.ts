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

// Watched words on the desk (Discourse-parity F6, module watched-words;
// api/watched-words.ts): staff list words by action (block, hold for
// approval, flag, replace, link), add one, and remove one. Words are plain
// literals, never regexes (CVE-2024-38360), and everything is painted with
// textContent.
import { api, fieldOf } from "../api.ts";
import { t } from "../i18n.ts";

export const WATCHED_WORDS_MODULE = "watched-words";
export const WATCHED_WORDS_PATH = "/api/admin/watched-words";
export const WATCHED_ACTIONS = ["block", "require_approval", "flag", "replace", "link"] as const;
export type WatchedWordsRequest = (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
export interface WatchedEntry { action: string; word: string; replacement: string }

const text = (key: string, params?: Record<string, unknown>): string => String(t(key, params));
const defaultRequest: WatchedWordsRequest = (path, init) => api(path, init);
const ACTION_KEYS: Readonly<Record<string, string>> = {
  block: "watchedWords.action.block",
  require_approval: "watchedWords.action.requireApproval",
  flag: "watchedWords.action.flag",
  replace: "watchedWords.action.replace",
  link: "watchedWords.action.link",
};
export const actionLabel = (action: string): string => text(ACTION_KEYS[action] ?? ACTION_KEYS.flag ?? "");
export const needsReplacement = (action: string): boolean => action === "replace" || action === "link";

export function readWatchedWords(data: unknown): WatchedEntry[] {
  const list = fieldOf(data, "words");
  if (!Array.isArray(list)) return [];
  return list.flatMap((row: unknown) => {
    const action = String(fieldOf(row, "action") ?? "");
    const word = String(fieldOf(row, "word") ?? "");
    if (!(WATCHED_ACTIONS as readonly string[]).includes(action) || !word) return [];
    return [{ action, word, replacement: String(fieldOf(row, "replacement") ?? "") }];
  });
}

// groupWatchedWords(entries) -> [action, entries][] in WATCHED_ACTIONS order, empty groups left out.
export function groupWatchedWords(entries: readonly WatchedEntry[]): [string, WatchedEntry[]][] {
  return WATCHED_ACTIONS.map((action): [string, WatchedEntry[]] => [action, entries.filter((entry) => entry.action === action)])
    .filter(([, rows]) => rows.length > 0);
}

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function field(doc: Document, label: string, control: Element): HTMLLabelElement {
  const wrap = node(doc, "label", undefined, "watched-words-field");
  wrap.append(node(doc, "span", label), control);
  return wrap;
}

const errorText = (error: unknown): string => String(fieldOf(error, "message") || text("watchedWords.failed"));

export function createWatchedWordsPanel(data: unknown, doc: Document, request: WatchedWordsRequest = defaultRequest): HTMLElement {
  const panel = node(doc, "div", undefined, "watched-words-panel");
  let entries = readWatchedWords(data);
  const action = node(doc, "select", undefined, "watched-words-action");
  for (const value of WATCHED_ACTIONS) {
    const option = node(doc, "option", actionLabel(value));
    option.value = value;
    action.append(option);
  }
  const word = node(doc, "input");
  Object.assign(word, { type: "text", maxLength: 50, name: "word" });
  const replacement = node(doc, "input");
  Object.assign(replacement, { type: "text", maxLength: 500, name: "replacement" });
  const replacementField = field(doc, text("watchedWords.replacement"), replacement);
  const add = node(doc, "button", text("watchedWords.add"), "button");
  add.type = "button";
  const status = node(doc, "p", "", "watched-words-status");
  status.setAttribute("role", "status");
  const list = node(doc, "div", undefined, "watched-words-list");
  const form = node(doc, "div", undefined, "watched-words-form");
  form.append(field(doc, text("watchedWords.actionLabel"), action), field(doc, text("watchedWords.word"), word), replacementField, add);
  panel.append(node(doc, "p", text("watchedWords.note"), "muted"), form, status, list);

  const syncReplacement = (): void => {
    replacementField.hidden = !needsReplacement(action.value);
    replacement.placeholder = action.value === "link" ? "https://" : ""; // i18n-ignore: url scheme
  };
  action.addEventListener("change", syncReplacement);
  syncReplacement();

  async function reload(): Promise<void> {
    entries = readWatchedWords(await request(WATCHED_WORDS_PATH));
    render();
  }

  function render(): void {
    const groups = groupWatchedWords(entries);
    if (!groups.length) {
      list.replaceChildren(node(doc, "p", text("watchedWords.none"), "muted"));
      return;
    }
    list.replaceChildren(...groups.map(([name, rows]) => {
      const section = node(doc, "section", undefined, "watched-words-group");
      const items = node(doc, "ul");
      items.append(...rows.map((entry) => {
        const item = node(doc, "li");
        item.append(node(doc, "code", entry.word));
        if (entry.replacement) item.append(node(doc, "span", " → "), node(doc, "code", entry.replacement));
        const remove = node(doc, "button", text("watchedWords.remove"), "button-link");
        remove.type = "button";
        remove.addEventListener("click", async () => {
          remove.disabled = true;
          try {
            await request(WATCHED_WORDS_PATH + "?action=" + encodeURIComponent(entry.action) + "&word=" + encodeURIComponent(entry.word), { method: "DELETE" });
            await reload();
          } catch (error) {
            status.textContent = errorText(error);
            remove.disabled = false;
          }
        });
        item.append(remove);
        return item;
      }));
      section.append(node(doc, "h4", actionLabel(name)), items);
      return section;
    }));
  }

  add.addEventListener("click", async () => {
    add.disabled = true;
    status.textContent = "";
    try {
      const body = { action: action.value, word: word.value.trim(), replacement: needsReplacement(action.value) ? replacement.value.trim() : "" };
      await request(WATCHED_WORDS_PATH, { method: "PUT", body });
      word.value = "";
      replacement.value = "";
      status.textContent = text("watchedWords.saved");
      await reload();
    } catch (error) {
      status.textContent = errorText(error);
    } finally {
      add.disabled = false;
    }
  });

  render();
  return panel;
}
