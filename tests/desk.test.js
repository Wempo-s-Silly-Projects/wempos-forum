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

// The desk's small decisions that need no browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readContent } from "../public/js/desk/cases.js";
import { withRange } from "../public/js/desk/experiments.js";
import { banBody } from "../public/js/desk/member-forms.js";
import { noticeChange, pinEnd } from "../public/js/desk/post-actions.js";
import { takeItDownHref } from "../public/js/desk/report.js";
import { byAiHelper } from "../public/js/desk/reports.js";
import { MOVED, SECTIONS, sectionsFor } from "../public/js/desk/sections.js";
import { permalinkBody } from "../public/js/desk/setting-panels.js";
import { settingMatches } from "../public/js/desk/settings.js";
import { changedBlanks, findTexts } from "../public/js/desk/site-texts.js";
import { postNumbers } from "../public/js/desk/staff-panels.js";
import { choicesIn } from "../public/js/desk/user-fields.js";
import { wordsByAction } from "../public/js/desk/word-lists.js";

const slugs = (role, isOn) => sectionsFor({ role }, isOn).map(({ slug }) => slug);

test("the menu: admins never see the owner's pages, and a page goes with its module", () => {
  const owners = SECTIONS.filter(({ ownerOnly }) => ownerOnly).map(({ slug }) => slug);
  assert.deepEqual(owners, ["site-texts", "user-fields", "staff-log", "experiments", "import", "settings"]);
  assert.deepEqual(slugs("admin", () => true).filter((slug) => owners.includes(slug)), []);
  assert.equal(slugs("owner", () => true).length, SECTIONS.length);
  assert.ok(!slugs("owner", () => false).includes("silence"));
  assert.ok(slugs("owner", (id) => id === "user-silence").includes("silence"));
});

test("old addresses only point at pages that exist", async () => {
  const known = new Set(SECTIONS.map(({ slug }) => `/admin/${slug}`));
  for (const [old, to] of Object.entries(MOVED)) {
    assert.ok(known.has(to.split("?")[0]), to);
    assert.ok(!known.has(`/admin/${old}`), old);
  }
  for (const { slug, from, part } of SECTIONS.filter((section) => section.from)) {
    const { load, build } = (await from())[part];
    assert.equal(typeof load === "function" && typeof build === "function", true, slug);
  }
});

test("a pin lasts the whole last day, and an impossible date is refused", () => {
  assert.equal(pinEnd(" "), null);
  assert.equal(pinEnd("2026-12-31"), new Date(2027, 0, 1).getTime() / 1000);
  for (const wrong of ["2026-02-30", "2026-13-01", "31-12-2026", "soon", "2026-1-1"]) assert.equal(pinEnd(wrong), undefined, wrong);
});

test("a notice changes only when the words do", () => {
  assert.equal(noticeChange("hot", null), null);
  assert.equal(noticeChange("hot", " hot "), null);
  assert.equal(noticeChange("hot", "  "), "");
  assert.equal(noticeChange("", " hot"), "hot");
});

test("a ban without hours is for good", () => {
  assert.deepEqual(banBody({ reason: "soup", hours: 0, ipBan: false }), { reason: "soup" });
  assert.deepEqual(banBody({ reason: "soup", hours: 24, ipBan: true }, 1_000_000), { reason: "soup", expiresAt: 1000 + 86_400, ipBan: true });
});

test("post numbers: any mix of commas and spaces, no doubles, nothing else, at most 50", () => {
  assert.deepEqual(postNumbers("12, 15 18\n12"), [12, 15, 18]);
  for (const wrong of ["", "0", "12 soup", "-4", "1.5", Array.from({ length: 51 }, (_, i) => i + 1).join(" ")]) assert.equal(postNumbers(wrong), null, wrong);
});

test("the take-it-down form gets the post's number, or no number at all", () => {
  assert.equal(takeItDownHref("7"), "/take-it-down?post=7");
  for (const wrong of [null, "0", "-1", "7&x=1"]) assert.equal(takeItDownHref(wrong), "/take-it-down");
});

test("only reports signed by an AI helper count as theirs", () => {
  assert.ok(byAiHelper("WempoGPT first pass: spam"));
  for (const other of ["ask WempoGPT", "WempoGPTs", null]) assert.ok(!byAiHelper(other));
});

test("what a case is about", () => {
  assert.deepEqual(readContent("profile:7:bio"), { contentKind: "profile", contentId: 7, field: "bio" });
  assert.deepEqual(readContent("post:12"), { contentKind: "post", contentId: 12 });
  assert.equal(readContent("soup:12"), null);
});

test("site texts: found by key, words or own words, and their blanks are guarded", () => {
  const texts = { "a.one": "Hello {name}", "b.two": "Bye" };
  assert.deepEqual(findTexts(texts, new Map([["b.two", "see you"]]), "SEE"), ["b.two"]);
  assert.deepEqual(findTexts(texts, new Map(), "  "), []);
  assert.deepEqual(findTexts(texts, new Map(), "e", 1), ["a.one"]);
  assert.deepEqual(changedBlanks("{name} has {count}", "{name} has {number}"), ["count", "number"]);
});

test("small readers", () => {
  assert.deepEqual(choicesIn(" a \n\n b"), ["a", "b"]);
  assert.deepEqual(wordsByAction([{ action: "flag", word: "x" }, { action: "block", word: "y" }, { action: "odd", word: "z" }]).map(([action]) => action), ["block", "flag"]);
  assert.equal(withRange(null), "–");
  assert.equal(withRange({ rate: 0.12, low: 0.08, high: 0.17 }), "12% (8–17%)");
  assert.deepEqual(permalinkBody("/old", "post", " 7 "), { from: "/old", postId: 7 });
  assert.deepEqual(permalinkBody("/old", "path", "/rules"), { from: "/old", path: "/rules" });
  const row = { key: "user-silence", labelKey: "x", descriptionKey: "y" };
  assert.ok(settingMatches(row, "") && settingMatches(row, "SILENCE user") && !settingMatches(row, "silence soup"));
});
