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

// The forum's own emoji picker (v5.97.16, replacing the vendored picmo): the
// generated Emoji 17.0 list, the tone rule, search, the pride flags from
// FLAG_NAMES, and the flow in the composer toolbar and both chat inputs
// (open, pick, the text lands in the field and can be undone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeFakeDocument } from "./helpers/fake-dom.mjs";
import { EMOJI_GROUPS, EMOJI_VERSION } from "../public/js/emoji-data.js";
import {
  GROUP_ORDER, PICMO_RECENTS_KEY, TONES, applyTone, clearAllEmojiRecents, createEmojiButton, emojiName,
  customEntries, parseGroup, prideEntries, readRecent, readTone, searchEmoji,
} from "../public/js/emoji-picker.js";
import { createComposerToolbar } from "../public/js/composer-toolbar.js";
import { FLAG_NAMES, FORUM_EMOJI, MOREMOJI_FACES, MOREMOJI_FLAGS } from "../public/js/twemoji-flags.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const need = (value, what) => value ?? assert.fail(what);
const q = (root, selector) => need(root.querySelector(selector), selector);
const TONE_POINTS = /[\u{1F3FB}-\u{1F3FF}]/u;
const groups = () => new Map(GROUP_ORDER.filter((key) => key !== "recent")
  .map((key) => {
    const images = { pride: prideEntries, custom: customEntries }[key];
    return [key, images ? images() : parseGroup(EMOJI_GROUPS[key])];
  }));

test("the list is Emoji 17.0, every group filled, no toned duplicates", () => {
  assert.equal(EMOJI_VERSION, "17.0");
  let total = 0;
  for (const [key, packed] of Object.entries(EMOJI_GROUPS)) {
    const list = parseGroup(packed);
    assert.ok(list.length > 10, key);
    total += list.length;
    for (const entry of list) {
      assert.match(entry.slug, /^[a-z0-9_]+$/, entry.char);
      assert.ok(!TONE_POINTS.test(entry.char), entry.slug);
    }
  }
  assert.ok(total > 1800, String(total));
  const slugs = [...groups().values()].flat().map((entry) => entry.slug);
  assert.equal(new Set(slugs).size, slugs.length, "slugs are unique");
});

test("applyTone puts one tone after the first code point, dropping a VS16 there", () => {
  assert.equal(applyTone("👋", TONES[1]), "👋🏻");
  assert.equal(applyTone("🖐️", TONES[5]), "🖐🏿");
  assert.equal(applyTone("🏃‍♂️", TONES[3]), "🏃🏽‍♂️");
  assert.equal(applyTone("👋", ""), "👋");
  assert.equal(parseGroup(EMOJI_GROUPS.people).find((item) => item.slug === "people_holding_hands")?.tones, false,
    "two-person emoji need two tones, so they don't get the picker's one");
});

test("search matches every word against the slug; pride flags and extra faces come from the shortcode sets", () => {
  const all = groups();
  assert.ok(searchEmoji(all, "red heart").some((entry) => entry.char === "❤️"));
  assert.ok(searchEmoji(all, ":grinning_face:").some((entry) => entry.char === "😀"));
  assert.deepEqual(searchEmoji(all, ""), []);
  assert.deepEqual(searchEmoji(all, "zzzz nothing"), []);
  assert.ok(searchEmoji(all, "trans").some((entry) => entry.char === ":trans_flag:"));
  assert.ok(searchEmoji(all, "a", 5).length <= 5);
  const pride = prideEntries();
  assert.equal(pride.length, FLAG_NAMES.size + MOREMOJI_FLAGS.size, "new flags show up without touching the picker");
  for (const entry of pride) assert.equal(entry.char, ":" + entry.slug + ":");
  const custom = customEntries();
  assert.equal(custom.length, FORUM_EMOJI.size + MOREMOJI_FACES.size, "our emoji + MOREmoji faces fill the extra faces group");
  assert.equal(custom[0]?.slug, [...FORUM_EMOJI].sort()[0], "our own emoji come first");
  assert.ok(GROUP_ORDER.includes("custom"));
  assert.ok(searchEmoji(all, "smug").some((entry) => entry.char === ":smug:"));
});

test("the composer toolbar and both chat inputs get the 🙂 button; the old picmo loader is gone", () => {
  const doc = makeFakeDocument();
  const toolbar = createComposerToolbar(doc.createElement("textarea"), doc);
  assert.ok(toolbar.querySelector("button.composer-emoji"));
  assert.equal(createComposerToolbar(doc.createElement("textarea"), doc, { emoji: false }).querySelector("button.composer-emoji"), null);
  assert.match(read("public/js/chat-widget-composer.js"), /createEmojiButton\(ui\.composerEl, document, \{ host: composer \}\)/);
  assert.match(read("public/js/chat-widget-lobby.js"), /createEmojiButton\(input, document, \{ host: form \}\)/);
  const picker = read("public/js/emoji-picker.js");
  assert.doesNotMatch(picker, /vendor\/picmo|vendor\/emojibase|import\("\.\/vendor/);
});

function pickerRig({ load } = {}) {
  const docListeners = {};
  const doc = makeFakeDocument({
    addEventListener: (type, fn) => { (docListeners[type] ??= new Set()).add(fn); },
    removeEventListener: (type, fn) => { docListeners[type]?.delete(fn); },
  });
  const field = doc.createElement("textarea");
  field.value = "hi ";
  const host = doc.createElement("div");
  host.className = "composer-toolbar";
  const toggle = createEmojiButton(field, doc, { host, load: load ?? (async () => ({ EMOJI_GROUPS })) });
  host.append(toggle);
  const panel = () => host.querySelector("div.emoji-picker");
  const docKey = (event) => { for (const fn of docListeners.keydown ?? []) fn({ defaultPrevented: false, preventDefault() {}, ...event }); };
  return { doc, host, field, toggle, panel, docKey, docListeners };
}

test("open, pick: the emoji goes in at the caret, the panel closes, the list loads once", async () => {
  let loads = 0;
  const { host, field, toggle, panel } = pickerRig({ load: async () => { loads += 1; return { EMOJI_GROUPS }; } });
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  await toggle.fire("click");
  const opened = need(panel(), "the panel opens inside its host");
  assert.ok(opened.className.includes("emoji-popover"), "it rides the popover spot (above the chat inputs)");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  const item = q(opened, 'button[data-slug="grinning_face"]');
  assert.equal(item.textContent, "😀");
  assert.equal(item.title, ":grinning_face:");
  q(opened, "div.emoji-picker-body").dispatch("click", { target: item });
  assert.equal(field.value, "hi 😀");
  assert.equal(panel(), null, "a pick closes the picker");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  await toggle.fire("click");
  assert.equal(loads, 1, "the list loads once");
  const flag = q(host, 'button[data-slug="trans_flag"]');
  assert.equal(q(flag, "img").getAttribute("src") ?? q(flag, "img").src, "/img/twemoji-flags/trans_flag.svg");
  q(host, "div.emoji-picker-body").dispatch("click", { target: flag });
  assert.equal(field.value, "hi 😀:trans_flag:");
  await toggle.fire("click");
  const face = q(host, 'button[data-slug="wempogpt"]');
  assert.equal(q(face, "img").getAttribute("src") ?? q(face, "img").src, "/img/forum-emoji/wempogpt.svg");
  q(host, "div.emoji-picker-body").dispatch("click", { target: face });
  assert.equal(field.value, "hi 😀:trans_flag::wempogpt:");
});

test("keyboard only: one emoji in the tab order, arrows/Home/End move it, the pick lands and focus returns", async () => {
  const { field, toggle, panel } = pickerRig();
  await toggle.fire("click");
  const body = q(need(panel(), "panel"), "div.emoji-picker-body");
  const items = Array.from(body.querySelectorAll(".emoji-picker-item"));
  const nth = (index) => need(items[index], "item " + index);
  assert.equal(items.filter((item) => item.tabIndex === 0).length, 1, "exactly one tab stop");
  body.dispatch("keydown", { key: "ArrowRight", target: nth(0) });
  assert.equal(nth(1).tabIndex, 0);
  assert.equal(nth(0).tabIndex, -1);
  body.dispatch("keydown", { key: "ArrowDown", target: nth(1) });
  assert.equal(nth(9).tabIndex, 0, "down moves one row (8 columns without layout)");
  body.dispatch("keydown", { key: "Home", target: nth(9) });
  assert.equal(nth(0).tabIndex, 0);
  body.dispatch("keydown", { key: "End", target: nth(0) });
  assert.equal(nth(items.length - 1).tabIndex, 0);
  body.dispatch("click", { target: nth(0) });
  assert.equal(field.value, "hi " + nth(0).textContent);
  assert.ok(field.ownerFocused, "focus goes back to the field");
  assert.equal(panel(), null);
});

test("every emoji has a readable name, flags too, and the toggle points at its panel", async () => {
  const { toggle, panel } = pickerRig();
  await toggle.fire("click");
  assert.equal(q(need(panel(), "panel"), 'button[data-slug="grinning_face"]').getAttribute("aria-label"), "grinning face");
  const flag = q(need(panel(), "panel"), 'button[data-slug="trans_flag"]');
  assert.equal(flag.getAttribute("aria-label"), "trans flag");
  assert.equal(q(flag, "img").alt, "");
  assert.equal(emojiName("flag_united_states"), "flag united states");
  assert.equal(toggle.getAttribute("aria-controls"), need(panel(), "panel").id);
});

test("two quick clicks while the list loads open nothing; one shared load serves the next open", async () => {
  let loads = 0;
  let release = () => undefined;
  const gate = new Promise((resolve) => { release = resolve; });
  const { host, toggle, panel } = pickerRig({ load: async () => { loads += 1; await gate; return { EMOJI_GROUPS }; } });
  const first = toggle.fire("click");
  assert.equal(toggle.getAttribute("aria-busy"), "true");
  await toggle.fire("click");
  release();
  await first;
  assert.equal(panel(), null, "the second click cancelled the open");
  assert.equal(toggle.getAttribute("aria-busy"), null);
  await toggle.fire("click");
  assert.ok(panel());
  assert.equal(loads, 1);
  assert.equal(host.querySelectorAll("div.emoji-picker").length, 1, "never two panels");
});

test("a failed load offers a retry that works", async () => {
  let calls = 0;
  const { toggle, panel } = pickerRig({ load: async () => { calls += 1; if (calls === 1) throw new Error("offline"); return { EMOJI_GROUPS }; } });
  await toggle.fire("click");
  const retry = q(need(panel(), "panel"), ".emoji-picker-retry");
  assert.ok(need(panel(), "panel").querySelector('[role="alert"]'));
  await retry.fire("click");
  assert.ok(need(panel(), "panel").querySelector(".emoji-picker-body"), "the real picker opens on retry");
  assert.equal(calls, 2);
});

test("Escape closes the picker even when focus is outside it; listeners go away on close", async () => {
  const { toggle, panel, docKey, docListeners } = pickerRig();
  await toggle.fire("click");
  docKey({ key: "a" });
  assert.ok(panel());
  docKey({ key: "Escape" });
  assert.equal(panel(), null);
  assert.equal(docListeners.keydown?.size, 0);
  assert.equal(docListeners.mousedown?.size, 0);
});

test("the search result count is announced, and so is no match", async () => {
  const { toggle, panel } = pickerRig();
  await toggle.fire("click");
  const status = q(need(panel(), "panel"), '[role="status"]');
  const search = q(need(panel(), "panel"), ".emoji-picker-search");
  assert.equal(status.textContent, "");
  search.value = "grinning face";
  search.dispatch("input");
  const found = status.textContent;
  assert.ok(found.length > 0);
  search.value = "zzzznothing";
  search.dispatch("input");
  assert.ok(status.textContent.length > 0);
  assert.notEqual(status.textContent, found);
});

test("malformed stored tone and recent picks are ignored; sign-out clears ours and picmo's old key", () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map();
  const fake = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key) };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: fake });
  try {
    for (const bad of ["3.5", "9", "-1", "\"2\"", "{}", "not json", "null"]) {
      store.set("emoji-picker.tone", bad);
      assert.equal(readTone(), 0, bad);
    }
    store.set("emoji-picker.tone", "4");
    assert.equal(readTone(), 4);
    for (const bad of ["{}", "\"grinning_face\"", "not json", "42"]) {
      store.set("emoji-picker.recent", bad);
      assert.deepEqual(readRecent(), [], bad);
    }
    store.set("emoji-picker.recent", JSON.stringify(["grinning_face", 7, null, "<b>", "x".repeat(200), ...Array.from({ length: 40 }, (_, i) => "e" + i)]));
    const recent = readRecent();
    assert.equal(recent[0], "grinning_face");
    assert.equal(recent.length, 24);
    store.set(PICMO_RECENTS_KEY, "[]");
    clearAllEmojiRecents();
    assert.equal(store.size, 0, "recent picks, tone and picmo's leftover key all go");
  } finally {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
