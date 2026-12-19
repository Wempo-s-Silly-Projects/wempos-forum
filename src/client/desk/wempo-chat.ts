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

// The admin panel's Wempo Chat page (owner ask, 2026-12-19): chat moved out
// of the forum to chat.wempos-forum.com and is moderated from here. Rows come
// from api/wempo-chat-mod.ts, which passes Wempo Chat's own shapes through.
// Buttons carry data-action names handled in ../routes/admin.ts (wchat-*).
import { addText } from "../forms.ts";
import { currentLocale, t } from "../i18n.ts";

/** A chat author: a chat account, or an imported forum name not yet linked. */
export interface ChatPerson {
  readonly username?: string;
  readonly role?: string;
  readonly legacy?: boolean;
  readonly forumUsername?: string | null;
}

export interface ChatMessage {
  readonly id: number;
  readonly body: string;
  readonly createdAt: string;
  readonly author: ChatPerson;
}

export interface ChatReport {
  readonly id: number;
  readonly reporter: string | null;
  readonly between: readonly (string | null)[];
  readonly reason: string;
  readonly createdAt: string;
}

export interface ChatAccount {
  readonly username: string;
  readonly displayName: string;
  readonly role: string;
  readonly disabled: boolean;
  readonly forumUsername: string | null;
}

const when = (value: string): string => new Date(value).toLocaleString(currentLocale());
const personName = (person: ChatPerson): string => person.username ?? person.forumUsername ?? "?";

function actionButton(document: Document, action: string, label: string, data: Record<string, string>, danger = false): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = danger ? "button button-danger" : "button button-quiet";
  button.dataset.action = action;
  for (const [key, value] of Object.entries(data)) button.dataset[key] = value;
  button.textContent = label;
  return button;
}

function emptyList(document: Document): HTMLDivElement {
  const list = document.createElement("div");
  list.className = "chat-log";
  addText(document, list, "p", t("desk.wempoChat.empty"), "empty-state");
  return list;
}

/** Messages, oldest first as chat sends them; `removable` adds a remove button. */
export function createChatMessages(messages: readonly ChatMessage[], document: Document, removable: boolean): HTMLDivElement {
  if (!messages.length) return emptyList(document);
  const list = document.createElement("div");
  list.className = "chat-log";
  for (const message of messages) {
    const row = document.createElement("article");
    row.className = "chat-log-row";
    row.dataset.wchatMessageId = String(message.id);
    const head = document.createElement("p");
    head.className = "chat-log-head";
    addText(document, head, "strong", personName(message.author));
    addText(document, head, "time", when(message.createdAt));
    row.append(head);
    addText(document, row, "p", message.body, "chat-log-body");
    if (removable) {
      row.append(actionButton(document, "wchat-remove", t("desk.chatLog.deleteMessage"), { messageId: String(message.id) }, true));
    }
    list.append(row);
  }
  return list;
}

export function createChatReports(reports: readonly ChatReport[], document: Document): HTMLDivElement {
  if (!reports.length) return emptyList(document);
  const list = document.createElement("div");
  list.className = "chat-log";
  for (const report of reports) {
    const item = document.createElement("article");
    item.className = "report-queue-item chat-log-row";
    addText(document, item, "p", t("desk.wempoChat.reported", {
      reporter: report.reporter ?? "?",
      a: report.between[0] ?? "?",
      b: report.between[1] ?? "?",
      reason: report.reason,
    }), "chat-log-head");
    addText(document, item, "time", when(report.createdAt));
    const actions = document.createElement("p");
    actions.className = "button-row";
    actions.append(
      actionButton(document, "wchat-read", t("desk.wempoChat.read"), { reportId: String(report.id) }),
      actionButton(document, "wchat-resolve", t("desk.wempoChat.resolve"), { reportId: String(report.id) }),
    );
    item.append(actions);
    const thread = document.createElement("div");
    thread.className = "wchat-thread";
    item.append(thread);
    list.append(item);
  }
  return list;
}

export function createChatAccountRow(account: ChatAccount, document: Document): HTMLElement {
  const row = document.createElement("article");
  row.className = "chat-log-row";
  row.dataset.wchatUsername = account.username;
  const head = document.createElement("p");
  head.className = "chat-log-head";
  addText(document, head, "strong", account.username);
  if (account.role === "owner" || account.role === "admin") {
    addText(document, head, "span", account.role === "owner" ? t("desk.chatLog.owner") : t("desk.chatLog.admin"),
      "role-badge role-badge-" + account.role);
  }
  if (account.forumUsername) addText(document, head, "span", t("desk.wempoChat.fromForum", { username: account.forumUsername }), "muted");
  if (account.disabled) addText(document, head, "span", t("desk.wempoChat.off"), "chat-log-banned");
  row.append(head);
  if (account.role !== "owner") {
    row.append(account.disabled
      ? actionButton(document, "wchat-toggle", t("desk.wempoChat.switchOn"), { username: account.username, disabled: "1" })
      : actionButton(document, "wchat-toggle", t("desk.wempoChat.switchOff"), { username: account.username, disabled: "0" }, true));
  }
  return row;
}

export function createChatAccountList(accounts: readonly ChatAccount[], document: Document): HTMLDivElement {
  if (!accounts.length) return emptyList(document);
  const list = document.createElement("div");
  list.className = "chat-log";
  for (const account of accounts) list.append(createChatAccountRow(account, document));
  return list;
}

export function createChatAccounts(accounts: readonly ChatAccount[], document: Document): HTMLElement {
  const wrap = document.createElement("section");
  const search = document.createElement("p");
  search.className = "button-row";
  const input = document.createElement("input");
  input.type = "search";
  input.maxLength = 32;
  input.dataset.wchatQuery = "";
  input.setAttribute("aria-label", t("desk.wempoChat.find"));
  input.placeholder = t("desk.wempoChat.find");
  search.append(input, actionButton(document, "wchat-find", t("desk.wempoChat.find"), {}));
  const results = document.createElement("div");
  results.className = "wchat-accounts";
  results.append(createChatAccountList(accounts, document));
  wrap.append(search, results);
  return wrap;
}
