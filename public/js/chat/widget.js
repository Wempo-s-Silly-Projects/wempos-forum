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

// The chat button in the corner and the panel it opens: the lobby and the
// member's private messages. It's here once somebody pressed "message" and
// their chats could be read; for everybody else it does nothing at all.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { icon } from "../core/icons.js";
import { liveConnected, onLive } from "../core/live.js";
import { startPoll } from "../core/poll.js";
import { state } from "../core/state.js";
import { forgetGifs } from "./bodies.js";
import { askChats, findChat, forgetChat, keyOf, markRead, pathOf, startChat, tellUnread, useChats } from "./chats.js";
import { askConversation, conversation } from "./conversation.js";
import { chatList } from "./list.js";
import { askLobby, lobby, useLobby } from "./lobby.js";

// How often the open panel asks, and how often it still does while the live
// connection says what's new: it doesn't say everything.
const CHATS_MS = 5_000;
const CHATS_LIVE_MS = 30_000;
const LOBBY_MS = 15_000;
const LOBBY_LIVE_MS = 60_000;
const CLOSED_MS = 30_000;

let launcher = null;
let badge = null;
let hasLobby = false;
let panel = null;
let starting = null;

const quietly = (work) => work.catch(() => { /* the next round asks again */ });

function paintBadge() {
  const count = tellUnread();
  badge.textContent = count;
  badge.hidden = count === 0;
}
function takeChats(answer) {
  useChats(answer);
  paintBadge();
  panel?.chatsChanged();
}
const refreshChats = async () => takeChats(await askChats());

/** A timer that rests in a background tab and slows down with the live connection. */
function whileOpen(every, everyLive, run) {
  let last = Date.now();
  return setInterval(() => {
    if (document.hidden || (liveConnected() && Date.now() - last < everyLive)) return;
    last = Date.now();
    run();
  }, every);
}

function openPanel() {
  let shown = null;
  let wanted = null;
  let tab = "dms";

  const holder = el("div", { class: "chat-widget-conversation" });
  const list = chatList({ open: (chat) => quietly(open(chat)), openId });
  const room = hasLobby ? lobby() : null;

  const tabButton = (name, label) => el("button", { type: "button", class: "chat-widget-tab", data: { widgetTab: name }, text: t(label), on: { click: () => show(name) } });
  const tabs = [room && tabButton("lobby", "chat.tabLobby"), tabButton("dms", "chat.tabDms")].filter(Boolean);

  function layout() {
    for (const button of tabs) button.setAttribute("aria-pressed", String(button.dataset.widgetTab === tab));
    if (room) room.box.hidden = tab !== "lobby";
    list.box.hidden = tab !== "dms" || shown !== null;
    holder.hidden = tab !== "dms" || shown === null;
  }
  function show(name) {
    tab = name;
    layout();
    if (tab !== "lobby") return;
    room.toEnd();
    quietly(room.refresh());
  }

  function backToList() {
    wanted = shown = null;
    holder.replaceChildren();
    list.paint();
    layout();
  }
  // Out of the group, or it's gone.
  async function leave(key) {
    forgetChat(key);
    if (wanted === key) backToList();
    await quietly(refreshChats());
  }

  async function ask(chat) {
    try {
      return await askConversation(chat);
    } catch (error) {
      const key = keyOf(chat);
      if (error.status === 404 && chat.kind === "group") await leave(key);
      else if (wanted === key && shown?.key !== key) wanted = shown?.key ?? null;
      throw error;
    }
  }
  const sawIt = async (chat) => {
    await api(`${pathOf(chat)}/read`, { method: "POST" });
    markRead(keyOf(chat));
    paintBadge();
  };

  async function open(chat) {
    const key = keyOf(chat);
    wanted = key;
    const answer = await ask(chat);
    // Closed, or on to another one while it was loading.
    if (panel !== me || wanted !== key) return;
    shown = conversation(chat, answer, { back: backToList, changed: () => { paintBadge(); quietly(refreshChats()); }, refresh: again, left: () => leave(key) });
    holder.replaceChildren(...shown.parts);
    layout();
    // Drawn once it can be measured, so it opens at the newest message.
    shown.update(answer);
    if (box.contains(document.activeElement) || document.activeElement === document.body) box.focus();
    if (answer.unread > 0) quietly(sawIt(chat));
  }
  async function again() {
    const now = shown;
    if (!now) return;
    const answer = await ask(now.chat);
    if (panel !== me || shown !== now) return;
    now.update(answer);
    if (answer.unread > 0) quietly(sawIt(now.chat));
  }
  async function openId(kind, id) {
    show("dms");
    await quietly(refreshChats());
    const chat = { kind, id };
    await open(findChat(keyOf(chat)) ?? chat);
  }

  const box = el("div", { class: "chat-widget-panel", role: "dialog", "aria-label": t("chat.title"), tabindex: "-1", on: {
    keydown(event) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      close();
    },
  } },
  el("div", { class: "chat-widget-head" },
    el("span", { class: "chat-widget-title", text: t("chat.heading") }), el("div", { class: "chat-widget-tabs" }, tabs),
    el("button", { type: "button", class: "chat-widget-close", "aria-label": t("chat.closePanel"), text: "×", on: { click: close } })),
  list.box, holder, room?.box);

  const timers = [
    whileOpen(CHATS_MS, CHATS_LIVE_MS, refresh),
    ...(room ? [whileOpen(LOBBY_MS, LOBBY_LIVE_MS, () => quietly(room.refresh()))] : []),
  ];
  function refresh() {
    quietly(refreshChats());
    quietly(again());
  }
  function close() {
    timers.forEach(clearInterval);
    const hadFocus = box.contains(document.activeElement);
    box.remove();
    panel = null;
    forgetGifs();
    launcher.setAttribute("aria-expanded", "false");
    if (hadFocus) launcher.focus();
  }

  const me = { close, refresh, openId, refreshLobby: () => room && quietly(room.refresh()), chatsChanged: () => { if (!shown) list.paint(); } };
  panel = me;
  document.body.append(box);
  launcher.setAttribute("aria-expanded", "true");
  list.paint();
  show(room ? "lobby" : "dms");
  box.focus();
  return me;
}

function listen() {
  let missed = false;
  const refresh = () => (panel ? panel.refresh() : quietly(refreshChats()));
  const changed = () => {
    if (document.hidden) missed = true;
    else refresh();
  };
  onLive("dm", changed);
  onLive("hello", ({ gap }) => { if (gap) changed(); });
  onLive("lobby", () => { if (!document.hidden) panel?.refreshLobby(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !missed) return;
    missed = false;
    refresh();
  });
}

async function start() {
  const first = await askChats();
  hasLobby = await askLobby().then((answer) => { useLobby(answer); return true; }, () => false);
  badge = el("span", { class: "chat-widget-badge", hidden: true });
  launcher = el("button", { type: "button", class: "chat-widget-launcher", "aria-label": t("chat.title"), "aria-expanded": "false", on: {
    click() {
      if (panel) panel.close();
      else {
        openPanel();
        quietly(refreshChats());
      }
    },
  } }, el("span", { class: "chat-widget-glyph", "aria-hidden": "true" }, icon("chat")), badge);
  document.body.append(launcher);
  takeChats(first);
  startPoll({
    key: `dm-unread:${state.user.id}`,
    every: CLOSED_MS,
    load: askChats,
    // A failed ask keeps the last count.
    apply: ({ ok, value }) => { if (ok) takeChats(value); },
    first,
    paused: () => panel !== null || liveConnected(),
  });
  listen();
}

export const ACTIONS = {
  async "message-member"(button) {
    const id = await startChat({ userId: Number(button.dataset.userId) }, t("profile.chatFailed"));
    starting ??= start().catch(() => { starting = null; });
    await starting;
    if (!launcher) return;
    await (panel ?? openPanel()).openId("dm", id);
  },
};
