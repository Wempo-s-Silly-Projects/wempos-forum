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

// Community emoji (owner ask, 2026-12-18; api/community-emoji.ts). Members
// upload a small picture under a :name:, an admin approves it, then anyone
// can use it. This module keeps the approved name -> picture map (cached in
// this browser for a few minutes so a page view rarely costs a request),
// answers markdown's lookup, feeds the picker's "community" group, and builds
// the Settings panel where members upload and track their own. All text goes
// in with textContent / .value.
import { api, fieldOf, type ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { communityEmojiSrc, setCommunityEmoji, type CommunityEmoji } from "./community-emoji-map.ts";

export { communityEmojiList, communityEmojiSrc, onCommunityEmojiChange, type CommunityEmoji } from "./community-emoji-map.ts";

export const COMMUNITY_EMOJI_PATH = "/api/emoji";
export const COMMUNITY_EMOJI_CACHE_KEY = "community-emoji.v1";
const CACHE_MS = 5 * 60 * 1000;
export const EMOJI_NAME_PATTERN = "[a-z0-9_]{2,32}";
const EMOJI_NAME = new RegExp("^" + EMOJI_NAME_PATTERN + "$");
const SAFE_URL = /^\/api\/emoji\/i\/\d+\?v=[\w%-]+$/;

type EmojiRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;
type EmojiStorage = Pick<Storage, "getItem" | "setItem">;

/** Sign-out wipe: the cached list is public, but the wipe clears every key this module writes. */
export function clearAllCommunityEmoji(): void {
  try { globalThis.localStorage?.removeItem(COMMUNITY_EMOJI_CACHE_KEY); } catch { /* storage blocked */ }
}

export interface MyEmoji extends CommunityEmoji { id: number; status: "pending" | "approved" }

/** Only well-formed names pointing at our own emoji route get through. */
export function readEmojiList(data: unknown): CommunityEmoji[] {
  const list = fieldOf(data, "emoji");
  return (Array.isArray(list) ? list : []).flatMap((row: unknown): CommunityEmoji[] => {
    const name = fieldOf(row, "name");
    const url = fieldOf(row, "url");
    return typeof name === "string" && EMOJI_NAME.test(name) && typeof url === "string" && SAFE_URL.test(url)
      ? [{ name, url }] : [];
  });
}

function readCache(storage: EmojiStorage | null): { at: number; list: CommunityEmoji[] } | null {
  try {
    const raw = storage?.getItem(COMMUNITY_EMOJI_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return { at: Number(fieldOf(parsed, "at")) || 0, list: readEmojiList(parsed) };
  } catch {
    return null;
  }
}

let refreshing: Promise<void> | null = null;

// Paints from this browser's copy at once, then asks the server only when the
// copy is older than five minutes (or there is none).
export function loadCommunityEmoji(
  { storage = defaultStorage(), request = api, now = Date.now(), force = false }:
  { storage?: EmojiStorage | null; request?: EmojiRequest; now?: number; force?: boolean } = {},
): Promise<void> {
  const cached = readCache(storage);
  if (cached) setCommunityEmoji(cached.list);
  if (!force && cached && now - cached.at < CACHE_MS) return Promise.resolve();
  refreshing ??= request<unknown>(COMMUNITY_EMOJI_PATH).then((data) => {
    const list = readEmojiList(data);
    try { storage?.setItem(COMMUNITY_EMOJI_CACHE_KEY, JSON.stringify({ at: now, emoji: list })); } catch { /* storage full or blocked */ }
    setCommunityEmoji(list);
  }).catch(() => { /* offline: keep what we have */ }).finally(() => { refreshing = null; });
  return refreshing;
}

function defaultStorage(): EmojiStorage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** The GET /api/emoji/mine answer, checked field by field. */
export function readMyEmoji(data: unknown): MyEmoji[] {
  const list = fieldOf(data, "emoji");
  return (Array.isArray(list) ? list : []).flatMap((row: unknown): MyEmoji[] => {
    const [entry] = readEmojiList({ emoji: [row] });
    const id = Number(fieldOf(row, "id"));
    const status = fieldOf(row, "status");
    if (!entry || !Number.isInteger(id) || id <= 0 || (status !== "pending" && status !== "approved")) return [];
    return [{ ...entry, id, status }];
  });
}

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

const messageOf = (error: unknown): string => {
  const message = fieldOf(error, "message");
  return typeof message === "string" && message ? message : t("sidebarLinks.failed");
};

function emojiImage(doc: Document, entry: CommunityEmoji): HTMLImageElement {
  const img = node(doc, "img", "community-emoji-preview");
  img.src = entry.url;
  img.alt = ":" + entry.name + ":";
  img.width = 32;
  img.height = 32;
  return img;
}

// Settings panel: a name + picture form, then your own uploads with their
// status; a pending one can be withdrawn.
export function createCommunityEmojiPanel(doc: Document = globalThis.document, request: EmojiRequest = api): HTMLElement {
  const panel = node(doc, "section", "panel community-emoji-panel");
  panel.append(node(doc, "h2", "", t("communityEmoji.title")), node(doc, "p", "muted", t("communityEmoji.intro")));
  const status = node(doc, "p", "muted community-emoji-status");
  status.setAttribute("role", "status");
  const list = node(doc, "ul", "community-emoji-mine");

  const paint = (mine: readonly MyEmoji[]): void => {
    list.replaceChildren();
    for (const entry of mine) {
      const item = node(doc, "li", "community-emoji-item");
      item.append(emojiImage(doc, entry), " ", node(doc, "code", "", ":" + entry.name + ":"), " ",
        node(doc, "span", "muted", t(entry.status === "approved" ? "communityEmoji.approved" : "communityEmoji.pending")));
      if (entry.status === "pending") {
        const withdraw = node(doc, "button", "button button-quiet", t("communityEmoji.withdraw"));
        withdraw.type = "button";
        withdraw.addEventListener("click", () => {
          withdraw.disabled = true;
          request(`${COMMUNITY_EMOJI_PATH}/${entry.id}`, { method: "DELETE" }).then(refresh).catch((error: unknown) => {
            status.textContent = messageOf(error);
            withdraw.disabled = false;
          });
        });
        item.append(" ", withdraw);
      }
      list.append(item);
    }
  };
  const refresh = (): Promise<void> =>
    request<unknown>(COMMUNITY_EMOJI_PATH + "/mine").then((data) => paint(readMyEmoji(data))).catch((error: unknown) => {
      status.textContent = messageOf(error);
    });

  const form = node(doc, "form", "community-emoji-form");
  const nameLabel = node(doc, "label", "form-field");
  const name = node(doc, "input", "community-emoji-name");
  name.type = "text";
  name.name = "name";
  name.required = true;
  name.maxLength = 32;
  name.pattern = EMOJI_NAME_PATTERN;
  name.autocomplete = "off";
  name.spellcheck = false;
  nameLabel.append(t("communityEmoji.name"), " ", name);
  const fileLabel = node(doc, "label", "form-field");
  const file = node(doc, "input", "community-emoji-file");
  file.type = "file";
  file.name = "image";
  file.required = true;
  file.accept = "image/png,image/webp,image/gif";
  fileLabel.append(t("communityEmoji.picture"), " ", file);
  const send = node(doc, "button", "button button-primary", t("communityEmoji.upload"));
  send.type = "submit";
  form.append(nameLabel, node(doc, "p", "muted", t("communityEmoji.rules")), fileLabel, send);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const picked = file.files?.[0];
    if (!picked) return;
    const body = new FormData();
    body.append("name", name.value.trim().toLowerCase().replace(/^:|:$/g, ""));
    body.append("image", picked);
    send.disabled = true;
    request<unknown>(COMMUNITY_EMOJI_PATH, { method: "POST", body }).then((made) => {
      const approved = fieldOf(made, "status") === "approved";
      status.textContent = t(approved ? "communityEmoji.addedNow" : "communityEmoji.sentForReview");
      form.reset();
      if (approved) void loadCommunityEmoji({ force: true });
      return refresh();
    }).catch((error: unknown) => {
      status.textContent = messageOf(error);
    }).finally(() => {
      send.disabled = false;
    });
  });

  panel.append(form, status, node(doc, "h3", "", t("communityEmoji.mine")), list);
  void refresh();
  return panel;
}

// When the approved set arrives after posts were painted (first visit, or a
// fresh approval), swap ":name:" text in post bodies for the picture in
// place, so nothing re-renders and no half-typed reply is lost. Same rule as
// markdown: plain text only, never inside code, links, buttons or spoilers.
const BODY_BLOCKS = ".post-body, .post-heading, .md-list, .post-quote";
const SKIP = ["code", "pre", "a", "button", "textarea", "[class*='spoiler']"].join(",");
const SHORTCODE = /:([a-z0-9_]{2,32}):/g;

export function upgradeCommunityShortcodes(root: ParentNode, doc: Document = globalThis.document): number {
  let swapped = 0;
  for (const block of Array.from(root.querySelectorAll(BODY_BLOCKS))) {
    const walker = doc.createTreeWalker(block, 4 /* NodeFilter.SHOW_TEXT */);
    const texts: Text[] = [];
    for (let current = walker.nextNode(); current; current = walker.nextNode()) {
      if (current instanceof Text && current.data.includes(":") && !current.parentElement?.closest(SKIP)) texts.push(current);
    }
    for (const text of texts) swapped += upgradeText(text, doc);
  }
  return swapped;
}

function upgradeText(text: Text, doc: Document): number {
  const parts: Node[] = [];
  let last = 0;
  let count = 0;
  for (const match of text.data.matchAll(SHORTCODE)) {
    const name = match[1] ?? "";
    const src = communityEmojiSrc(name);
    if (!src) continue;
    if (match.index > last) parts.push(doc.createTextNode(text.data.slice(last, match.index)));
    const img = doc.createElement("img");
    img.setAttribute("src", src);
    img.setAttribute("alt", `:${name}:`);
    img.setAttribute("class", "emoji-custom");
    parts.push(img);
    last = match.index + match[0].length;
    count += 1;
  }
  if (!count) return 0;
  if (last < text.data.length) parts.push(doc.createTextNode(text.data.slice(last)));
  text.replaceWith(...parts);
  return count;
}
