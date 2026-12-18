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

// Canned replies on the Site settings page (Discourse-parity C6): under the
// discourse-templates module's switch, staff add, edit and delete the
// shared saved replies (api/canned-replies.ts). The list is sorted the
// way the composer picker shows it (most used first); the use counts are
// shown here only, never to members. Everything is textContent.
import { api, fieldOf } from "../api.ts";
import type { ApiOptions } from "../api.ts";
import { t } from "../i18n.ts";
import { MAX_CANNED_BODY, MAX_CANNED_TITLE } from "../canned-replies.ts";

const PATH = "/api/admin/canned-replies";

interface CannedReply { id: number | string; title: string; body: string; uses?: unknown }
interface CannedRepliesPanel extends HTMLDivElement { ready?: Promise<void> }
type CannedRequest = (path: string, options?: ApiOptions) => Promise<unknown>;
const failureText = (error: unknown): string => {
  const message = fieldOf(error, "message");
  return (typeof message === "string" && message) || t("permalinks.failed");
};

function node<K extends keyof HTMLElementTagNameMap>(
  document: Document, tag: K, value?: string, className?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function field(document: Document, label: string, control: HTMLElement): HTMLLabelElement {
  const wrap = node(document, "label", undefined, "permalinks-field");
  wrap.append(node(document, "span", label), control);
  return wrap;
}

// createCannedRepliesPanel(document, request) -> the panel; it loads itself.
export function createCannedRepliesPanel(document: Document, request: CannedRequest = api): CannedRepliesPanel {
  const panel: CannedRepliesPanel = node(document, "div", undefined, "permalinks canned-replies-admin");
  panel.append(node(document, "h4", t("modules.label.cannedReplies")), node(document, "p", t("cannedReplies.adminNote"), "muted"));
  const title = document.createElement("input");
  Object.assign(title, { type: "text", maxLength: MAX_CANNED_TITLE });
  const body = document.createElement("textarea");
  Object.assign(body, { rows: 5, maxLength: MAX_CANNED_BODY });
  const save = node(document, "button", t("cannedReplies.create"), "button");
  save.type = "button";
  const cancel = node(document, "button", t("common.cancel"), "button-link");
  cancel.type = "button";
  cancel.hidden = true;
  const status = node(document, "p", "", "permalinks-status");
  status.setAttribute("role", "status");
  const list = node(document, "ul", undefined, "permalinks-list");
  const form = node(document, "div", undefined, "permalinks-form canned-replies-form");
  form.append(field(document, t("cannedReplies.replyTitle"), title), field(document, t("cannedReplies.replyBody"), body), save, cancel);
  panel.append(form, status, list);
  let editing: number | string | null = null;

  function resetForm(): void {
    editing = null;
    title.value = "";
    body.value = "";
    save.textContent = t("cannedReplies.create");
    cancel.hidden = true;
  }

  function startEdit(reply: CannedReply): void {
    editing = reply.id;
    title.value = reply.title;
    body.value = reply.body;
    save.textContent = t("common.save");
    cancel.hidden = false;
    title.focus?.();
  }

  async function refresh(): Promise<void> {
    const data = await request(PATH);
    const raw = fieldOf(data, "replies");
    const replies: CannedReply[] = Array.isArray(raw) ? raw : [];
    if (!replies.length) {
      list.replaceChildren(node(document, "li", t("cannedReplies.emptyStaff"), "muted"));
      return;
    }
    list.replaceChildren(...replies.map((reply) => {
      const item = node(document, "li");
      const edit = node(document, "button", t("common.edit"), "button-link");
      edit.type = "button";
      edit.addEventListener("click", () => startEdit(reply));
      const remove = node(document, "button", t("common.delete"), "button-link");
      remove.type = "button";
      remove.addEventListener("click", async () => {
        remove.disabled = true;
        try {
          await request(PATH + "?id=" + encodeURIComponent(reply.id), { method: "DELETE" });
          if (editing === reply.id) resetForm();
        } catch (error) {
          status.textContent = failureText(error);
        }
        await refresh();
      });
      item.append(node(document, "strong", reply.title),
        node(document, "span", t("cannedReplies.uses", { count: Number(reply.uses) || 0 }), "muted"), edit, remove,
        node(document, "pre", reply.body, "canned-replies-body"));
      return item;
    }));
  }

  cancel.addEventListener("click", resetForm);
  save.addEventListener("click", async () => {
    save.disabled = true;
    status.textContent = "";
    try {
      const payload = { title: title.value, body: body.value };
      if (editing) await request(PATH + "?id=" + encodeURIComponent(editing), { method: "PUT", body: payload });
      else await request(PATH, { method: "POST", body: payload });
      resetForm();
      status.textContent = t("cannedReplies.saved");
      await refresh();
    } catch (error) {
      status.textContent = failureText(error);
    } finally {
      save.disabled = false;
    }
  });

  panel.ready = refresh().catch(() => {
    list.replaceChildren(node(document, "li", t("cannedReplies.emptyStaff"), "muted"));
  });
  return panel;
}
