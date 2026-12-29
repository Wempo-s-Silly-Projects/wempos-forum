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

// Emoji picker (module "emoji-picker", on by default by owner ask): the
// generated Emoji 18.0 list, the tone rule, search, the pride flags from
// FLAG_NAMES, and the composer flow (open, pick, the text lands in the field).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeFakeDocument, type FakeListener, type FakeNode } from "./helpers/fake-dom.ts";
import { EMOJI_GROUPS, EMOJI_VERSION } from "#client/emoji-data.js";
import {
  EMOJI_PICKER_MODULE, GROUP_ORDER, TONES, applyTone, createEmojiToggle, emojiName, emojiPickerOn,
  customEntries, parseGroup, prideEntries, readRecent, readTone, searchEmoji,
} from "#client/emoji-picker.js";
import { createComposerToolbar } from "#client/composer-toolbar.js";
import { FLAG_NAMES, FORUM_EMOJI, MOREMOJI_FACES, MOREMOJI_FLAGS } from "#client/twemoji-flags.js";
import { toned } from "../scripts/emoji-data.ts";
import { MODULES } from "../api/core/modules.ts";

const need = <T>(value: T | null | undefined, what: string): T => value ?? assert.fail(what);
const q = (root: FakeNode, selector: string) => need(root.querySelector(selector), selector);
const TONE_POINTS = /[\u{1F3FB}-\u{1F3FF}]/u;
const groups = () => new Map(GROUP_ORDER.filter((key) => key !== "recent")
  .map((key) => {
    const images = { pride: prideEntries, custom: customEntries }[key];
    return [key, images ? images() : parseGroup(EMOJI_GROUPS[key as keyof typeof EMOJI_GROUPS])];
  }));

test("the list is Emoji 18.0 (Twemoji 17.0.3 + our Unicode 18 extras), every group filled, no toned duplicates", () => {
  assert.equal(EMOJI_VERSION, "18.0");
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

test("applyTone builds the same one-tone form the generator checked against Unicode", () => {
  assert.equal(applyTone("👋", TONES[1]), "👋🏻");
  assert.equal(applyTone("🖐️", TONES[5]), "🖐🏿");
  assert.equal(applyTone("🏃‍♂️", TONES[3]), "🏃🏽‍♂️");
  assert.equal(applyTone("👋", ""), "👋");
  for (const entry of parseGroup(EMOJI_GROUPS.people).filter((item) => item.tones)) {
    const expected = String.fromCodePoint(...toned(Array.from(entry.char).map((c) => c.codePointAt(0) ?? 0), 0x1f3fd));
    assert.equal(applyTone(entry.char, TONES[3]), expected, entry.slug);
  }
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

test("module: emoji-picker is registered on by default and client-side", () => {
  const module = MODULES.find((entry) => entry.id === EMOJI_PICKER_MODULE) ?? assert.fail("module");
  assert.equal(module.default, "on");
  assert.equal(module.client, true);
  assert.notEqual(module.optIn, true);
  const off = { querySelector: () => ({ getAttribute: () => "chat,emoji-picker" }) };
  assert.equal(emojiPickerOn(off), false);
  assert.equal(emojiPickerOn(makeFakeDocument()), true);
});

test("toolbar: the 🙂 button is there while the module is on, gone when it's off", () => {
  const doc = makeFakeDocument();
  const field = doc.createElement("textarea");
  const on = createComposerToolbar(field, doc);
  assert.ok(on.querySelector("button.composer-tool-emoji"));
  const offDoc = makeFakeDocument({ querySelector: (selector: string) => (selector.includes("site-modules-off")
    ? { getAttribute: () => "emoji-picker" } : null) });
  const off = createComposerToolbar(offDoc.createElement("textarea"), offDoc);
  assert.equal(off.querySelector("button.composer-tool-emoji"), null);
});

test("open, pick: the emoji goes in at the end of the field and the panel closes", async () => {
  const doc = makeFakeDocument();
  const wrap = doc.createElement("div");
  const field = doc.createElement("textarea");
  field.value = "hi ";
  let loads = 0;
  const load = async () => { loads += 1; return { EMOJI_GROUPS }; };
  const toolbar = doc.createElement("div");
  toolbar.className = "composer-toolbar";
  const toggle = createEmojiToggle(doc, field, { load });
  toolbar.append(toggle);
  wrap.append(toolbar);
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  await toggle.fire("click");
  const panel = need(wrap.querySelector("div.emoji-picker"), "the panel opens after the toolbar");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(loads, 1);
  const item = q(panel, 'button[data-slug="grinning_face"]');
  assert.equal(item.textContent, "😀");
  assert.equal(item.title, ":grinning_face:");
  q(panel, "div.emoji-picker-body").dispatch("click", { target: item });
  assert.equal(field.value, "hi 😀");
  assert.equal(wrap.querySelector("div.emoji-picker"), null, "a pick closes the picker");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  await toggle.fire("click");
  assert.equal(loads, 1, "the list loads once");
  const flag = q(wrap, 'button[data-slug="trans_flag"]');
  assert.equal(q(flag, "img").getAttribute("src") ?? q(flag, "img").src, "/img/twemoji-flags/trans_flag.svg");
  q(wrap, "div.emoji-picker-body").dispatch("click", { target: flag });
  assert.equal(field.value, "hi 😀:trans_flag:");
});

// Review fixes (2026-12-16): keyboard grid, labels, focus, the load race,
// Escape from anywhere, a live result count, and checked storage.
function pickerRig({ load }: { load?: () => Promise<{ EMOJI_GROUPS: typeof EMOJI_GROUPS }> } = {}) {
  const docListeners: Record<string, Set<FakeListener>> = {};
  const doc = makeFakeDocument({
    addEventListener: (type: string, fn: FakeListener) => { (docListeners[type] ??= new Set()).add(fn); },
    removeEventListener: (type: string, fn: FakeListener) => { docListeners[type]?.delete(fn); },
  });
  const wrap = doc.createElement("div");
  const field = doc.createElement("textarea");
  field.value = "hi ";
  const toolbar = doc.createElement("div");
  toolbar.className = "composer-toolbar";
  const toggle = createEmojiToggle(doc, field, { load: load ?? (async () => ({ EMOJI_GROUPS })) });
  toolbar.append(toggle);
  wrap.append(toolbar);
  const panel = () => wrap.querySelector("div.emoji-picker");
  const docKey = (event: Record<string, unknown>) => { for (const fn of docListeners["keydown"] ?? []) fn({ defaultPrevented: false, preventDefault() {}, ...event }); };
  return { doc, wrap, field, toggle, panel, docKey, docListeners };
}

test("keyboard only: one emoji in the tab order, arrows/Home/End move it, the pick lands and focus returns", async () => {
  const { field, toggle, panel } = pickerRig();
  await toggle.fire("click");
  const body = q(need(panel(), "panel"), "div.emoji-picker-body");
  const items = Array.from(body.querySelectorAll(".emoji-picker-item"));
  const nth = (index: number) => need(items[index], "item " + index);
  assert.equal(items.filter((item) => item.tabIndex === 0).length, 1, "exactly one tab stop");
  assert.equal(nth(0).tabIndex, 0);
  body.dispatch("keydown", { key: "ArrowRight", target: nth(0) });
  assert.equal(nth(1).tabIndex, 0);
  assert.equal(nth(0).tabIndex, -1);
  assert.ok(nth(1).ownerFocused);
  body.dispatch("keydown", { key: "ArrowDown", target: nth(1) });
  assert.equal(nth(9).tabIndex, 0, "down moves one row (8 columns without layout)");
  body.dispatch("keydown", { key: "Home", target: nth(9) });
  assert.equal(nth(0).tabIndex, 0);
  body.dispatch("keydown", { key: "ArrowLeft", target: nth(0) });
  assert.equal(nth(0).tabIndex, 0, "stays put at the start");
  body.dispatch("keydown", { key: "End", target: nth(0) });
  assert.equal(nth(items.length - 1).tabIndex, 0);
  // Enter/Space on a focused button is a click.
  body.dispatch("click", { target: nth(0) });
  assert.equal(field.value, "hi " + nth(0).textContent);
  assert.ok(field.ownerFocused, "focus goes back to the composer");
  assert.equal(panel(), null);
});

test("every emoji has a readable name, flags too, and the toggle points at its panel", async () => {
  const { toggle, panel } = pickerRig();
  await toggle.fire("click");
  const smile = q(need(panel(), "panel"), 'button[data-slug="grinning_face"]');
  assert.equal(smile.getAttribute("aria-label"), "grinning face");
  const flag = q(need(panel(), "panel"), 'button[data-slug="trans_flag"]');
  assert.equal(flag.getAttribute("aria-label"), "trans flag");
  assert.equal(q(flag, "img").alt, "", "the button carries the name, not the picture");
  assert.equal(emojiName("flag_united_states"), "flag united states");
  assert.equal(toggle.getAttribute("aria-controls"), need(panel(), "panel").id);
  assert.ok(need(panel(), "panel").id.startsWith("emoji-picker-"));
});

test("two quick clicks while the list loads open nothing; one shared load serves the next open", async () => {
  let loads = 0;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const { toggle, panel } = pickerRig({ load: async () => { loads += 1; await gate; return { EMOJI_GROUPS }; } });
  const first = toggle.fire("click");
  assert.equal(toggle.getAttribute("aria-busy"), "true");
  await toggle.fire("click");
  release();
  await first;
  assert.equal(panel(), null, "the second click cancelled the open");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  assert.equal(toggle.getAttribute("aria-busy"), null);
  await toggle.fire("click");
  assert.ok(panel());
  assert.equal(loads, 1, "the list loaded once");
  assert.equal(need(need(panel(), "panel").parentNode, "parent").querySelectorAll("div.emoji-picker").length, 1, "never two panels");
});

test("a failed load offers a retry that works", async () => {
  let calls = 0;
  const { toggle, panel } = pickerRig({ load: async () => { calls += 1; if (calls === 1) throw new Error("offline"); return { EMOJI_GROUPS }; } });
  await toggle.fire("click");
  const retry = q(need(panel(), "panel"), ".emoji-picker-retry");
  assert.ok(retry, "a retry button shows");
  assert.ok(need(panel(), "panel").querySelector('[role="alert"]'));
  assert.ok(retry.ownerFocused);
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
  assert.equal(toggle.getAttribute("aria-controls"), null);
  assert.equal(docListeners["keydown"]?.size, 0);
  assert.equal(docListeners["mousedown"]?.size, 0);
});

test("the search result count is announced, and so is no match", async () => {
  const { toggle, panel } = pickerRig();
  await toggle.fire("click");
  const status = q(need(panel(), "panel"), '[role="status"]');
  assert.equal(status.getAttribute("aria-live"), "polite");
  const search = q(need(panel(), "panel"), ".emoji-picker-search");
  assert.equal(status.textContent, "", "quiet until a search");
  search.value = "grinning face";
  search.dispatch("input");
  const found = status.textContent;
  assert.ok(found.length > 0);
  search.value = "zzzznothing";
  search.dispatch("input");
  assert.ok(status.textContent.length > 0);
  assert.notEqual(status.textContent, found, "no match says something different");
});

test("malformed stored tone and recent picks are ignored", () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: unknown) => store.set(key, String(value)), removeItem: (key: string) => store.delete(key),
  } });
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
    assert.ok(recent.every((slug) => /^[a-z0-9_]{1,80}$/.test(slug)));
  } finally {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved); else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("multi-person ZWJ sequences never get a single tone stuck on", () => {
  const all = [...groups().values()].flat();
  const holding = all.find((entry) => entry.slug === "people_holding_hands");
  assert.ok(holding, "people holding hands is listed");
  assert.equal(holding.tones, false, "its toned forms tone each person, so no tone row applies");
  for (const entry of all.filter((item) => item.tones && item.char.includes("\u200D"))) {
    const out = applyTone(entry.char, TONES[3]);
    assert.equal([...out].filter((point) => TONE_POINTS.test(point)).length, 1, entry.slug);
    assert.equal(Array.from(out)[1], TONES[3], entry.slug);
  }
});
