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

// Member API keys (Discourse-parity G7, module user-api-keys; api/api-keys.ts).
// Settings > security panel: make a read-only key, copy it ONCE (the server
// keeps only a fingerprint), revoke any of your keys. All text goes in with
// textContent / .value.
import { api, fieldOf, type ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const API_KEYS_MODULE = "user-api-keys";
export const API_KEYS_PATH = "/api/api-keys";
export const KEY_NAME_MAX = 40;
type KeysRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;
export interface KeyView { id: number; name: string; prefix: string; scopes: string[]; lastUsedAt: string | null }
export interface KeysView { keys: KeyView[]; max: number; scopes: string[] }

// One literal key per scope the server knows (so the key scan can see them).
const SCOPE_LABEL_KEYS: Readonly<Record<string, string | undefined>> = Object.freeze({
  whoami: "apiKeys.scope.whoami",
  unread: "apiKeys.scope.unread",
});

export const apiKeysOn = (doc: Document = globalThis.document): boolean => siteModuleOptedIn(API_KEYS_MODULE, doc);

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** The GET /api/api-keys answer, checked field by field. */
export function readKeys(data: unknown): KeysView {
  const list = fieldOf(data, "keys");
  const keys = (Array.isArray(list) ? list : []).flatMap((row: unknown): KeyView[] => {
    const id = Number(fieldOf(row, "id"));
    const name = fieldOf(row, "name");
    const prefix = fieldOf(row, "prefix");
    if (!Number.isInteger(id) || id <= 0 || typeof name !== "string" || typeof prefix !== "string") return [];
    const used = fieldOf(row, "lastUsedAt");
    return [{ id, name, prefix, scopes: strings(fieldOf(row, "scopes")), lastUsedAt: typeof used === "string" && used ? used : null }];
  });
  return { keys, max: Number(fieldOf(data, "max")) || 5, scopes: strings(fieldOf(data, "scopes")) };
}

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

const messageOf = (error: unknown): string => {
  const message = fieldOf(error, "message");
  return typeof message === "string" && message ? message : t("sidebarLinks.failed");
};

const lastUsedText = (iso: string | null): string => {
  if (!iso) return t("apiKeys.neverUsed");
  const when = new Date(iso);
  return t("apiKeys.lastUsed", { when: Number.isNaN(when.getTime()) ? iso : when.toLocaleDateString() });
};

/** The panel body: the make-a-key form, the one-time token box, and the key list. */
export function createApiKeysPanel(data: unknown, doc: Document = globalThis.document, request: KeysRequest = api as KeysRequest): HTMLElement {
  let view = readKeys(data);
  const box = node(doc, "div", "api-keys");
  const count = node(doc, "p", "muted");
  const status = node(doc, "p", "api-keys-status");
  status.setAttribute("role", "status");
  const reveal = node(doc, "div", "api-keys-reveal");
  reveal.hidden = true;
  const list = node(doc, "ul", "api-keys-list");

  const paint = (): void => {
    count.textContent = t("apiKeys.count", { count: view.keys.length, max: view.max });
    list.replaceChildren();
    for (const key of view.keys) {
      const item = node(doc, "li", "api-key");
      const fingerprint = node(doc, "code", "", "wk_" + key.prefix + "…"); // i18n-ignore
      const remove = node(doc, "button", "button button-quiet", t("common.delete"));
      remove.type = "button";
      remove.addEventListener("click", () => {
        remove.disabled = true;
        request(`${API_KEYS_PATH}/${key.id}`, { method: "DELETE" }).then(refresh).catch((error: unknown) => {
          status.textContent = messageOf(error);
          remove.disabled = false;
        });
      });
      item.append(node(doc, "strong", "", key.name), " ", fingerprint, " ", node(doc, "span", "muted", lastUsedText(key.lastUsedAt)), " ", remove);
      list.append(item);
    }
  };
  const refresh = (): Promise<void> =>
    request<unknown>(API_KEYS_PATH).then((fresh) => { view = readKeys(fresh); paint(); }).catch((error: unknown) => {
      status.textContent = messageOf(error);
    });

  const form = node(doc, "form", "api-keys-form");
  const name = node(doc, "input", "api-keys-name");
  name.type = "text";
  name.maxLength = KEY_NAME_MAX;
  name.required = true;
  name.setAttribute("aria-label", t("apiKeys.name"));
  name.placeholder = t("apiKeys.name");
  form.append(name);
  const boxes: Array<{ scope: string; input: HTMLInputElement }> = [];
  for (const scope of view.scopes) {
    const label = node(doc, "label", "api-keys-scope");
    const input = node(doc, "input");
    input.type = "checkbox";
    input.checked = true;
    boxes.push({ scope, input });
    const scopeKey = SCOPE_LABEL_KEYS[scope];
    label.append(input, " ", node(doc, "span", "", scopeKey ? t(scopeKey) : scope));
    form.append(label);
  }
  const make = node(doc, "button", "button", t("apiKeys.create"));
  make.type = "submit";
  form.append(make);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    make.disabled = true;
    const scopes = boxes.filter((entry) => entry.input.checked).map((entry) => entry.scope);
    request<unknown>(API_KEYS_PATH, { method: "POST", body: { name: name.value, scopes } }).then((made) => {
      const token = fieldOf(made, "token");
      name.value = "";
      status.textContent = "";
      if (typeof token === "string") {
        const field = node(doc, "input", "api-keys-token");
        field.type = "text";
        field.readOnly = true;
        field.value = token;
        field.setAttribute("aria-label", t("apiKeys.title"));
        reveal.replaceChildren(node(doc, "p", "muted", t("apiKeys.once")), field);
        reveal.hidden = false;
      }
      return refresh();
    }).catch((error: unknown) => {
      status.textContent = messageOf(error);
    }).finally(() => {
      make.disabled = false;
    });
  });

  paint();
  box.append(count, form, reveal, list, status);
  return box;
}

// Settings hook: the panel (with its h2, so the settings tabs file it under
// security). Goes away again if the read fails or nobody's signed in.
export async function renderApiKeysSettings(container: Element, doc: Document = globalThis.document, request: KeysRequest = api as KeysRequest): Promise<HTMLElement | null> {
  if (!apiKeysOn(doc)) return null;
  const panel = node(doc, "section", "panel api-keys-panel");
  panel.append(node(doc, "h2", "", t("apiKeys.title")), node(doc, "p", "muted", t("apiKeys.intro")));
  panel.hidden = true;
  container.append(panel);
  try {
    panel.append(createApiKeysPanel(await request(API_KEYS_PATH), doc, request));
    panel.hidden = false;
    return panel;
  } catch {
    panel.remove();
    return null;
  }
}
