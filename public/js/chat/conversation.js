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

// One open conversation: who with, its buttons, the messages and the box to
// write in. It's built once when it opens; asking again only changes what's new.
import { api } from "../core/api.js";
import { el, isPickingWord } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { IMAGE_TYPES, prepareImageUpload } from "../core/upload-prep.js";
import { gifPicker } from "./bodies.js";
import { isGroup, keyOf, mutes, pathOf, pins, titleOf } from "./chats.js";
import { groupStrip } from "./groups.js";
import { firstUnread, messageLog, oldest, withOlder } from "./messages.js";
import { searchBox } from "./search.js";

const JUMP_PAGES_MAX = 20;
const GROW_MAX_PX = 480;

export const askConversation = (chat) => api(pathOf(chat));

/** Pin or mute: a button, and why it's off when the list is full. */
function keepToggle(kept, key, { name, label, full }, changed) {
  const noteId = `chat-widget-${name}-note`;
  const button = el("button", { type: "button", class: `chat-widget-${name}`, text: t(label) });
  const note = el("span", { id: noteId, class: "chat-widget-pin-note", text: t(full, { count: kept.max }) });
  const paint = () => {
    const now = kept.read();
    const on = now.includes(key);
    button.setAttribute("aria-pressed", String(on));
    button.disabled = note.hidden = false;
    if (on || now.length < kept.max) {
      note.hidden = true;
      button.removeAttribute("aria-describedby");
      return;
    }
    button.disabled = true;
    button.setAttribute("aria-describedby", noteId);
  };
  button.addEventListener("click", () => {
    kept.toggle(key);
    paint();
    changed();
  });
  paint();
  return [button, note];
}

const PIN = Object.freeze({ name: "pin", label: "dm.pinChat", full: "dm.pinFull" });
const MUTE = Object.freeze({ name: "mute", label: "dm.muteChat", full: "dm.muteFull" });

function reportButton(path, failed) {
  const button = el("button", { type: "button", class: "button chat-widget-report", text: t("dm.reportConversation") });
  button.addEventListener("click", async () => {
    const reason = prompt(t("dm.reportPrompt"))?.trim();
    if (!reason) return;
    button.disabled = true;
    try {
      await api(`${path}/reports`, { method: "POST", body: { reason } });
      button.textContent = t("dm.reportSent");
    } catch (error) {
      button.disabled = false;
      failed(error.message || t("dm.manageFailed"));
    }
  });
  return button;
}

function pictureButton(send) {
  const input = el("input", { type: "file", class: "chat-widget-image-input", accept: IMAGE_TYPES.join(","), hidden: true });
  input.addEventListener("change", () => {
    const [file] = input.files;
    // So the same picture can be picked again.
    input.value = "";
    if (file) send(file);
  });
  const label = t("dm.sendImage");
  return el("span", { class: "chat-widget-image-wrap" }, input, el("button", {
    type: "button", class: "chat-widget-image-button", "aria-label": label, title: label, on: { click: () => input.click() },
  }, el("span", { "aria-hidden": "true", text: "🖼" })));
}

/** The box grows with its text; browsers without field-sizing need help. */
function growing(area) {
  if (CSS.supports("field-sizing", "content")) return () => {};
  const grow = () => {
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, GROW_MAX_PX)}px`;
  };
  area.addEventListener("input", grow);
  return grow;
}

/** send(text) and sendPicture(file) answer whether it went. */
function writingBox(key, name, { send, sendPicture }) {
  const area = el("textarea", { class: "chat-widget-input", rows: 1, placeholder: t("chat.writeMessage"), "aria-label": t("chat.messageUser", { name }), data: { threadId: key } });
  const grow = growing(area);
  const sendTyped = async () => {
    const typed = area.value;
    if (!typed.trim() || !(await send(typed.trim()))) return;
    // Whatever was typed while it was on its way stays.
    area.value = area.value.startsWith(typed) ? area.value.slice(typed.length) : area.value;
    grow();
  };
  area.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || isPickingWord(event)) return;
    event.preventDefault();
    sendTyped();
  });
  const button = el("button", { type: "button", class: "button button-primary chat-widget-send", text: t("common.send"), on: { click: sendTyped } });
  const gifs = gifPicker(send);
  return { box: el("div", { class: "chat-widget-composer" }, gifs.grid, area, pictureButton(sendPicture), gifs.toggle, button), button };
}

/**
 * back(): to the list. changed(): something counts differently now (a pin, a
 * mute, a sent message). refresh(): asks for this conversation again.
 */
export function conversation(chat, answer, { back, changed, refresh, left }) {
  const [key, path] = [keyOf(chat), pathOf(chat)];
  let messages = [];

  const error = el("p", { class: "chat-widget-send-error", hidden: true });
  const failed = (message) => {
    error.textContent = message;
    error.hidden = false;
  };

  // Asks for older ones until the message is there.
  async function jump(id) {
    for (let page = 0; page <= JUMP_PAGES_MAX; page += 1) {
      if (log.highlight(id) || !(await loadOlder().catch(() => false))) return;
    }
  }
  async function loadOlder() {
    if (!messages.length) return false;
    const from = oldest(messages);
    const { messages: found = [] } = await api(`${path}?after=${from}`);
    const fresh = found.filter((message) => Number(message.id) < oldest(messages));
    messages = [...messages, ...fresh];
    log.show(messages);
    return fresh.length > 0;
  }
  async function react(id, value) {
    try {
      await api(`/api/dm/messages/${encodeURIComponent(id)}/reaction`, value ? { method: "PUT", body: { value } } : { method: "DELETE" });
      await refresh();
    } catch (problem) {
      failed(problem.message || t("chat.sendFailed"));
    }
  }
  const log = messageLog({ react: isGroup(chat) ? null : react, loadOlder });

  // One at a time, so Enter and a double click never send twice.
  async function post(ask) {
    if (writing.button.disabled) return false;
    writing.button.disabled = true;
    try {
      const { message } = await ask();
      if (message && !messages.some(({ id }) => id === message.id)) messages = [message, ...messages];
      error.hidden = true;
      log.show(messages);
      changed();
      return true;
    } catch (problem) {
      failed(problem.message || t("chat.sendFailed"));
      return false;
    } finally {
      writing.button.disabled = false;
    }
  }
  const send = (body) => post(() => api(path, { method: "POST", body: { body } }));
  const sendPicture = (file) => post(async () => {
    const form = new FormData();
    form.append("image", await prepareImageUpload(file));
    return api(`${path}/images`, { method: "POST", body: form });
  });

  const nameOf = (found) => titleOf({ ...chat, ...found, kind: chat.kind });
  const title = el("span", { class: "chat-widget-peer", text: nameOf(answer) });
  const writing = writingBox(key, title.textContent, { send, sendPicture });
  const strip = isGroup(chat) ? groupStrip(path, { changed: refresh, left, failed }) : null;

  /** What the server says now. */
  function update(found) {
    title.textContent = nameOf(found);
    strip?.update(found);
    messages = withOlder(found.messages ?? [], messages);
    log.show(messages);
  }

  const unreadFrom = firstUnread(answer.messages ?? [], answer.unread);
  if (unreadFrom !== null) log.markNew(unreadFrom, answer.unread);

  return {
    chat,
    key,
    parts: [
      el("button", { type: "button", class: "chat-widget-back", text: t("chat.allChats"), on: { click: back } }), title,
      ...keepToggle(pins, key, PIN, changed), ...keepToggle(mutes, key, MUTE, changed),
      searchBox(path, jump), strip?.box ?? reportButton(path, failed), log.box, error, writing.box,
    ],
    update,
  };
}
