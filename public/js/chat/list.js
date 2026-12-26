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

// The list of chats: start one, make a group, find one, open one.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { icon } from "../core/icons.js";
import { shortTimeAgo } from "../core/time.js";
import { effectsOn, gifIn, pictureIn, setEffects } from "./bodies.js";
import { allChats, hasOlderGroups, isGroup, keyOf, loadOlderGroups, mutes, pins, sortedChats, startChat, titleOf } from "./chats.js";
import { newGroupBox } from "./groups.js";
import { letterAvatar } from "./messages.js";

const FIND_MAX = 40;
const PREVIEW_MAX = 60;

/** One line about the last message; shorter once it's read. */
export function previewOf({ lastMessagePreview: text, unread }) {
  if (gifIn(text)) return "GIF";
  if (pictureIn(text)) return t("dm.imagePreview");
  if (!text) return unread > 0 ? "" : t("chat.noMessages");
  return unread > 0 || text.length <= PREVIEW_MAX ? text : `${text.slice(0, PREVIEW_MAX - 1)}…`;
}

function chatRow(chat, { pinned, muted, open }) {
  const [key, title] = [keyOf(chat), titleOf(chat)];
  const [isPinned, isMuted] = [pinned.includes(key), muted.includes(key)];
  const avatar = isGroup(chat) ? letterAvatar(title) : letterAvatar(title, chat.other?.role);
  avatar.classList.toggle("is-group", isGroup(chat));
  const row = el("button", { type: "button", class: "chat-widget-thread", data: { chat: key }, on: { click: () => open(chat) } }, avatar,
    el("span", { class: chat.unread > 0 ? "chat-widget-thread-name has-unread" : "chat-widget-thread-name" }, title,
      isPinned && el("span", { class: "chat-widget-thread-pin" }, icon("pin"), el("span", { class: "visually-hidden", text: t("dm.pinnedLabel") })),
      isMuted && el("span", { class: "chat-widget-thread-muted", text: t("dm.mutedLabel") })),
    el("span", { class: "chat-widget-thread-preview", text: previewOf(chat) }),
    el("span", { class: "chat-widget-thread-time", title: chat.lastMessageAt ?? "", text: chat.lastMessageAt ? shortTimeAgo(chat.lastMessageAt) : "" }));
  row.classList.toggle("is-pinned", isPinned);
  row.classList.toggle("is-muted", isMuted);
  return row;
}

const tickBox = (className, label, checked, change, { title, boxClass } = {}) =>
  el("label", { class: className, title }, el("input", { type: "checkbox", class: boxClass, checked, on: { change: ({ target }) => change(target.checked) } }), el("span", { text: label }));

/** open(chat) shows a chat from the list, openId(kind, id) one that was just made. */
export function chatList({ open, openId }) {
  let find = "";
  let unreadOnly = false;
  const rows = el("div", { class: "chat-widget-threads" });
  const status = el("span", { class: "visually-hidden", role: "status" });
  const error = el("p", { class: "chat-widget-new-error", hidden: true });
  const failed = (message) => {
    error.textContent = message;
    error.hidden = false;
  };

  const older = el("button", { type: "button", class: "chat-widget-older chat-widget-older-groups", text: t("dm.olderGroups") });
  older.addEventListener("click", async () => {
    older.disabled = true;
    try {
      await loadOlderGroups();
      paint();
    } catch (problem) {
      failed(problem.message || t("chat.chatFailed"));
    } finally {
      older.disabled = false;
    }
  });

  function paint() {
    const focused = rows.contains(document.activeElement) ? document.activeElement.dataset.chat : null;
    const [all, pinned, muted] = [allChats(), pins.read(), mutes.read()];
    const shown = sortedChats(all, { find, unreadOnly, pinned });
    const nothing = unreadOnly ? "chat.noUnreadChats" : "chat.noFilterMatch";
    const empty = shown.length ? "" : t(all.length ? nothing : "chat.noChats");
    rows.replaceChildren(
      ...(empty ? [el("p", { class: "chat-widget-empty", text: empty })] : []),
      ...shown.map((chat) => chatRow(chat, { pinned, muted, open })),
      ...(hasOlderGroups() ? [older] : []), error);
    // Screen readers hear that nothing matches, not only that rows are gone.
    status.textContent = all.length ? empty : "";
    if (focused) rows.querySelector(`[data-chat="${focused}"]`)?.focus();
  }

  const name = el("input", { type: "text", name: "username", class: "chat-widget-new-input", placeholder: t("chat.newChatPlaceholder"), "aria-label": t("chat.newChatUsername"), autocomplete: "off" });
  const start = el("button", { type: "submit", class: "button button-primary chat-widget-new-send", text: t("chat.newChat") });
  const newChat = el("form", { class: "chat-widget-new" }, name, start);
  newChat.addEventListener("submit", async (event) => {
    event.preventDefault();
    const username = name.value.trim();
    if (!username || start.disabled) return;
    start.disabled = true;
    error.hidden = true;
    try {
      const id = await startChat({ username });
      name.value = "";
      await openId("dm", id);
    } catch (problem) {
      failed(problem.message || t("chat.chatFailed"));
    } finally {
      start.disabled = false;
    }
  });

  const finder = el("input", {
    type: "search", class: "chat-widget-filter", maxlength: FIND_MAX, placeholder: t("chat.filterChats"), "aria-label": t("chat.filterChats"), autocomplete: "off",
    on: { input() { find = finder.value; paint(); } },
  });

  return {
    box: el("div", { class: "chat-widget-list" }, newChat, newGroupBox((id) => openId("group", id), failed),
      tickBox("chat-widget-effects", t("dm.effects"), effectsOn(), setEffects, { title: t("dm.effectsHint"), boxClass: "chat-widget-effects-box" }),
      el("div", { class: "chat-widget-filter-wrap" }, finder, tickBox("chat-widget-unread-only", t("chat.unreadOnly"), false, (on) => { unreadOnly = on; paint(); }), status),
      rows),
    paint,
  };
}
