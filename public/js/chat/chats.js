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

// The member's chats: which there are, what's unread, and which are pinned or
// muted. A chat is a row from the server; one between two members ("dm") and a
// group can have the same number, so they're told apart by "dm:5" and "group:5".
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";
import { MUTES, PINS } from "./index.js";

const TITLE_NAMES = 3;
const KEY = /^(dm|group):[0-9]{1,15}$/;

export const isGroup = (chat) => chat.kind === "group";
export const keyOf = (chat) => `${isGroup(chat) ? "group" : "dm"}:${chat.id}`;
export const pathOf = (chat) => `/api/dm/${isGroup(chat) ? "groups" : "threads"}/${encodeURIComponent(chat.id)}`;

/** A group without a name goes by its members, without you. */
export function titleOf(chat, viewerId = state.user?.id) {
  if (!isGroup(chat)) return chat.other?.username || "unknown";
  if (chat.name?.trim()) return chat.name.trim();
  const names = (chat.members ?? []).filter(({ id }) => Number(id) !== Number(viewerId)).map(({ username }) => username);
  const more = names.length - TITLE_NAMES;
  return names.slice(0, TITLE_NAMES).join(", ") + (more > 0 ? `, +${more}` : "");
}

/** A short list of chats this browser remembers for the member. */
function keptList(prefix, max) {
  const read = () => {
    if (!state.user) return [];
    try {
      const kept = JSON.parse(device.get(`${prefix}:u${state.user.id}`) ?? "[]");
      return Array.isArray(kept) ? kept.filter((key) => typeof key === "string" && KEY.test(key)).slice(0, max) : [];
    } catch {
      return [];
    }
  };
  return Object.freeze({
    max,
    read,
    /** On or off. A full list stays as it is. */
    toggle(key) {
      const kept = read();
      const next = kept.includes(key) ? kept.filter((one) => one !== key) : [...kept, key].slice(0, max);
      if (state.user) device.set(`${prefix}:u${state.user.id}`, JSON.stringify(next));
    },
  });
}
export const pins = keptList(PINS, 5);
/** A muted chat still arrives, it just doesn't count on the chat button. */
export const mutes = keptList(MUTES, 50);

// The first page comes back with every refresh; groups further down stay loaded.
let first = { threads: [], groups: [], cursor: null, unread: null };
let older = { groups: [], cursor: null };

const asGroups = (groups) => (groups ?? []).map((group) => ({ ...group, kind: "group" }));

export const askChats = () => api("/api/dm/threads");
export function useChats({ threads, groups, groupsCursor, dmUnread }) {
  first = { threads: threads ?? [], groups: asGroups(groups), cursor: groupsCursor ?? null, unread: dmUnread ?? null };
}

export const allChats = () => [...first.threads, ...first.groups, ...older.groups.filter(({ id }) => !first.groups.some((group) => group.id === id))];
export const findChat = (key) => allChats().find((chat) => keyOf(chat) === key);

const olderCursor = () => (older.groups.length ? older.cursor : first.cursor);
export const hasOlderGroups = () => Boolean(olderCursor());
export async function loadOlderGroups() {
  const { groups, groupsCursor } = await api(`/api/dm/threads?before=${encodeURIComponent(olderCursor())}`);
  const fresh = asGroups(groups).filter(({ id }) => !older.groups.some((group) => group.id === id));
  older = { groups: [...older.groups, ...fresh], cursor: groupsCursor ?? null };
}

const changeRows = (change) => {
  first = { ...first, threads: change(first.threads), groups: change(first.groups) };
  older = { ...older, groups: change(older.groups) };
};
export const forgetChat = (key) => changeRows((rows) => rows.filter((chat) => keyOf(chat) !== key));
export function markRead(key) {
  if (first.unread !== null) first = { ...first, unread: Math.max(0, first.unread - (findChat(key)?.unread ?? 0)) };
  changeRows((rows) => rows.map((chat) => (keyOf(chat) === key ? { ...chat, unread: 0 } : chat)));
}

const sum = (chats) => chats.reduce((total, chat) => total + (Number(chat.unread) || 0), 0);
/** The server's count covers every page; what's muted comes off. */
export function unreadCount(chats = allChats(), total = first.unread, muted = mutes.read()) {
  return Math.max(0, (total ?? sum(chats)) - sum(chats.filter((chat) => muted.includes(keyOf(chat)))));
}
/** The tab's icon and the other tabs want to know too. */
export const tellUnread = () => {
  const count = unreadCount();
  emit("unread", "dms", count);
  return count;
};

/** What the list shows: pinned first, then the latest. */
export function sortedChats(chats, { find = "", unreadOnly = false, pinned = [] } = {}) {
  const wanted = find.trim().toLocaleLowerCase();
  const matching = chats
    .filter((chat) => (!unreadOnly || chat.unread > 0) && titleOf(chat).toLocaleLowerCase().includes(wanted))
    .sort((one, two) => (two.lastMessageAt ?? "").localeCompare(one.lastMessageAt ?? ""));
  const isPinned = (chat) => pinned.includes(keyOf(chat));
  return [...matching.filter(isPinned), ...matching.filter((chat) => !isPinned(chat))];
}

/** Starts a chat with a member ({ userId } or { username }); answers its number. */
export async function startChat(who, failed = t("chat.chatFailed")) {
  const chat = await api("/api/dm/threads", { method: "POST", body: who });
  if (chat?.id === undefined || chat.id === null) throw new Error(failed);
  return chat.id;
}
