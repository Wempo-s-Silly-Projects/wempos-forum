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

// Permalinks on the Site settings page (Discourse-parity G6): under the
// permalinks module's switch, staff map an old path to a post, a path here
// or an https link, see the list and delete entries (api/permalinks.ts).
// Everything is textContent.
import { api, fieldOf } from "../api.ts";
import type { ApiOptions } from "../api.ts";
import { t } from "../i18n.ts";

const PATH = "/api/admin/permalinks";
const KINDS = Object.freeze([["post", "permalinks.kindPost"], ["path", "permalinks.kindPath"], ["url", "permalinks.kindUrl"]] as const);

type PanelRequest = (path: string, options?: ApiOptions) => Promise<unknown>;
// The panel's first load, for the settings page to await.
export interface ReadyPanel extends HTMLDivElement {
  ready?: Promise<void>;
}
const errorText = (error: unknown, fallback: string): string => String(fieldOf(error, "message") || fallback);
export interface PermalinkTarget {
  kind?: string;
  value?: unknown;
}
interface Permalink {
  from: string;
  to?: PermalinkTarget | null;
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

// targetText(to) -> what a row shows on its right side.
export function targetText(to: PermalinkTarget | null | undefined): string {
  if (to?.kind === "post") return t("permalinks.toPost", { id: to.value });
  return String(to?.value ?? "");
}

// bodyFor(from, kind, value) -> the POST body for one new permalink.
export function bodyFor(from: string, kind: string, value: unknown): Record<string, unknown> {
  const trimmed = String(value ?? "").trim();
  if (kind === "post") return { from, postId: Number(trimmed) };
  return kind === "url" ? { from, url: trimmed } : { from, path: trimmed };
}

// createPermalinksPanel(document, request) -> the panel; it loads itself.
export function createPermalinksPanel(document: Document, request: PanelRequest = api): ReadyPanel {
  const panel: ReadyPanel = node(document, "div", undefined, "permalinks");
  panel.append(node(document, "h4", t("permalinks.title")));
  const from = document.createElement("input");
  Object.assign(from, { type: "text", maxLength: 300, placeholder: "/t/old-topic/123" }); // i18n-ignore: example path
  const kind = document.createElement("select");
  for (const [value, key] of KINDS) {
    const option = node(document, "option", t(key));
    option.value = value;
    kind.append(option);
  }
  const target = document.createElement("input");
  Object.assign(target, { type: "text", maxLength: 500 });
  const add = node(document, "button", t("permalinks.create"), "button");
  add.type = "button";
  const status = node(document, "p", "", "permalinks-status");
  status.setAttribute("role", "status");
  const list = node(document, "ul", undefined, "permalinks-list");
  const form = node(document, "div", undefined, "permalinks-form");
  form.append(field(document, t("permalinks.from"), from), field(document, t("permalinks.sendTo"), kind),
    field(document, t("permalinks.target"), target), add);
  panel.append(form, status, list);

  async function refresh(): Promise<void> {
    const data = await request(PATH);
    const found = fieldOf(data, "permalinks");
    const links: readonly Permalink[] = Array.isArray(found) ? found : [];
    if (!links.length) {
      list.replaceChildren(node(document, "li", t("permalinks.none"), "muted"));
      return;
    }
    list.replaceChildren(...links.map((link) => {
      const item = node(document, "li");
      item.append(node(document, "code", link.from), node(document, "span", " → "), node(document, "span", targetText(link.to)));
      const remove = node(document, "button", t("permalinks.delete"), "button-link");
      remove.type = "button";
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        try {
          await request(PATH + "?from=" + encodeURIComponent(link.from), { method: "DELETE" });
        } catch (error) {
          status.textContent = errorText(error, t("permalinks.failed"));
        }
        await refresh();
      });
      item.append(remove);
      return item;
    }));
  }

  add.addEventListener("click", async () => {
    add.disabled = true;
    status.textContent = "";
    try {
      await request(PATH, { method: "POST", body: bodyFor(from.value.trim(), kind.value, target.value) });
      from.value = "";
      target.value = "";
      status.textContent = t("permalinks.saved");
      await refresh();
    } catch (error) {
      status.textContent = errorText(error, t("permalinks.failed"));
    } finally {
      add.disabled = false;
    }
  });

  panel.ready = refresh().catch(() => {
    list.replaceChildren(node(document, "li", t("permalinks.none"), "muted"));
  });
  return panel;
}
