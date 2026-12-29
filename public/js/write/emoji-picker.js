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

// The emoji picker (module emoji-picker, on unless switched off). It puts in
// plain Unicode emoji, or a :name: for the ones that only exist here: pride
// flags, faces, the forum's own and the community's.
import { el } from "../core/dom.js";
import { customEmojiList, loadCustomEmoji } from "../core/emoji.js";
import { t, tn } from "../core/i18n.js";
import { device } from "../core/storage.js";
import { FACES, FORUM_EMOJI, MORE_FLAGS, PRIDE_FLAGS, shortcodePicture } from "../shared/shortcodes.js";
import { insertText } from "./field.js";
import { popupButton } from "./popup.js";

const SIGNS = Object.freeze({
  smileys: "😀", people: "👋", animals: "🐻", food: "🍔", travel: "🚗", activities: "⚽", objects: "💡", symbols: "💜", flags: "🏁",
  pride: "🏳️‍🌈", custom: "✨", community: "🫶",
});
// None, then light to dark.
const TONES = Object.freeze(["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"]);
const RECENT_KEY = "emoji-picker.recent";
const TONE_KEY = "emoji-picker.tone";
const MOST_RECENT = 24;
const MOST_FOUND = 120;
const PICTURE_PX = 24;
const SLUG = /^[a-z0-9_]{1,80}$/;

// ---- the emoji ----------------------------------------------------------------

/** "😀~grinning_face|👋~waving_hand~t" -> [{ slug, char, tones }]; t: it comes in skin tones. */
export const unpack = (packed) => packed.split("|").map((entry) => {
  const [char, slug, tones] = entry.split("~");
  return { slug, char, tones: tones === "t" };
});

/** The tone goes right behind the first character, in place of its "draw me in colour" mark. */
export function withTone(char, tone) {
  if (!tone) return char;
  const [first, ...rest] = char;
  return first + tone + rest.slice(rest[0] === "\u{FE0F}" ? 1 : 0).join("");
}

const pictures = (names) => [...names].sort().map((slug) => ({ slug, char: `:${slug}:`, picture: shortcodePicture(slug) }));

async function allGroups() {
  const [{ EMOJI_GROUPS }] = await Promise.all([import("./emoji-data.js"), loadCustomEmoji()]);
  // A name the forum draws itself always shows the forum's picture.
  const community = customEmojiList().filter(({ name }) => !shortcodePicture(name)).map(({ name, url }) => ({ slug: name, char: `:${name}:`, picture: url }));
  return new Map([
    ...Object.entries(EMOJI_GROUPS).map(([key, packed]) => [key, unpack(packed)]),
    ["pride", pictures([...PRIDE_FLAGS, ...MORE_FLAGS])],
    ["custom", [...pictures(FORUM_EMOJI), ...pictures(FACES)]],
    ...(community.length ? [["community", community]] : []),
  ]);
}

/** Every word has to be in the name: "red heart" finds red_heart. */
export function findEmoji(entries, wanted) {
  const words = wanted.toLowerCase().split(/[\s_:]+/).filter(Boolean);
  return words.length ? entries.filter(({ slug }) => words.every((word) => slug.includes(word))).slice(0, MOST_FOUND) : [];
}

// ---- what this browser remembers ----------------------------------------------

function stored(key) {
  try {
    return JSON.parse(device.get(key));
  } catch {
    return null;
  }
}

function storedTone() {
  const tone = stored(TONE_KEY);
  return Number.isInteger(tone) && tone in TONES ? tone : 0;
}

const storedRecent = () => [stored(RECENT_KEY)].flat().filter((slug) => typeof slug === "string" && SLUG.test(slug)).slice(0, MOST_RECENT);

function remember(slug) {
  device.set(RECENT_KEY, JSON.stringify([slug, ...storedRecent().filter((other) => other !== slug)].slice(0, MOST_RECENT)));
}

// ---- the panel ----------------------------------------------------------------

const spoken = (slug) => slug.replace(/_+/g, " ").trim();

const item = (entry, tone) => el("button", {
  type: "button", class: "emoji-picker-item", tabindex: "-1", data: { slug: entry.slug }, "aria-label": spoken(entry.slug), title: `:${entry.slug}:`,
}, entry.picture ? el("img", { src: entry.picture, alt: "", width: PICTURE_PX, height: PICTURE_PX }) : textOf(entry, tone));

const textOf = ({ char, tones }, tone) => (tones ? withTone(char, TONES[tone]) : char);

const section = (key, entries, tone) => el("section", { class: "emoji-picker-section", data: { group: key } },
  el("h3", { class: "emoji-picker-heading", text: t(`emojiPicker.group.${key}`) }),
  el("div", { class: "emoji-picker-grid" }, entries.map((entry) => item(entry, tone))));

// One emoji at a time is a stop for Tab; the arrows go through the rest.
function moveAlong(event) {
  const items = [...event.currentTarget.querySelectorAll(".emoji-picker-item")];
  const at = items.indexOf(event.target);
  if (at === -1) return;
  const row = [...event.target.parentElement.children];
  const perRow = row.filter(({ offsetTop }) => offsetTop === row[0].offsetTop).length;
  const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - perRow, ArrowDown: at + perRow, Home: 0, End: items.length - 1 }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  const next = items[Math.min(items.length - 1, Math.max(0, to))];
  event.target.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

function draw(groups, pick) {
  const all = [...groups.values()].flat();
  const bySlug = new Map(all.map((entry) => [entry.slug, entry]));
  let tone = storedTone();
  const search = el("input", { type: "search", class: "emoji-picker-search", placeholder: t("emojiPicker.search"), "aria-label": t("emojiPicker.search") });
  const status = el("p", { class: "emoji-picker-status visually-hidden", role: "status" });
  const body = el("div", { class: "emoji-picker-body" });

  function paint() {
    const searching = search.value.trim() !== "";
    const found = findEmoji(all, search.value);
    status.textContent = !searching ? "" : found.length ? tn("emojiPicker.resultCount", found.length) : t("emojiPicker.noResults");
    const recent = storedRecent().map((slug) => bySlug.get(slug)).filter(Boolean);
    const shown = searching ? [["results", found]] : [["recent", recent], ...groups];
    body.replaceChildren(...shown.filter(([, entries]) => entries.length).map(([key, entries]) => section(key, entries, tone)));
    if (searching && !found.length) body.append(el("p", { class: "emoji-picker-empty", text: t("emojiPicker.noResults") }));
    const first = body.querySelector(".emoji-picker-item");
    if (first) first.tabIndex = 0;
  }

  const tones = el("div", { class: "emoji-picker-tones", role: "group", "aria-label": t("emojiPicker.tone") }, TONES.map((mark, number) => el("button", {
    type: "button", class: "emoji-picker-tone", "aria-pressed": String(number === tone),
    "aria-label": number ? t("emojiPicker.toneOption", { number }) : t("emojiPicker.toneDefault"),
    on: {
      click() {
        tone = number;
        device.set(TONE_KEY, String(number));
        for (const [index, button] of [...tones.children].entries()) button.setAttribute("aria-pressed", String(index === number));
        paint();
      },
    },
  }, withTone("✋", mark))));

  function jump(key) {
    if (search.value) {
      search.value = "";
      paint();
    }
    // Moves the list, never the page.
    body.scrollTop += body.querySelector(`[data-group="${key}"]`).getBoundingClientRect().top - body.getBoundingClientRect().top;
  }
  const nav = el("div", { class: "emoji-picker-nav" }, [...groups.keys()].map((key) => el("button", {
    type: "button", class: "emoji-picker-jump", "aria-label": t(`emojiPicker.group.${key}`), title: t(`emojiPicker.group.${key}`), on: { click: () => jump(key) },
  }, SIGNS[key])));

  search.addEventListener("input", paint);
  body.addEventListener("keydown", moveAlong);
  body.addEventListener("click", (event) => {
    const entry = bySlug.get(event.target.closest(".emoji-picker-item")?.dataset.slug);
    if (!entry) return;
    remember(entry.slug);
    pick(textOf(entry, tone));
  });
  paint();
  return [search, tones, nav, status, body];
}

export const emojiButton = (field) => popupButton({
  name: "emoji-picker",
  buttonClass: "composer-tool-emoji",
  sign: "🙂",
  label: t("emojiPicker.open"),
  title: t("emojiPicker.title"),
  load: allGroups,
  failed: () => t("emojiPicker.loadFailed"),
  draw: (groups, close) => draw(groups, (text) => {
    close();
    insertText(field, text);
  }),
});
