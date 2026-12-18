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

// Screened links on the Site settings page (Discourse-parity F7): under the
// screened-urls module's switch, staff add a link or domain with an action
// (count matches / flag for review), see each entry's match count and its
// last few matches, and delete entries (api/screened-urls.ts). This is
// monitoring, not enforcement: posts always stay up. Everything is
// textContent.
import { api, fieldOf } from "../api.ts";
import type { ApiOptions } from "../api.ts";
import { t } from "../i18n.ts";

const PATH = "/api/admin/screened-urls";

type PanelRequest = (path: string, options?: ApiOptions) => Promise<unknown>;
// The panel's first load, for the settings page to await.
export interface ReadyPanel extends HTMLDivElement {
  ready?: Promise<void>;
}
const errorText = (error: unknown, fallback: string): string => String(fieldOf(error, "message") || fallback);
interface ScreenedMatch {
  postId: number | string;
  link: string;
  at?: string | number | null;
  reported?: unknown;
}
interface ScreenedEntry {
  url: string;
  action?: unknown;
  matches?: unknown;
  recent?: unknown;
}

function node<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  value?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function field(document: Document, label: string, control: Element): HTMLLabelElement {
  const wrap = node(document, "label", undefined, "permalinks-field");
  wrap.append(node(document, "span", label), control);
  return wrap;
}

const actionLabel = (action: unknown): string => (action === "flag" ? t("screenedUrls.actionFlag") : t("screenedUrls.actionWatch"));

function matchItem(document: Document, match: ScreenedMatch): HTMLLIElement {
  const item = node(document, "li");
  const link = node(document, "a", "#" + match.postId);
  link.href = "/posts/" + match.postId;
  item.append(node(document, "code", match.link), node(document, "span", " · "), link);
  if (match.at) item.append(node(document, "span", " · " + new Date(match.at).toLocaleString()));
  if (match.reported) item.append(node(document, "span", " · " + t("screenedUrls.reported"), "muted"));
  return item;
}

// createScreenedUrlsPanel(document, request) -> the panel; it loads itself.
export function createScreenedUrlsPanel(document: Document, request: PanelRequest = api): ReadyPanel {
  const panel: ReadyPanel = node(document, "div", undefined, "permalinks screened-urls");
  panel.append(node(document, "h4", t("modules.label.screenedUrls")), node(document, "p", t("screenedUrls.note"), "muted"));
  const url = document.createElement("input");
  Object.assign(url, { type: "text", maxLength: 300, placeholder: "spam.example" }); // i18n-ignore: example domain
  const action = document.createElement("select");
  for (const value of ["watch", "flag"]) {
    const option = node(document, "option", actionLabel(value));
    option.value = value;
    action.append(option);
  }
  const add = node(document, "button", t("screenedUrls.create"), "button");
  add.type = "button";
  const status = node(document, "p", "", "permalinks-status");
  status.setAttribute("role", "status");
  const list = node(document, "ul", undefined, "permalinks-list");
  const form = node(document, "div", undefined, "permalinks-form");
  form.append(field(document, t("screenedUrls.url"), url), field(document, t("screenedUrls.action"), action), add);
  panel.append(form, status, list);

  async function refresh(): Promise<void> {
    const data = await request(PATH);
    const found = fieldOf(data, "entries");
    const entries: readonly ScreenedEntry[] = Array.isArray(found) ? found : [];
    if (!entries.length) {
      list.replaceChildren(node(document, "li", t("screenedUrls.none"), "muted"));
      return;
    }
    list.replaceChildren(...entries.map((entry) => {
      const item = node(document, "li");
      item.append(node(document, "code", entry.url), node(document, "span", actionLabel(entry.action)),
        node(document, "span", t("screenedUrls.matches", { count: entry.matches }), "muted"));
      const remove = node(document, "button", t("permalinks.delete"), "button-link");
      remove.type = "button";
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        try {
          await request(PATH + "?url=" + encodeURIComponent(entry.url), { method: "DELETE" });
        } catch (error) {
          status.textContent = errorText(error, t("permalinks.failed"));
        }
        await refresh();
      });
      item.append(remove);
      if (Array.isArray(entry.recent) && entry.recent.length) {
        const recent = node(document, "ul", undefined, "screened-urls-recent");
        recent.append(...entry.recent.map((match: ScreenedMatch) => matchItem(document, match)));
        item.append(recent);
      }
      return item;
    }));
  }

  add.addEventListener("click", async () => {
    add.disabled = true;
    status.textContent = "";
    try {
      await request(PATH, { method: "POST", body: { url: url.value.trim(), action: action.value } });
      url.value = "";
      status.textContent = t("screenedUrls.saved");
      await refresh();
    } catch (error) {
      status.textContent = errorText(error, t("permalinks.failed"));
    } finally {
      add.disabled = false;
    }
  });

  panel.ready = refresh().catch(() => {
    list.replaceChildren(node(document, "li", t("screenedUrls.none"), "muted"));
  });
  return panel;
}
