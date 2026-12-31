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

// Community emoji: the approved :name: pictures. This browser keeps the list
// for five minutes, so opening a page rarely costs a request.
import { api } from "./api.js";
import { el } from "./dom.js";
import { t } from "./i18n.js";
import { device } from "./storage.js";

const KEY = "community-emoji.v1";
const FRESH_MS = 5 * 60_000;
const NAME = /^[a-z0-9_]{2,32}$/;
const PICTURE = /^\/api\/emoji\/i\/\d+\?v=[\w%-]+$/;

let known = new Map();
let asking = null;
const listeners = new Set();

/** The picture's address, or null. */
export const customEmoji = (name) => known.get(name) ?? null;
/** [{ name, url }] for a picker. */
export const customEmojiList = () => [...known].map(([name, url]) => ({ name, url }));
export const onCustomEmoji = (listener) => listeners.add(listener);
export const forgetCustomEmoji = () => device.remove(KEY);

/** Only pictures from our own address get through. */
export const readEmoji = (rows) => (Array.isArray(rows) ? rows : [])
  .filter((row) => NAME.test(row?.name ?? "") && PICTURE.test(row?.url ?? "")).map(({ name, url }) => ({ name, url }));

function keep(list) {
  const same = list.length === known.size && list.every(({ name, url }) => known.get(name) === url);
  if (same) return;
  known = new Map(list.map(({ name, url }) => [name, url]));
  for (const listener of listeners) listener();
}

function stored() {
  try {
    const { at, emoji } = JSON.parse(device.get(KEY)) ?? {};
    return { at: Number(at) || 0, emoji: readEmoji(emoji) };
  } catch {
    return { at: 0, emoji: [] };
  }
}

/** force: ask now, a new one was just approved. */
export async function loadCustomEmoji({ force = false } = {}) {
  const { at, emoji } = stored();
  keep(emoji);
  if (!force && Date.now() - at < FRESH_MS) return;
  asking ??= api("/api/emoji").then((answer) => {
    const list = readEmoji(answer?.emoji);
    device.set(KEY, JSON.stringify({ at: Date.now(), emoji: list }));
    keep(list);
  // Offline: what we have still works.
  }).catch(() => {}).finally(() => { asking = null; });
  await asking;
}

const TEXTS = ".post-body, .post-heading, .md-list, .post-quote";
const NOT_IN = "code, pre, a, button, textarea, [class*='spoiler']";
const SHORTCODE = /:([a-z0-9_]{2,32}):/;

/** "hi :blob: you" -> ["hi ", ["blob", url], " you"], or null when there's none in it. */
export function splitEmoji(text) {
  // Every second piece is a name.
  const pieces = text.split(SHORTCODE).map((piece, index) => {
    if (index % 2 === 0) return piece;
    const url = customEmoji(piece);
    return url ? [piece, url] : `:${piece}:`;
  });
  return pieces.some(Array.isArray) ? pieces.filter((piece) => piece !== "") : null;
}

// The server puts "-held" in the address of one that flashes too much, and sends a still.
export const emojiPicture = (name, url) =>
  el("img", { src: url, alt: `:${name}:`, class: "emoji-custom", title: url.endsWith("-held") ? t("flash.held") : null });

/** Swaps :name: for its picture in posts that are already on the page, so a half-written reply stays. */
export function upgradeEmoji(root) {
  for (const block of root.querySelectorAll(TEXTS)) {
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const pieces = node.parentElement?.closest(NOT_IN) ? null : splitEmoji(node.data);
      if (pieces) node.replaceWith(...pieces.map((piece) => (Array.isArray(piece) ? emojiPicture(...piece) : piece)));
    }
  }
}
