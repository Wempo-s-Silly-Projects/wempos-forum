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

// The lobby: one room for everybody.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { el } from "../core/dom.js";
import { currentLocale, t, tn } from "../core/i18n.js";
import { isStaff, state } from "../core/state.js";
import { gifPicker, messageBody } from "./bodies.js";

const MESSAGE_MAX = 500;
// What the server lets admins write.
const STAFF_MESSAGE_MAX = 50_000;

// Stays while the panel is closed, so opening it again only asks for what's new.
let log = [];
let lastId = 0;
let online = 0;

/** Puts new ones after the known ones; answers the new ones. */
export function addNew(known, found) {
  const fresh = found.filter((message, index) => !known.some(({ id }) => id === message.id) && found.findIndex(({ id }) => id === message.id) === index);
  return { all: [...known, ...fresh], fresh };
}

/** "@name " in front of what's typed, once. */
export function withMention(typed, username, max = MESSAGE_MAX) {
  const mention = `@${username} `;
  return typed.startsWith(mention) ? typed : (mention + typed.trimStart()).slice(0, max);
}

/** Without a number the server answers the newest page. */
export async function askLobby() {
  const answer = await api(lastId ? `/api/chat?after=${lastId}` : "/api/chat");
  online = answer.online;
  return answer;
}
const take = (messages, upTo = 0) => {
  const { all, fresh } = addNew(log, messages);
  log = all;
  lastId = Math.max(lastId, upTo, ...fresh.map(({ id }) => id));
  return fresh;
};
/** The first look, before the panel is open. */
export const useLobby = ({ messages, lastId: upTo }) => take(messages, upTo);

// Typed the way a person would, so Ctrl+Z takes it back.
async function mention(input, username) {
  input.focus();
  const typing = await import("/js/vendor/text-field-edit.js").catch(() => null);
  const text = withMention(input.value, username, input.maxLength);
  input.select();
  typing?.insertTextIntoField(input, text);
  if (input.value !== text) input.value = text;
  input.setSelectionRange(text.length, text.length);
}

export function lobby() {
  const count = el("p", { class: "chat-online chat-widget-lobby-online" });
  const list = el("div", { class: "chat-messages", data: { chatMessages: "" } });
  const error = el("p", { class: "chat-widget-lobby-error", hidden: true });
  const input = el("input", {
    type: "text", name: "body", class: "chat-widget-lobby-input", required: true, maxlength: isStaff() ? STAFF_MESSAGE_MAX : MESSAGE_MAX,
    placeholder: t("chat.messageLobby"), "aria-label": t("chat.messageLobby"),
  });

  function row(message) {
    const { id, body, author, createdAt } = message;
    const mine = Number(author.id) === Number(state.user?.id);
    const quoteCard = el("span");
    const node = el("div", { class: mine ? "chat-message chat-mine" : "chat-message", data: { chatMessageId: id } },
      el("p", { class: "chat-message-head" },
        el("span", { class: "chat-message-author", text: author.username }),
        isStaff(author) && el("span", { class: `role-badge role-badge-${author.role}`, text: t(author.role === "owner" ? "chat.roleOwner" : "chat.roleAdmin") }),
        el("time", { datetime: createdAt, text: new Date(createdAt).toLocaleString(currentLocale()) })),
      messageBody("chat-message-body", body),
      !mine && el("button", {
        type: "button", class: "chat-message-reply", "aria-label": t("chat.replyTo", { name: author.username }), text: t("chat.reply"),
        on: { click: () => mention(input, author.username) },
      }),
      quoteCard,
      isStaff() && el("button", {
        type: "button", class: "chat-message-delete", "aria-label": t("chat.deleteLobbyMessage"), text: "×",
        on: { click: ({ currentTarget }) => remove(id, node, currentTarget) },
      }));
    emit("place", "quote-card", quoteCard, { body, author });
    return node;
  }

  const add = (messages) => {
    count.textContent = tn("chat.onlineNow", online);
    if (!messages.length) return;
    list.append(...messages.map(row));
    list.scrollTop = list.scrollHeight;
  };
  const failed = (message) => {
    error.textContent = message;
    error.hidden = false;
  };

  async function remove(id, node, button) {
    button.disabled = true;
    try {
      await api(`/api/chat/${encodeURIComponent(id)}`, { method: "DELETE" });
      log = log.filter((message) => message.id !== id);
      node.remove();
    } catch (problem) {
      button.disabled = false;
      failed(problem.message);
    }
  }

  let sending = false;
  async function send(body) {
    if (!body || sending) return false;
    sending = true;
    try {
      const { message } = await api("/api/chat", { method: "POST", body: { body } });
      error.hidden = true;
      add(take([message]));
      return true;
    } catch (problem) {
      failed(problem.message || t("chat.sendFailed"));
      return false;
    } finally {
      sending = false;
    }
  }

  const gifs = gifPicker(send);
  const form = el("form", { class: "chat-widget-lobby-send" }, gifs.grid, input, gifs.toggle,
    el("button", { type: "submit", class: "button button-primary chat-widget-lobby-send-button", text: t("common.send") }));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const typed = input.value;
    if (await send(typed.trim()) && input.value === typed) input.value = "";
  });
  emit("mentions", input);

  add(log);
  return {
    box: el("div", { class: "chat-widget-lobby", hidden: true }, count, list, form, error),
    toEnd() { list.scrollTop = list.scrollHeight; },
    async refresh() {
      const { messages, lastId: upTo } = await askLobby();
      add(take(messages, upTo));
    },
  };
}
