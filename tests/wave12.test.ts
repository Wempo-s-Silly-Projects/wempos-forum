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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Wave 2026-11-21-12: the three wave-11 review LOWs (pins never touch an
// unscoped key, read aloud never queues two posts, J/K under Caps Lock) and
// two member features — fold a reply, and jump back to the first post.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PINS_STORAGE_KEY, pinsKey, readPins, writePins } from "../public/js/chat-pins.js";
import { postKeyStep } from "../public/js/post-keys.js";
import { createFirstPostJump, LATEST_JUMP_MIN_REPLIES } from "../public/js/latest-reply.js";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const fakeDocument = makeFakeDocument();

const memoryStorage = () => {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    key: (index) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
    data,
  };
};

// --- F1a: pins wait for the account id ------------------------------------------

test("pins: no account id means no key — nothing is read or written", () => {
  assert.equal(pinsKey(null), null);
  assert.equal(pinsKey(undefined), null);
  const storage = memoryStorage();
  storage.setItem(PINS_STORAGE_KEY, JSON.stringify(["dm:1"]));
  assert.deepEqual(readPins(storage, null), [], "a leftover unscoped key is never read");
  writePins(storage, ["dm:2"], null);
  writePins(storage, ["dm:3"], undefined);
  assert.deepEqual([...storage.data.keys()], [PINS_STORAGE_KEY], "nothing new is written");
  assert.equal(storage.getItem(PINS_STORAGE_KEY), JSON.stringify(["dm:1"]));
});

test("pins: the chat header offers no pin toggle until the account id is known", () => {
  const composer = read("public/js/chat-widget-composer.js");
  assert.match(composer, /if \(!accountId\) return \[\];/);
});

// --- F1b: read aloud (retired 2026-12-15 for auto-translated posts) ------------

// --- F1c: J/K under Caps Lock -----------------------------------------------------

const keyEvent = (key, extra = {}) => ({
  key, target: new FakeNode("button"), defaultPrevented: false, preventDefault() {}, ...extra,
});

test("J/K: Caps Lock letters still step; modifiers still block", () => {
  assert.equal(postKeyStep(keyEvent("J")), 1);
  assert.equal(postKeyStep(keyEvent("K")), -1);
  assert.equal(postKeyStep(keyEvent("J", { shiftKey: true })), 0);
  assert.equal(postKeyStep(keyEvent("j", { shiftKey: true })), 0, "Caps Lock + Shift is still Shift");
  for (const mod of ["altKey", "ctrlKey", "metaKey"]) assert.equal(postKeyStep(keyEvent("K", { [mod]: true })), 0);
  assert.equal(postKeyStep(keyEvent(undefined)), 0);
});

// --- F3: back to the first post -------------------------------------------------------

test("first-post jump: long threads only, focuses the root card at click time", () => {
  const root = new FakeNode("article");
  root.scrollIntoView = () => {};
  assert.equal(createFirstPostJump(fakeDocument, root, LATEST_JUMP_MIN_REPLIES - 1), null);
  assert.equal(createFirstPostJump(fakeDocument, null, 10), null);
  const button = createFirstPostJump(fakeDocument, root, LATEST_JUMP_MIN_REPLIES);
  assert.equal(button.type, "button");
  assert.ok(button.textContent.length > 0);
  button.dispatch("click", { preventDefault() {} });
  assert.equal(root.ownerFocused, true);
  assert.match(read("public/js/routes/post.js"), /createFirstPostJump\(document, rootCard, post\.replies\.length\)/);
});

// --- i18n: every new key in all 21 locales -------------------------------------------

test("i18n: wave-12 keys exist and are translated in every locale", () => {
  const keys = ["post.firstPost"];
  const en = JSON.parse(read("public/locales/en.json"));
  const locales = ["ar", "de", "es", "fr", "he", "hi", "id", "it", "ja", "ko", "nl", "pl", "pt", "ru", "th", "tr", "uk", "vi", "zh-Hans", "zh-Hant",
    "bg", "bn", "ca", "cs", "da", "el", "fa", "fi", "fil", "hr", "hu", "ms", "nb", "ro", "sk", "sr", "sv", "sw", "ta", "ur"];
  for (const key of keys) assert.equal(typeof en[key], "string", key);
  for (const code of locales) {
    const bundle = JSON.parse(read(`public/locales/${code}.json`));
    for (const key of keys) {
      assert.equal(typeof bundle[key], "string", `${code} ${key}`);
      assert.notEqual(bundle[key], en[key], `${code} ${key} is translated`);
    }
  }
});
