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

// Wempo Chat lives on its own site; its reports, lobby and accounts are
// looked after from here.
import { api } from "../core/api.js";
import { el, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { roleChip } from "../core/people.js";
import { actionButton, dateTime, empty } from "./parts.js";
import { pickView, viewSwitch } from "./views.js";

const BASE = "/api/admin/wempo-chat";
const NAME_LENGTH = 32;

const quiet = (action, key, data) => actionButton(action, t(key), data, "button button-quiet");
const loud = (action, key, data) => actionButton(action, t(key), data, "button button-danger");
const log = (rows, draw) => el("div", { class: "chat-log" }, rows.length ? rows.map(draw) : empty("desk.wempoChat.empty"));

const message = (removable) => ({ id, author, createdAt, body }) => el("article", { class: "chat-log-row", data: { wchatMessageId: id } },
  el("p", { class: "chat-log-head" }, el("strong", { text: author.username ?? author.forumUsername ?? "?" }), el("time", { datetime: createdAt, text: dateTime(createdAt) })),
  el("p", { class: "chat-log-body", text: body }),
  removable && loud("wchat-remove", "desk.chatLog.deleteMessage", { messageId: id }));

const report = ({ id, reporter, between: [a, b], reason, createdAt }) => el("article", { class: "report-queue-item chat-log-row" },
  el("p", { class: "chat-log-head", text: t("desk.wempoChat.reported", { reporter: reporter ?? "?", a: a ?? "?", b: b ?? "?", reason }) }),
  el("time", { datetime: createdAt, text: dateTime(createdAt) }),
  el("p", { class: "button-row" }, quiet("wchat-read", "desk.wempoChat.read", { reportId: id }), quiet("wchat-resolve", "desk.wempoChat.resolve", { reportId: id })),
  el("div", { class: "wchat-thread" }));

const account = ({ username, role, forumUsername, disabled }) => el("article", { class: "chat-log-row", data: { wchatUsername: username } },
  el("p", { class: "chat-log-head" }, el("strong", { text: username }), roleChip(role),
    forumUsername && el("span", { class: "muted", text: t("desk.wempoChat.fromForum", { username: forumUsername }) }),
    disabled && el("span", { class: "chat-log-banned", text: t("desk.wempoChat.off") })),
  role !== "owner" && (disabled ? quiet("wchat-toggle", "desk.wempoChat.switchOn", { username, disabled: "1" })
    : loud("wchat-toggle", "desk.wempoChat.switchOff", { username, disabled: "0" })));

const accounts = (rows) => el("section", {},
  el("p", { class: "button-row" },
    el("input", { type: "search", maxlength: NAME_LENGTH, "aria-label": t("desk.wempoChat.find"), placeholder: t("desk.wempoChat.find"), data: { wchatQuery: "" } }),
    quiet("wchat-find", "desk.wempoChat.find")),
  el("div", { class: "wchat-accounts" }, log(rows, account)));

const LISTS = Object.freeze({
  reports: { field: "reports", draw: (rows) => log(rows, report) },
  lobby: { field: "messages", draw: (rows) => log(rows, message(true)) },
  accounts: { field: "accounts", draw: accounts },
});
const VIEWS = Object.freeze([["reports", "desk.wempoChat.reports"], ["lobby", "chat.tabLobby"], ["accounts", "desk.wempoChat.accounts"]]);

export const wempoChat = {
  load: async (ask, asked) => {
    const view = pickView(VIEWS, asked);
    return { view, rows: (await ask(`${BASE}/${view}`))[LISTS[view].field] };
  },
  build: ({ view, rows }) => [viewSwitch("/admin/wempo-chat", VIEWS, view), LISTS[view].draw(rows)],
};

const reportPath = ({ reportId }, action) => `${BASE}/reports/${encodeURIComponent(reportId)}/${action}`;

export const ACTIONS = {
  "wchat-read": async (button) => {
    const { messages } = await api(reportPath(button.dataset, "messages"));
    button.closest(".report-queue-item").querySelector(".wchat-thread").replaceChildren(log(messages, message(false)));
  },
  "wchat-resolve": async (button) => {
    await api(reportPath(button.dataset, "resolve"), { method: "POST" });
    button.closest(".report-queue-item").remove();
    setMessage(t("admin.msg.reportResolved"));
  },
  "wchat-remove": async (button) => {
    await api(`${BASE}/lobby/${encodeURIComponent(button.dataset.messageId)}`, { method: "DELETE" });
    button.closest("[data-wchat-message-id]").remove();
    setMessage(t("admin.msg.chatDeleted"));
  },
  "wchat-find": async (button) => {
    const section = button.closest("section");
    const query = section.querySelector("[data-wchat-query]").value.trim();
    const { accounts: found } = await api(`${BASE}/accounts?q=${encodeURIComponent(query)}`);
    section.querySelector(".wchat-accounts").replaceChildren(log(found, account));
  },
  "wchat-toggle": async (button) => {
    const { username, disabled } = button.dataset;
    const { account: now } = await api(`${BASE}/accounts`, { method: "POST", body: { username, disabled: disabled !== "1" } });
    button.closest("[data-wchat-username]").replaceWith(account(now));
    setMessage(t("desk.wempoChat.saved"));
  },
};
