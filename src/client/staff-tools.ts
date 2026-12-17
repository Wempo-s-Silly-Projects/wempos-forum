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

// Staff tools for the four v4-adjacent modules (Discourse-parity F2 silence,
// A26 bulk hide/restore, A10 move reply, A7 whispers; api/silence.ts,
// bulk-actions.ts, move-posts.ts, whispers.ts). Desk panels for the first
// three, a staff-only box under the root post for whispers. Every route is
// admin/owner only on the server; this file only draws forms. All text goes
// in with textContent / .value.
import { api, fieldOf, type ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const SILENCE_MODULE = "user-silence";
export const SILENCE_PATH = "/api/admin/silence";
export const BULK_MODULE = "bulk-actions";
export const BULK_HIDE_PATH = "/api/admin/bulk-hide";
export const RESTORE_PATH = "/api/admin/posts/unhide";
export const MOVE_MODULE = "move-posts";
export const MOVE_PATH = "/api/admin/move-reply";
export const WHISPERS_MODULE = "whispers";
export const WHISPERS_PATH = "/api/whispers";
export const BULK_MAX = 50;
type Request = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;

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

function field(doc: Document, className: string, labelKey: string, type = "text", max = 0): HTMLInputElement {
  const input = node(doc, "input", className);
  input.type = type;
  if (max) input.maxLength = max;
  input.required = true;
  input.setAttribute("aria-label", t(labelKey));
  input.placeholder = t(labelKey);
  return input;
}

/** Whitespace/comma separated ids -> unique positive integers, at most BULK_MAX; null when anything else is in there. */
export function parseIds(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length || parts.length > BULK_MAX || !parts.every((part) => /^[0-9]{1,12}$/.test(part))) return null;
  const ids = [...new Set(parts.map(Number))].filter((id) => id >= 1);
  return ids.length ? ids : null;
}

export interface SilenceView { userId: number; username: string; expiresAt: string }

/** The GET /api/admin/silence answer, checked field by field. */
export function readSilences(data: unknown): SilenceView[] {
  const list = fieldOf(data, "silences");
  return (Array.isArray(list) ? list : []).flatMap((row: unknown): SilenceView[] => {
    const userId = Number(fieldOf(row, "userId"));
    const username = fieldOf(row, "username");
    const expiresAt = fieldOf(row, "expiresAt");
    return Number.isInteger(userId) && userId > 0 && typeof username === "string" && typeof expiresAt === "string"
      ? [{ userId, username, expiresAt }] : [];
  });
}

/** Desk panel: silence a member for N hours, and the list of who is silenced now. */
export function createSilencePanel(data: unknown, doc: Document = globalThis.document, request: Request = api as Request): HTMLElement {
  const box = node(doc, "div", "silence-panel");
  const status = node(doc, "p", "muted");
  status.setAttribute("role", "status");
  const reload = (): void => {
    request<unknown>(SILENCE_PATH).then((fresh) => { box.replaceWith(createSilencePanel(fresh, doc, request)); })
      .catch((error: unknown) => { status.textContent = messageOf(error); });
  };
  const form = node(doc, "form", "silence-form");
  const name = field(doc, "silence-name", "staffTools.username", "text", 40);
  const hours = field(doc, "silence-hours", "staffTools.hours", "number");
  hours.min = "1";
  hours.max = String(366 * 24);
  const reason = field(doc, "silence-reason", "staffTools.reason", "text", 500);
  const go = node(doc, "button", "button", t("staffTools.silence"));
  go.type = "submit";
  form.append(name, hours, reason, go);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    go.disabled = true;
    request(SILENCE_PATH, { method: "POST", body: { username: name.value.trim(), hours: Number(hours.value), reason: reason.value } })
      .then(reload).catch((error: unknown) => { status.textContent = messageOf(error); })
      .finally(() => { go.disabled = false; });
  });
  box.append(form, status);
  const list = node(doc, "ul", "silence-list");
  const rows = readSilences(data);
  if (!rows.length) list.append(node(doc, "li", "muted", t("staffTools.none")));
  for (const row of rows) {
    const item = node(doc, "li", "silence-row", `${row.username} · ${t("staffTools.until", { date: row.expiresAt.slice(0, 16).replace("T", " ") })}`);
    const lift = node(doc, "button", "button button-quiet", t("staffTools.lift"));
    lift.type = "button";
    lift.addEventListener("click", () => {
      lift.disabled = true;
      request(`${SILENCE_PATH}/${row.userId}`, { method: "DELETE" }).then(reload)
        .catch((error: unknown) => { status.textContent = messageOf(error); lift.disabled = false; });
    });
    item.append(lift);
    list.append(item);
  }
  box.append(list);
  return box;
}

/** Desk panel: hide (or restore) up to 50 posts by id. Restore uses the existing unhide route. */
export function createBulkPanel(doc: Document = globalThis.document, request: Request = api as Request): HTMLElement {
  const form = node(doc, "form", "bulk-panel");
  const ids = node(doc, "textarea", "bulk-ids");
  ids.rows = 3;
  ids.required = true;
  ids.setAttribute("aria-label", t("staffTools.postIds"));
  ids.placeholder = t("staffTools.postIds");
  const reason = field(doc, "bulk-reason", "staffTools.reason", "text", 500);
  reason.required = false;
  const hide = node(doc, "button", "button", t("staffTools.hide"));
  hide.type = "submit";
  const restore = node(doc, "button", "button button-quiet", t("staffTools.restore"));
  restore.type = "button";
  const status = node(doc, "p", "muted");
  status.setAttribute("role", "status");
  const run = (path: string, send: (list: number[]) => Record<string, unknown>, show: (answer: unknown) => string): void => {
    const list = parseIds(ids.value);
    if (!list) { status.textContent = t("staffTools.postIds"); return; }
    hide.disabled = true;
    restore.disabled = true;
    request<unknown>(path, { method: "POST", body: send(list) })
      .then((answer) => { status.textContent = show(answer); })
      .catch((error: unknown) => { status.textContent = messageOf(error); })
      .finally(() => { hide.disabled = false; restore.disabled = false; });
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run(BULK_HIDE_PATH, (list) => ({ ids: list, reason: reason.value }),
      (a) => t("staffTools.bulkDone", { count: Number(fieldOf(a, "hidden")) || 0, skipped: Number(fieldOf(a, "skipped")) || 0 }));
  });
  restore.addEventListener("click", () => {
    run(RESTORE_PATH, (list) => ({ ids: list }),
      (a) => t("staffTools.bulkDone", { count: Number(fieldOf(a, "restored")) || 0, skipped: 0 }));
  });
  form.append(ids, reason, hide, restore, status);
  return form;
}

/** Desk panel: move one reply under another public post. */
export function createMovePanel(doc: Document = globalThis.document, request: Request = api as Request): HTMLElement {
  const form = node(doc, "form", "move-panel");
  const reply = field(doc, "move-reply", "staffTools.replyId", "number");
  const root = field(doc, "move-root", "staffTools.rootId", "number");
  const reason = field(doc, "move-reason", "staffTools.reason", "text", 500);
  reason.required = false;
  const go = node(doc, "button", "button", t("staffTools.move"));
  go.type = "submit";
  const status = node(doc, "p", "muted");
  status.setAttribute("role", "status");
  form.append(reply, root, reason, go, status);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    go.disabled = true;
    request(MOVE_PATH, { method: "POST", body: { replyId: Number(reply.value), rootId: Number(root.value), reason: reason.value } })
      .then(() => { status.textContent = t("staffTools.moved"); })
      .catch((error: unknown) => { status.textContent = messageOf(error); })
      .finally(() => { go.disabled = false; });
  });
  return form;
}

export interface WhisperView { id: number; body: string; author: string | null }

export function readWhispers(data: unknown): WhisperView[] {
  const list = fieldOf(data, "whispers");
  return (Array.isArray(list) ? list : []).flatMap((row: unknown): WhisperView[] => {
    const id = Number(fieldOf(row, "id"));
    const body = fieldOf(row, "body");
    const name = fieldOf(fieldOf(row, "author"), "username");
    return Number.isInteger(id) && id > 0 && typeof body === "string" ? [{ id, body, author: typeof name === "string" ? name : null }] : [];
  });
}

/** The staff-only whisper box under a root post. Returns null for non-staff callers' sake never: the server refuses them, the thread page only mounts it for staff. */
export function createWhisperBox(rootId: number, data: unknown, doc: Document = globalThis.document, request: Request = api as Request): HTMLElement {
  const box = node(doc, "section", "whispers");
  box.append(node(doc, "h3", "", t("whispers.title")));
  const status = node(doc, "p", "muted");
  status.setAttribute("role", "status");
  const reload = (): void => {
    request<unknown>(`${WHISPERS_PATH}?root=${rootId}`).then((fresh) => { box.replaceWith(createWhisperBox(rootId, fresh, doc, request)); })
      .catch((error: unknown) => { status.textContent = messageOf(error); });
  };
  const list = node(doc, "ul", "whisper-list");
  for (const whisper of readWhispers(data)) {
    const item = node(doc, "li", "whisper", `${whisper.author ?? ""}: ${whisper.body}`);
    const remove = node(doc, "button", "button button-quiet", t("common.delete"));
    remove.type = "button";
    remove.addEventListener("click", () => {
      remove.disabled = true;
      request(`${WHISPERS_PATH}/${whisper.id}`, { method: "DELETE" }).then(reload)
        .catch((error: unknown) => { status.textContent = messageOf(error); remove.disabled = false; });
    });
    item.append(remove);
    list.append(item);
  }
  const form = node(doc, "form", "whisper-form");
  const text = node(doc, "textarea", "whisper-body");
  text.rows = 2;
  text.maxLength = 2000;
  text.required = true;
  text.setAttribute("aria-label", t("whispers.placeholder"));
  text.placeholder = t("whispers.placeholder");
  const add = node(doc, "button", "button", t("whispers.add"));
  add.type = "submit";
  form.append(text, add);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    add.disabled = true;
    request(WHISPERS_PATH, { method: "POST", body: { rootId, body: text.value } }).then(reload)
      .catch((error: unknown) => { status.textContent = messageOf(error); })
      .finally(() => { add.disabled = false; });
  });
  box.append(list, form, status);
  return box;
}

const isStaffUser = (user: unknown): boolean => fieldOf(user, "role") === "owner" || fieldOf(user, "role") === "admin";

/** Thread page: for admins only (and only while the module is on), one read and the whisper box under the root post. */
export async function attachWhispers(
  rootCard: HTMLElement | null | undefined, viewer: unknown, doc: Document = globalThis.document, request: Request = api as Request,
): Promise<HTMLElement | null> {
  if (!rootCard || !isStaffUser(viewer) || !siteModuleOptedIn(WHISPERS_MODULE, doc)) return null;
  const rootId = Number(fieldOf(fieldOf(rootCard, "dataset"), "postId"));
  if (!Number.isInteger(rootId) || rootId < 1) return null;
  const data = await request<unknown>(`${WHISPERS_PATH}?root=${rootId}`);
  const box = createWhisperBox(rootId, data, doc, request);
  rootCard.after(box);
  return box;
}
