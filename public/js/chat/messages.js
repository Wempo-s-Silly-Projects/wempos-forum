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

// The messages of one conversation on screen. The panel asks again every few
// seconds; a message that's already there keeps its element, so a GIF goes on
// playing and nobody loses their place.
import { el } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { icon } from "../core/icons.js";
import { shortTimeAgo } from "../core/time.js";
import { messageBody } from "./bodies.js";

const NEAR_BOTTOM_PX = 60;
const HIT = "chat-widget-message-hit";
const REACTIONS = Object.freeze([["like", "thumbUp", "render.like"], ["dislike", "thumbDown", "render.dislike"]]);

const newest = (messages) => Math.max(0, ...messages.map(({ id }) => Number(id)));
export const oldest = (messages) => Math.min(...messages.map(({ id }) => Number(id)));

/** The newest page again, plus the older ones the reader already loaded. */
export const withOlder = (fresh, before) => (fresh.length ? [...fresh, ...before.filter(({ id }) => Number(id) < oldest(fresh))] : []);

/** The first of the unread ones; messages come newest first. */
export function firstUnread(messages, unread) {
  const theirs = messages.filter(({ mine }) => !mine);
  return unread > 0 && theirs.length ? theirs[Math.min(unread, theirs.length) - 1].id : null;
}

/** A round first letter. role gives it a colour. */
export function letterAvatar(name, role = null) {
  const special = role === "owner" || role === "admin" ? ` role-badge-${role}` : "";
  return el("span", { class: `chat-widget-avatar${special}`, "aria-hidden": "true", text: (name || "?").charAt(0).toUpperCase() });
}

// Puts the wanted elements in order, and leaves the ones alone that are right already.
function arrange(parent, wanted) {
  const keep = new Set(wanted);
  for (const node of [...parent.childNodes]) if (!keep.has(node)) node.remove();
  wanted.forEach((node, index) => {
    if (parent.childNodes[index] !== node) parent.insertBefore(node, parent.childNodes[index] ?? null);
  });
}

function reactionRow({ id, reactions }, react) {
  return el("div", { class: "dm-reactions", role: "group", "aria-label": t("dm.reactionsLabel") }, REACTIONS.map(([value, picture, label]) => {
    const mine = reactions?.mine === value;
    const count = Number(reactions?.[value]) || 0;
    return el("button", {
      type: "button", class: mine ? "dm-reaction dm-reaction-active" : "dm-reaction", "aria-pressed": String(mine), "aria-label": t(label),
      data: { reaction: value }, on: { click: () => react(id, mine ? null : value) },
    }, icon(picture), count > 0 && el("span", { class: "dm-reaction-count", text: count }));
  }));
}

/** react(id, "like" | "dislike" | null), or null where there are no reactions. loadOlder(): answers whether there was more. */
export function messageLog({ react, loadOlder }) {
  const more = el("button", { type: "button", class: "chat-widget-older", text: t("chat.loadOlder"), on: { click: () => loadOlder().catch(() => {}) } });
  const box = el("div", { class: "chat-widget-messages" });
  let rows = new Map();
  let divider = null;
  let seen = null;

  function draw(message) {
    const { id, body, mine, authorUsername: author = "", createdAt, role } = message;
    const content = messageBody("chat-widget-message-body", body, { author });
    // Only one that just came in bounces.
    if (seen !== null && Number(id) > seen && content.classList.contains("chat-emoji-jumbo")) content.classList.add("chat-emoji-pop");
    const time = el("span", { class: "chat-widget-message-time", title: createdAt });
    const node = el("div", { class: mine ? "chat-widget-message mine" : "chat-widget-message", data: { messageId: id } },
      !mine && el("span", { class: "chat-widget-message-who" }, letterAvatar(author, role), el("span", { class: "chat-widget-message-who-name", text: author })),
      content, time);
    return { node, time, body, createdAt, reactions: null, reactionsText: "" };
  }

  function drawReactions(row, message) {
    const text = JSON.stringify(message.reactions ?? null);
    if (row.reactions && row.reactionsText === text) return;
    const focused = row.reactions?.contains(document.activeElement) ? document.activeElement.dataset.reaction : null;
    const next = reactionRow(message, react);
    if (row.reactions) row.reactions.replaceWith(next);
    else row.node.append(next);
    row.reactions = next;
    row.reactionsText = text;
    if (focused) next.querySelector(`[data-reaction="${focused}"]`).focus();
  }

  function paint(messages) {
    const before = rows;
    rows = new Map([...messages].reverse().map((message) => {
      const known = before.get(message.id);
      return [message.id, known?.body === message.body ? known : draw(message)];
    }));
    for (const message of messages) {
      const row = rows.get(message.id);
      row.time.textContent = shortTimeAgo(row.createdAt);
      if (react) drawReactions(row, message);
    }
    seen = Math.max(seen ?? 0, newest(messages));
    more.hidden = messages.length === 0;
    const wanted = [...rows].flatMap(([id, { node }]) => (divider?.before === id ? [divider.node, node] : [node]));
    arrange(box, [more, ...wanted]);
  }

  return {
    box,
    /** Stays at the end when the reader was there; otherwise what they're reading stays put. */
    show(messages) {
      const fromBottom = box.scrollHeight - box.scrollTop;
      const atEnd = !rows.size || fromBottom - box.clientHeight < NEAR_BOTTOM_PX;
      const [top, first] = [box.scrollTop, [...rows.keys()][0]];
      paint(messages);
      if (atEnd) box.scrollTop = box.scrollHeight;
      else box.scrollTop = first === [...rows.keys()][0] ? top : box.scrollHeight - fromBottom;
    },
    /** The line above the first unread message. It stays there while the chat is open. */
    markNew(id, count) {
      divider = { before: id, node: el("div", { class: "chat-widget-new-divider", role: "separator", text: tn("dm.newMessages", count) }) };
    },
    /** Answers whether that message is on screen now. */
    highlight(id) {
      const row = rows.get(id);
      if (!row) return false;
      box.querySelector(`.${HIT}`)?.classList.remove(HIT);
      row.node.classList.add(HIT);
      row.node.scrollIntoView({ block: "center" });
      return true;
    },
  };
}
