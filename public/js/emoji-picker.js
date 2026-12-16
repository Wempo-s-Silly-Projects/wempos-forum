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

// Emoji picker (Discourse-parity, on by default; module "emoji-picker"): a
// 🙂 button in the composer toolbar opens a searchable grid. It inserts plain
// Unicode emoji, so whatever EMOJI_SET is active draws them, plus the
// self-hosted pride flags as ":name_flag:" shortcodes (FLAG_NAMES, so new
// flags show up here on their own). The list (emoji-data.js, ~40 KB) loads
// the first time the picker opens. Built for the forum; no Discourse code.
import { t } from "./i18n.js";
import { replaceFieldRange } from "./field-edit.js";
import { FLAG_NAMES, flagSrc } from "./twemoji-flags.js";
import { siteModuleOn } from "./site-modules.js";

export const EMOJI_PICKER_MODULE = "emoji-picker";
export const emojiPickerOn = (doc = globalThis.document) => siteModuleOn(EMOJI_PICKER_MODULE, doc);

export const GROUP_ORDER = Object.freeze(["recent", "smileys", "people", "animals", "food", "travel",
  "activities", "objects", "symbols", "flags", "pride"]);
const GROUP_ICONS = Object.freeze({ recent: "🕘", smileys: "😀", people: "👋", animals: "🐻", food: "🍔",
  travel: "🚗", activities: "⚽", objects: "💡", symbols: "💜", flags: "🏁", pride: "🏳️‍🌈" });
// "" is no tone; then light to dark (U+1F3FB..U+1F3FF).
export const TONES = Object.freeze(["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"]);
const RECENT_KEY = "emoji-picker.recent";
const TONE_KEY = "emoji-picker.tone";
const RECENT_MAX = 24;
const SEARCH_MAX = 120;

// "😀~grinning_face~t|..." -> [{ char, slug, tones }]
export function parseGroup(packed) {
  return String(packed || "").split("|").filter(Boolean).map((entry) => {
    const [char, slug, flag] = entry.split("~");
    return { char, slug, tones: flag === "t" };
  });
}

// The tone goes right after the first code point (a VS16 there is dropped),
// the same rule scripts/emoji-data.mjs checked against Unicode's list.
export function applyTone(char, tone) {
  if (!tone) return char;
  const points = Array.from(char);
  const rest = points[1] === "\uFE0F" ? points.slice(2) : points.slice(1);
  return [points[0], tone, ...rest].join("");
}

export const prideEntries = () => [...FLAG_NAMES].sort().map((name) => ({ char: ":" + name + ":", slug: name, flag: true }));

// Every word of the query must be in the slug ("red heart" finds red_heart).
export function searchEmoji(groups, query, limit = SEARCH_MAX) {
  const words = String(query || "").toLowerCase().split(/[\s_:]+/).filter(Boolean);
  if (!words.length) return [];
  const hits = [];
  for (const list of groups.values()) {
    for (const entry of list) {
      if (words.every((word) => entry.slug.includes(word))) hits.push(entry);
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const readStored = (key, fallback) => {
  try { return JSON.parse(storage()?.getItem(key) ?? "null") ?? fallback; } catch { return fallback; }
};
const writeStored = (key, value) => { try { storage()?.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

// Sign-out wipe (routes/account-nav.js): recent picks and the tone choice
// are this member's, so a shared browser forgets them.
export function clearAllEmojiPicker() {
  try { storage()?.removeItem(RECENT_KEY); storage()?.removeItem(TONE_KEY); } catch { /* private mode */ }
}

export function rememberRecent(slug, recent = readStored(RECENT_KEY, [])) {
  const next = [slug, ...recent.filter((item) => item !== slug)].slice(0, RECENT_MAX);
  writeStored(RECENT_KEY, next);
  return next;
}

export const loadEmojiData = () => import("./emoji-data.js");

async function buildGroups(load) {
  const { EMOJI_GROUPS } = await load();
  const groups = new Map();
  for (const key of GROUP_ORDER) {
    if (key === "recent") continue;
    groups.set(key, key === "pride" ? prideEntries() : parseGroup(EMOJI_GROUPS[key]));
  }
  return groups;
}

function emojiButton(document, entry, tone) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "emoji-picker-item";
  button.setAttribute("data-slug", entry.slug);
  button.title = ":" + entry.slug + ":";
  if (entry.flag) {
    const img = document.createElement("img");
    img.src = flagSrc(entry.slug);
    img.alt = ":" + entry.slug + ":";
    img.width = 24;
    img.height = 24;
    button.append(img);
  } else {
    button.textContent = entry.tones ? applyTone(entry.char, tone) : entry.char;
  }
  return button;
}

function section(document, key, entries, tone) {
  const wrap = document.createElement("section");
  wrap.className = "emoji-picker-section";
  wrap.dataset.group = key;
  const heading = document.createElement("h3");
  heading.className = "emoji-picker-heading";
  heading.textContent = t("emojiPicker.group." + key);
  const grid = document.createElement("div");
  grid.className = "emoji-picker-grid";
  grid.append(...entries.map((entry) => emojiButton(document, entry, tone)));
  wrap.append(heading, grid);
  return wrap;
}

function toneRow(document, current, onPick) {
  const row = document.createElement("div");
  row.className = "emoji-picker-tones";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", t("emojiPicker.tone"));
  TONES.forEach((tone, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "emoji-picker-tone";
    button.textContent = applyTone("✋", tone);
    button.setAttribute("aria-label", index === 0 ? t("emojiPicker.toneDefault") : t("emojiPicker.toneOption", { number: index }));
    button.setAttribute("aria-pressed", String(index === current));
    button.addEventListener("click", () => onPick(index));
    row.append(button);
  });
  return row;
}

// The panel: search, tones, group jumps, then every group. `groups` comes
// from buildGroups; `onPick(entry)` inserts and closes.
export function createEmojiPanel(document, groups, onPick) {
  let tone = Number(readStored(TONE_KEY, 0)) || 0;
  let recent = readStored(RECENT_KEY, []);
  const panel = document.createElement("div");
  panel.className = "emoji-picker";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("emojiPicker.title"));
  const search = document.createElement("input");
  search.type = "search";
  search.className = "emoji-picker-search";
  search.placeholder = t("emojiPicker.search");
  search.setAttribute("aria-label", t("emojiPicker.search"));
  const nav = document.createElement("div");
  nav.className = "emoji-picker-nav";
  const body = document.createElement("div");
  body.className = "emoji-picker-body";
  const bySlug = new Map([...groups.values()].flat().map((entry) => [entry.slug, entry]));

  const paint = () => {
    const query = search.value.trim();
    body.replaceChildren();
    if (query) {
      const hits = searchEmoji(groups, query);
      if (hits.length) body.append(section(document, "results", hits, TONES[tone]));
      else {
        const empty = document.createElement("p");
        empty.className = "emoji-picker-empty";
        empty.textContent = t("emojiPicker.noResults");
        body.append(empty);
      }
      return;
    }
    const recentEntries = recent.map((slug) => bySlug.get(slug)).filter(Boolean);
    if (recentEntries.length) body.append(section(document, "recent", recentEntries, TONES[tone]));
    for (const [key, list] of groups) body.append(section(document, key, list, TONES[tone]));
  };

  for (const key of GROUP_ORDER) {
    if (key === "recent") continue;
    const jump = document.createElement("button");
    jump.type = "button";
    jump.className = "emoji-picker-jump";
    jump.textContent = GROUP_ICONS[key];
    jump.setAttribute("aria-label", t("emojiPicker.group." + key));
    jump.title = t("emojiPicker.group." + key);
    jump.addEventListener("click", () => {
      if (search.value) { search.value = ""; paint(); }
      body.querySelector(`[data-group="${key}"]`)?.scrollIntoView?.({ block: "start" });
    });
    nav.append(jump);
  }
  const tones = toneRow(document, tone, (index) => {
    tone = index;
    writeStored(TONE_KEY, index);
    for (const [i, button] of Array.from(tones.children).entries()) button.setAttribute("aria-pressed", String(i === index));
    paint();
  });
  search.addEventListener("input", paint);
  body.addEventListener("click", (event) => {
    const button = event.target?.closest?.(".emoji-picker-item");
    const entry = button && bySlug.get(button.getAttribute("data-slug"));
    if (!entry) return;
    recent = rememberRecent(entry.slug, recent);
    onPick(entry.flag ? entry.char : (entry.tones ? applyTone(entry.char, TONES[tone]) : entry.char));
  });
  panel.append(search, tones, nav, body);
  paint();
  return panel;
}

// The toolbar's 🙂 button. Opens below the toolbar; Escape or a click outside
// closes it; a pick goes in at the caret through field-edit.js (undoable).
export function createEmojiToggle(document, field, { load = loadEmojiData } = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "composer-tool composer-tool-emoji";
  button.textContent = "🙂";
  button.setAttribute("aria-label", t("emojiPicker.open"));
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.title = t("emojiPicker.open");
  let panel = null;
  let groups = null;
  const onOutside = (event) => {
    if (panel && !panel.contains(event.target) && event.target !== button) close();
  };
  function close(refocus = false) {
    panel?.remove();
    panel = null;
    button.setAttribute("aria-expanded", "false");
    document.removeEventListener?.("mousedown", onOutside);
    if (refocus) button.focus?.();
  }
  const insert = (text) => {
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    replaceFieldRange(field, start, end, text);
    close();
  };
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", async () => {
    if (panel) { close(); return; }
    groups ??= await buildGroups(load);
    panel = createEmojiPanel(document, groups, insert);
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    });
    const toolbar = button.closest?.(".composer-toolbar");
    (toolbar ?? button).insertAdjacentElement("afterend", panel);
    button.setAttribute("aria-expanded", "true");
    document.addEventListener?.("mousedown", onOutside);
    panel.querySelector(".emoji-picker-search")?.focus?.();
  });
  return button;
}
