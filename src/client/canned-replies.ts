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

// Canned replies (Discourse-parity C6, the discourse-templates module): a
// toolbar button opens a small searchable list of the staff-kept saved
// replies (api/canned-replies.ts); a pick goes in at the caret through
// field-edit.js (undoable) and never replaces text already written, so a
// selection is kept and the reply lands right after it. Search covers
// titles and bodies. Everything is textContent; nothing is rendered here.
import { api, fieldOf } from "./api.ts";
import type { ApiOptions } from "./api.ts";
import { replaceFieldRange } from "./field-edit.ts";
import { t } from "./i18n.ts";
import { maskSpoilers } from "./markdown.ts";
import { siteSetting } from "./site-settings.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const CANNED_REPLIES_MODULE = "discourse-templates";
export const CANNED_PREVIEW_CHARS = 140;
// Same caps as api/canned-replies.ts.
export const MAX_CANNED_TITLE = 100;
export const MAX_CANNED_BODY = 5000;
export const cannedRepliesOn = (doc: Document = globalThis.document): boolean => siteModuleOptedIn(CANNED_REPLIES_MODULE, doc);

export interface CannedReply {
  id: number | string;
  title: string;
  body: string;
}

interface CannedSearchable {
  title?: unknown;
  body?: unknown;
}

type CannedUser = { role?: unknown } | null | undefined;
type CannedRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;

const isStaff = (user: CannedUser): boolean => user?.role === "owner" || user?.role === "admin";

// cannedRepliesAllowed(user, doc): show the button? The server checks again.
export function cannedRepliesAllowed(user: CannedUser, doc: Document = globalThis.document): boolean {
  if (!user || !cannedRepliesOn(doc)) return false;
  return isStaff(user) || siteSetting("canned_replies_groups", doc) === "members";
}

// searchCannedReplies(replies, query) -> the replies whose title or body
// holds every word of the query (case-insensitive), in their given order.
export function searchCannedReplies<T extends CannedSearchable | null | undefined>(replies: readonly T[] | null | undefined, query: unknown): readonly T[] {
  const words = String(query ?? "").toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const list = Array.isArray(replies) ? replies : [];
  if (!words.length) return list;
  return list.filter((reply) => {
    const haystack = (String(reply?.title ?? "") + "\n" + String(reply?.body ?? "")).toLocaleLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

// previewOf(body) -> one masked line for the picker: spoilers are masked
// before the cut, so a saved ||spoiler|| never shows its insides here.
export const previewOf = (body: unknown): string => {
  const flat = maskSpoilers(String(body ?? "")).replace(/\s+/g, " ").trim();
  return flat.length > CANNED_PREVIEW_CHARS ? flat.slice(0, CANNED_PREVIEW_CHARS - 1) + "…" : flat;
};

// insertCannedReply(field, body): right after the selection (or at the
// caret), never over it. Undoable like every other composer insert.
export function insertCannedReply(field: HTMLTextAreaElement, body: unknown): void {
  const value = String(field.value ?? "");
  const end = Number.isInteger(field.selectionEnd) ? field.selectionEnd : value.length;
  replaceFieldRange(field, end, end, String(body ?? ""));
  field.focus?.();
}

function node<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

const itemButtons = (list: ParentNode): HTMLButtonElement[] => Array.from(list.querySelectorAll("button"));

function moveIn(list: ParentNode, search: HTMLElement, event: KeyboardEvent): void {
  const buttons = itemButtons(list);
  if (!buttons.length) return;
  const index = buttons.findIndex((button) => button === event.target);
  let next: number | null = null;
  if (event.key === "ArrowDown") next = index === -1 ? 0 : Math.min(index + 1, buttons.length - 1);
  if (event.key === "ArrowUp") next = index <= 0 ? -1 : index - 1;
  if (next === null) return;
  event.preventDefault();
  if (next === -1) search.focus();
  else buttons[next]?.focus();
}

// createCannedPanel(document, data, onPick) -> the open picker.
export function createCannedPanel(
  document: Document,
  { replies = [], canManage = false }: { replies?: readonly CannedReply[]; canManage?: boolean } = {},
  onPick: (reply: CannedReply) => unknown = () => {},
): HTMLElement {
  const panel = node(document, "div", undefined, "canned-replies");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("modules.label.cannedReplies"));
  const search = document.createElement("input");
  search.type = "search";
  search.className = "canned-replies-search";
  search.setAttribute("aria-label", t("cannedReplies.search"));
  search.placeholder = t("cannedReplies.search");
  const list = node(document, "ul", undefined, "canned-replies-list");
  const status = node(document, "p", "", "canned-replies-empty muted");
  status.setAttribute("role", "status");
  function paint(): void {
    if (!replies.length) {
      list.replaceChildren();
      status.textContent = t(canManage ? "cannedReplies.emptyStaff" : "cannedReplies.empty");
      return;
    }
    const found = searchCannedReplies(replies, search.value);
    status.textContent = found.length ? "" : t("cannedReplies.noMatches");
    list.replaceChildren(...found.map((reply) => {
      const item = node(document, "li");
      const pick = node(document, "button", undefined, "canned-replies-item");
      pick.type = "button";
      pick.append(node(document, "strong", reply.title), node(document, "span", previewOf(reply.body), "muted"));
      pick.addEventListener("click", () => onPick(reply));
      item.append(pick);
      return item;
    }));
  }
  search.addEventListener("input", paint);
  panel.addEventListener("keydown", (event: KeyboardEvent) => moveIn(list, search, event));
  paint();
  panel.append(search, status, list);
  return panel;
}

let panelCount = 0;

// The toolbar's canned replies button. Opens below the toolbar; Escape or a
// click outside closes it. The list is fetched fresh each time it opens; a
// pick bumps the reply's (private) use count, best-effort.
export function createCannedRepliesToggle(document: Document, field: HTMLTextAreaElement, { request = api }: { request?: CannedRequest } = {}): HTMLButtonElement {
  const button = node(document, "button", "📋", "composer-tool composer-tool-canned");
  button.type = "button";
  button.setAttribute("aria-label", t("modules.label.cannedReplies"));
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.title = t("cannedReplies.tooltip");
  panelCount += 1;
  const panelId = "canned-replies-" + panelCount;
  let panel: HTMLElement | null = null;
  let pending: object | null = null;
  const onOutside = (event: MouseEvent) => {
    // Every mousedown target in a document is a Node.
    if (panel && !panel.contains(event.target as Node | null) && event.target !== button) close();
  };
  const onDocumentKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && panel && !event.defaultPrevented) close();
  };
  function close(refocus = false): void {
    pending = null;
    panel?.remove();
    panel = null;
    button.setAttribute("aria-expanded", "false");
    button.removeAttribute("aria-controls");
    button.removeAttribute("aria-busy");
    document.removeEventListener?.("mousedown", onOutside);
    document.removeEventListener?.("keydown", onDocumentKey);
    if (refocus) button.focus?.();
  }
  const pick = (reply: CannedReply) => {
    close();
    insertCannedReply(field, reply.body);
    request("/api/canned-replies/" + encodeURIComponent(reply.id) + "/use", { method: "POST" }).catch(() => {});
  };
  function mount(next: HTMLElement, focusSelector: string): void {
    panel = next;
    next.id = panelId;
    next.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    });
    const toolbar = button.closest?.(".composer-toolbar");
    (toolbar ?? button).insertAdjacentElement("afterend", next);
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-controls", panelId);
    document.addEventListener?.("mousedown", onOutside);
    document.addEventListener?.("keydown", onDocumentKey);
    next.querySelector<HTMLElement>(focusSelector)?.focus?.();
  }
  function failurePanel(message: string | undefined): HTMLElement {
    const failed = node(document, "div", undefined, "canned-replies canned-replies-failed");
    failed.setAttribute("role", "dialog");
    failed.setAttribute("aria-label", t("modules.label.cannedReplies"));
    const note = node(document, "p", message || t("cannedReplies.loadFailed"), "canned-replies-empty");
    note.setAttribute("role", "alert");
    const retry = node(document, "button", t("common.retry"), "button button-secondary canned-replies-retry");
    retry.type = "button";
    retry.addEventListener("click", async () => { close(); await open(); });
    failed.append(note, retry);
    return failed;
  }
  async function open(): Promise<void> {
    const token = {};
    pending = token;
    button.setAttribute("aria-busy", "true");
    let data: unknown;
    try {
      data = await request("/api/canned-replies");
    } catch (error: unknown) {
      if (pending !== token) return;
      pending = null;
      button.removeAttribute("aria-busy");
      const message = fieldOf(error, "message");
      mount(failurePanel(typeof message === "string" ? message : undefined), ".canned-replies-retry");
      return;
    }
    if (pending !== token) return;
    pending = null;
    button.removeAttribute("aria-busy");
    const list: unknown = fieldOf(data, "replies");
    const replies: readonly CannedReply[] = Array.isArray(list) ? list : [];
    mount(createCannedPanel(document, { replies, canManage: fieldOf(data, "canManage") === true }, pick), ".canned-replies-search");
  }
  button.addEventListener("mousedown", (event: MouseEvent) => event.preventDefault());
  button.addEventListener("click", async () => {
    if (panel || pending) { close(); return; }
    await open();
  });
  return button;
}
