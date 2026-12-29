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
// self-hosted pride flags as ":name_flag:" shortcodes and the MOREmoji faces
// as ":owo:"-style ones (from twemoji-flags.js, so new ones show up here on
// their own). The list (emoji-data.js, ~40 KB) loads
// the first time the picker opens. Built for the forum; no Discourse code.
import { t, tn } from "./i18n.js";
import { replaceFieldRange } from "./field-edit.js";
import { FLAG_NAMES, FORUM_EMOJI, MOREMOJI_FACES, MOREMOJI_FLAGS, shortcodeSrc } from "./twemoji-flags.js";
import { siteModuleOn } from "./site-modules.js";
import { communityEmojiList, loadCommunityEmoji } from "./community-emoji.js";

export const EMOJI_PICKER_MODULE = "emoji-picker";
export const emojiPickerOn = (doc = globalThis.document) => siteModuleOn(EMOJI_PICKER_MODULE, doc);

export const GROUP_ORDER = Object.freeze(["recent", "smileys", "people", "animals", "food", "travel",
  "activities", "objects", "symbols", "flags", "pride", "custom", "community"]);
const GROUP_ICONS                                   = Object.freeze({ recent: "🕘", smileys: "😀", people: "👋", animals: "🐻", food: "🍔",
  travel: "🚗", activities: "⚽", objects: "💡", symbols: "💜", flags: "🏁", pride: "🏳️‍🌈", custom: "✨", community: "🫶" });
// "" is no tone; then light to dark (U+1F3FB..U+1F3FF).
export const TONES = Object.freeze(["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"]);
const RECENT_KEY = "emoji-picker.recent";
const TONE_KEY = "emoji-picker.tone";
const RECENT_MAX = 24;
const SEARCH_MAX = 120;

                             
               
               
                  
                 
                                                                        
               
 
                                                                     
                           
                                                 
 
                                                         
                                                                        
                                                            

// "😀~grinning_face~t|..." -> [{ char, slug, tones }]
export function parseGroup(packed         )               {
  return String(packed || "").split("|").filter(Boolean).map((entry) => {
    const [char = "", slug = "", flag] = entry.split("~");
    return { char, slug, tones: flag === "t" };
  });
}

// The tone goes right after the first code point (a VS16 there is dropped),
// the same rule scripts/emoji-data.ts checked against Unicode's list.
export function applyTone(char        , tone                    )         {
  if (!tone) return char;
  const points = Array.from(char);
  const rest = points[1] === "\uFE0F" ? points.slice(2) : points.slice(1);
  return [points[0], tone, ...rest].join("");
}

const imageEntries = (names                  )               => [...names].sort().map((name) => ({ char: ":" + name + ":", slug: name, flag: true }));
export const prideEntries = ()               => imageEntries([...FLAG_NAMES, ...MOREMOJI_FLAGS]);
export const customEntries = ()               => [...imageEntries(FORUM_EMOJI), ...imageEntries(MOREMOJI_FACES)];
// Members' approved uploads (community-emoji.ts); a name the forum already
// draws is left out, since markdown would show the built-in picture.
export const communityEntries = ()               => communityEmojiList()
  .filter((entry) => !shortcodeSrc(entry.name))
  .map((entry) => ({ char: ":" + entry.name + ":", slug: entry.name, flag: true, src: entry.url }));

// Every word of the query must be in the slug ("red heart" finds red_heart).
export function searchEmoji(groups             , query         , limit = SEARCH_MAX)               {
  const words = String(query || "").toLowerCase().split(/[\s_:]+/).filter(Boolean);
  if (!words.length) return [];
  const hits               = [];
  for (const list of groups.values()) {
    for (const entry of list) {
      if (words.every((word) => entry.slug.includes(word))) hits.push(entry);
      if (hits.length >= limit) return hits;
    }
  }
  return hits;
}

const storage = ()                      => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const readStored = (key        )          => {
  try { return JSON.parse(storage()?.getItem(key) ?? "null"); } catch { return null; }
};
const writeStored = (key        , value         )       => { try { storage()?.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

// Stored values are checked before use: a tone is a whole number 0..5, and
// recent picks are short slug strings, at most RECENT_MAX of them.
export function readTone()         {
  const value = readStored(TONE_KEY);
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < TONES.length ? value : 0;
}
export function readRecent()           {
  const value = readStored(RECENT_KEY);
  if (!Array.isArray(value)) return [];
  return value.filter((slug         )                 => typeof slug === "string" && /^[a-z0-9_]{1,80}$/.test(slug)).slice(0, RECENT_MAX);
}

// Sign-out wipe (routes/account-nav.js): recent picks and the tone choice
// are this member's, so a shared browser forgets them.
export function clearAllEmojiPicker()       {
  try { storage()?.removeItem(RECENT_KEY); storage()?.removeItem(TONE_KEY); } catch { /* private mode */ }
}

export function rememberRecent(slug        , recent                    = readRecent())           {
  const next = [slug, ...recent.filter((item) => item !== slug)].slice(0, RECENT_MAX);
  writeStored(RECENT_KEY, next);
  return next;
}

// What a screen reader says for one emoji: "grinning face", "trans flag".
export const emojiName = (slug         )         => String(slug ?? "").replace(/_+/g, " ").trim();

export const loadEmojiData              = () => import("./emoji-data.js");

async function buildGroups(load             )                                     {
  const [{ EMOJI_GROUPS }] = await Promise.all([load(), loadCommunityEmoji()]);
  const groups = new Map                      ();
  for (const key of GROUP_ORDER) {
    if (key === "recent") continue;
    if (key === "community") {
      // No group (and no jump button) until something is approved.
      const community = communityEntries();
      if (community.length) groups.set(key, community);
      continue;
    }
    const images = key === "pride" ? prideEntries : key === "custom" ? customEntries : null;
    groups.set(key, images ? images() : parseGroup(EMOJI_GROUPS[key]));
  }
  return groups;
}

function emojiButton(document          , entry            , tone                    )                    {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "emoji-picker-item";
  button.tabIndex = -1;
  button.setAttribute("data-slug", entry.slug);
  button.setAttribute("aria-label", emojiName(entry.slug));
  button.title = ":" + entry.slug + ":";
  if (entry.flag) {
    const img = document.createElement("img");
    img.src = entry.src ?? shortcodeSrc(entry.slug) ?? "";
    img.alt = "";
    img.width = 24;
    img.height = 24;
    button.append(img);
  } else {
    button.textContent = entry.tones ? applyTone(entry.char, tone) : entry.char;
  }
  return button;
}

function section(document          , key        , entries                       , tone                    )              {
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

function toneRow(document          , current        , onPick                         )                 {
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

// Columns in the grid the item sits in: how many share the first row's top
// edge. Falls back to DEFAULT_COLUMNS where there is no layout (tests).
const DEFAULT_COLUMNS = 8;
const topOf = (cell                     )          => (cell ? Reflect.get(cell, "offsetTop") : undefined);
function columnsOf(item                            )         {
  const cells = Array.from(item?.parentNode?.children ?? []);
  const top = topOf(cells[0]);
  if (typeof top !== "number") return DEFAULT_COLUMNS;
  return Math.max(1, cells.filter((cell) => topOf(cell) === top).length);
}

// Roving tabindex: one emoji is in the tab order at a time; arrows, Home and
// End move it. Enter and Space are the buttons' own.
const MOVES                                   = { ArrowLeft: -1, ArrowRight: 1 };
function roveTo(items                        , index        )       {
  const target = items[Math.max(0, Math.min(items.length - 1, index))];
  if (!target) return;
  for (const item of items) item.tabIndex = item === target ? 0 : -1;
  target.focus?.();
}
function onGridKey(body             , event               )       {
  const items = Array.from(body.querySelectorAll             (".emoji-picker-item"));
  const at = items.findIndex((item) => item === event.target);
  if (at < 0) return;
  const current = items[at];
  let next                = null;
  if (event.key in MOVES) next = at + (MOVES[event.key] ?? 0);
  else if (event.key === "ArrowDown") next = at + columnsOf(current);
  else if (event.key === "ArrowUp") next = at - columnsOf(current);
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = items.length - 1;
  if (next === null) return;
  event.preventDefault?.();
  roveTo(items, next);
}

// Scroll the picker's own list, never the page.
function scrollBodyTo(body             , target                )       {
  if (!target) return;
  const delta = (target.getBoundingClientRect?.().top ?? 0) - (body.getBoundingClientRect?.().top ?? 0);
  if (typeof body.scrollTop === "number") body.scrollTop += delta;
}

// The panel: search, tones, group jumps, a live status, then every group.
// `groups` comes from buildGroups; `onPick(text)` inserts and closes.
export function createEmojiPanel(document          , groups             , onPick                        )                 {
  let tone = readTone();
  let recent = readRecent();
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
  const status = document.createElement("p");
  status.className = "emoji-picker-status visually-hidden";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const body = document.createElement("div");
  body.className = "emoji-picker-body";
  const bySlug = new Map([...groups.values()].flat().map((entry)                       => [entry.slug, entry]));

  const paint = () => {
    const query = search.value.trim();
    body.replaceChildren();
    if (query) {
      const hits = searchEmoji(groups, query);
      status.textContent = hits.length ? tn("emojiPicker.resultCount", hits.length) : t("emojiPicker.noResults");
      if (hits.length) body.append(section(document, "results", hits, TONES[tone]));
      else {
        const empty = document.createElement("p");
        empty.className = "emoji-picker-empty";
        empty.textContent = t("emojiPicker.noResults");
        body.append(empty);
      }
    } else {
      status.textContent = "";
      const recentEntries = recent.map((slug) => bySlug.get(slug)).filter((entry)                      => entry !== undefined);
      if (recentEntries.length) body.append(section(document, "recent", recentEntries, TONES[tone]));
      for (const [key, list] of groups) body.append(section(document, key, list, TONES[tone]));
    }
    const first = body.querySelector             (".emoji-picker-item");
    if (first) first.tabIndex = 0;
  };

  for (const key of GROUP_ORDER) {
    if (key === "recent" || !groups.has(key)) continue;
    const jump = document.createElement("button");
    jump.type = "button";
    jump.className = "emoji-picker-jump";
    jump.textContent = GROUP_ICONS[key] ?? "";
    jump.setAttribute("aria-label", t("emojiPicker.group." + key));
    jump.title = t("emojiPicker.group." + key);
    jump.addEventListener("click", () => {
      if (search.value) { search.value = ""; paint(); }
      scrollBodyTo(body, body.querySelector(`[data-group="${key}"]`));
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
  body.addEventListener("keydown", (event) => onGridKey(body, event));
  body.addEventListener("click", (event) => {
    const target = event.target;
    const button = hasClosest(target) ? target.closest(".emoji-picker-item") : null;
    const entry = button ? bySlug.get(button.getAttribute("data-slug") ?? "") : undefined;
    if (!entry) return;
    recent = rememberRecent(entry.slug, recent);
    onPick(entry.flag ? entry.char : (entry.tones ? applyTone(entry.char, TONES[tone]) : entry.char));
  });
  panel.append(search, tones, nav, status, body);
  paint();
  return panel;
}

let panelCount = 0;

const hasClosest = (node         )                  => node != null && typeof Reflect.get(Object(node), "closest") === "function";

// The toolbar's 🙂 button. Opens below the toolbar; Escape (wherever focus
// is) or a click outside closes it; a pick goes in at the caret through
// field-edit.js (undoable), which puts focus back in the field. The list
// loads once, shared; a second click while it loads cancels the open, and a
// failed load offers a retry.
export function createEmojiToggle(document          , field               , { load = loadEmojiData }                         = {})                    {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "composer-tool composer-tool-emoji";
  button.textContent = "🙂";
  button.setAttribute("aria-label", t("emojiPicker.open"));
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-expanded", "false");
  button.title = t("emojiPicker.open");
  panelCount += 1;
  const panelId = "emoji-picker-" + panelCount;
  let panel                     = null;
  let pending                = null;
  let groupsReady                                            = null;
  const onOutside = (event            )       => {
    if (panel && !panel.contains(event.target               ) && event.target !== button) close();
  };
  const onDocumentKey = (event               )       => {
    if (event.key === "Escape" && panel && !event.defaultPrevented) close();
  };
  function close(refocus = false)       {
    pending = null;
    panel?.remove();
    panel = null;
    button.setAttribute("aria-expanded", "false");
    button.removeAttribute("aria-controls");
    button.removeAttribute("aria-busy");
    document.removeEventListener?.("mousedown", onOutside);
    document.removeEventListener?.("keydown", onDocumentKey);
    if (refocus) button.focus?.();
  }
  const insert = (text        )       => {
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    close();
    replaceFieldRange(field, start, end, text);
    field.focus?.();
  };
  function mount(node             , focusSelector        )       {
    panel = node;
    node.id = panelId;
    node.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    });
    const toolbar = button.closest?.(".composer-toolbar");
    (toolbar ?? button).insertAdjacentElement("afterend", node);
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-controls", panelId);
    document.addEventListener?.("mousedown", onOutside);
    document.addEventListener?.("keydown", onDocumentKey);
    node.querySelector             (focusSelector)?.focus?.();
  }
  function failurePanel()                 {
    const node = document.createElement("div");
    node.className = "emoji-picker emoji-picker-failed";
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", t("emojiPicker.title"));
    const note = document.createElement("p");
    note.className = "emoji-picker-empty";
    note.setAttribute("role", "alert");
    note.textContent = t("emojiPicker.loadFailed");
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "button button-secondary emoji-picker-retry";
    retry.textContent = t("common.retry");
    retry.addEventListener("click", async () => { close(); await open(); });
    node.append(note, retry);
    return node;
  }
  async function open()                {
    const token         = {};
    pending = token;
    button.setAttribute("aria-busy", "true");
    let groups                           ;
    try {
      groupsReady ??= buildGroups(load).catch((error         ) => { groupsReady = null; throw error; });
      groups = await groupsReady;
    } catch {
      if (pending !== token) return;
      pending = null;
      button.removeAttribute("aria-busy");
      mount(failurePanel(), ".emoji-picker-retry");
      return;
    }
    if (pending !== token) return;
    pending = null;
    button.removeAttribute("aria-busy");
    mount(createEmojiPanel(document, groups, insert), ".emoji-picker-search");
  }
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", async () => {
    if (panel || pending) { close(); return; }
    await open();
  });
  return button;
}
