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
// generated Emoji 17.0 list, the tone rule, search, the pride flags from
// FLAG_NAMES, and the composer flow (open, pick, the text lands in the field).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeFakeDocument } from "./helpers/fake-dom.mjs";
import { EMOJI_GROUPS, EMOJI_VERSION } from "../public/js/emoji-data.js";
import {
  EMOJI_PICKER_MODULE, GROUP_ORDER, TONES, applyTone, createEmojiToggle, emojiPickerOn,
  parseGroup, prideEntries, searchEmoji,
} from "../public/js/emoji-picker.js";
import { createComposerToolbar } from "../public/js/composer-toolbar.js";
import { FLAG_NAMES } from "../public/js/twemoji-flags.js";
import { toned } from "../scripts/emoji-data.mjs";
import { MODULES } from "../api/core/modules.mjs";

const TONE_POINTS = /[\u{1F3FB}-\u{1F3FF}]/u;
const groups = () => new Map(GROUP_ORDER.filter((key) => key !== "recent")
  .map((key) => [key, key === "pride" ? prideEntries() : parseGroup(EMOJI_GROUPS[key])]));

test("the list is Emoji 17.0 (Twemoji 17.0.3), every group filled, no toned duplicates", () => {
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

test("applyTone builds the same one-tone form the generator checked against Unicode", () => {
  assert.equal(applyTone("👋", TONES[1]), "👋🏻");
  assert.equal(applyTone("🖐️", TONES[5]), "🖐🏿");
  assert.equal(applyTone("🏃‍♂️", TONES[3]), "🏃🏽‍♂️");
  assert.equal(applyTone("👋", ""), "👋");
  for (const entry of parseGroup(EMOJI_GROUPS.people).filter((item) => item.tones)) {
    const expected = String.fromCodePoint(...toned(Array.from(entry.char).map((c) => c.codePointAt(0)), 0x1f3fd));
    assert.equal(applyTone(entry.char, TONES[3]), expected, entry.slug);
  }
  assert.equal(parseGroup(EMOJI_GROUPS.people).find((item) => item.slug === "people_holding_hands").tones, false,
    "two-person emoji need two tones, so they don't get the picker's one");
});

test("search matches every word against the slug; pride flags come from FLAG_NAMES", () => {
  const all = groups();
  assert.ok(searchEmoji(all, "red heart").some((entry) => entry.char === "❤️"));
  assert.ok(searchEmoji(all, ":grinning_face:").some((entry) => entry.char === "😀"));
  assert.deepEqual(searchEmoji(all, ""), []);
  assert.deepEqual(searchEmoji(all, "zzzz nothing"), []);
  assert.ok(searchEmoji(all, "trans").some((entry) => entry.char === ":trans_flag:"));
  assert.ok(searchEmoji(all, "a", 5).length <= 5);
  const pride = prideEntries();
  assert.equal(pride.length, FLAG_NAMES.size, "new flags show up without touching the picker");
  for (const entry of pride) assert.equal(entry.char, ":" + entry.slug + ":");
});

test("module: emoji-picker is registered on by default and client-side", () => {
  const module = MODULES.find((entry) => entry.id === EMOJI_PICKER_MODULE);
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
  const offDoc = makeFakeDocument({ querySelector: (selector) => (selector.includes("site-modules-off")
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
  const panel = wrap.querySelector("div.emoji-picker");
  assert.ok(panel, "the panel opens after the toolbar");
  assert.equal(toggle.getAttribute("aria-expanded"), "true");
  assert.equal(loads, 1);
  const item = panel.querySelector('button[data-slug="grinning_face"]');
  assert.equal(item.textContent, "😀");
  assert.equal(item.title, ":grinning_face:");
  panel.querySelector("div.emoji-picker-body").dispatch("click", { target: item });
  assert.equal(field.value, "hi 😀");
  assert.equal(wrap.querySelector("div.emoji-picker"), null, "a pick closes the picker");
  assert.equal(toggle.getAttribute("aria-expanded"), "false");
  await toggle.fire("click");
  assert.equal(loads, 1, "the list loads once");
  const flag = wrap.querySelector('button[data-slug="trans_flag"]');
  assert.equal(flag.querySelector("img").getAttribute("src") ?? flag.querySelector("img").src, "/img/twemoji-flags/trans_flag.svg");
  wrap.querySelector("div.emoji-picker-body").dispatch("click", { target: flag });
  assert.equal(field.value, "hi 😀:trans_flag:");
});
