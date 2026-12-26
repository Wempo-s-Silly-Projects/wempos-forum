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

// The member pages' own thinking, without a browser. What needs a page is in
// tests/e2e/members.e2e.js.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { US_STATES } from "../api/core/member-facts.js";
import { PROFILE_ACCENTS, SOCIAL_PLATFORMS } from "../api/core/shapers.js";
import { NOTIFICATION_KINDS } from "../api/notifications.js";
import { COUNTRY_CODES, US_STATE_CODES, readBirth } from "../public/js/members/about-you.js";
import { daysLeft, exportFiles, exportPictures, lastDay } from "../public/js/members/account.js";
import { canCrop, covers, middleSquare } from "../public/js/members/avatar-crop.js";
import { excerpt, longDate } from "../public/js/members/bits.js";
import { keyFromHash } from "../public/js/members/kids.js";
import { emojiName, readMine } from "../public/js/members/my-emoji.js";
import { nextCard } from "../public/js/members/newcomer.js";
import { dayOf, groupReplies, safePreview } from "../public/js/members/notifications.js";
import { ACCENTS } from "../public/js/members/profile-editor.js";
import { badgeFor, isCakeday } from "../public/js/members/profile.js";
import { anchorFor, nextTab } from "../public/js/members/settings.js";
import { consentMode, setupLock } from "../public/js/members/sign-in.js";
import { SOCIALS, cleanHandle, inputPattern, socialLinks } from "../public/js/members/socials.js";
import { withMention } from "../public/js/members/wall.js";
import { KINDS } from "../public/js/members/notify-settings.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-26T12:00:00Z");
const joined = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();

test("the lists the page keeps are the server's", () => {
  assert.deepEqual([...US_STATE_CODES].sort(), [...US_STATES].sort());
  assert.deepEqual(Object.keys(KINDS), [...NOTIFICATION_KINDS]);
  const rules = (list, rule) => Object.fromEntries(list.map((social) => [social.key, social[rule].source]));
  assert.deepEqual(rules(SOCIALS, "pattern"), rules(SOCIAL_PLATFORMS, "regex"));
  assert.deepEqual(ACCENTS.map(([, hex]) => hex), Object.values(PROFILE_ACCENTS));
  assert.ok(COUNTRY_CODES.includes("US") && COUNTRY_CODES.every((code) => /^[A-Z]{2}$/.test(code)));
});

test("a handle becomes a link only when it looks right", () => {
  const links = socialLinks({ socials: { github: "cat", x: "way/too<odd", discord: "cat#1" }, polytoriaUsername: "cat" });
  assert.deepEqual(links.map(({ name, url }) => [name, url]), [
    ["X", null], ["GitHub", "https://github.com/cat"], ["Discord", null], ["Polytoria", "https://polytoria.com/u/cat"],
  ]);
  assert.equal(cleanHandle("cashapp", " $cat "), "cat");
  assert.equal(cleanHandle("github", " cat "), "cat");
  // The browser reads a pattern with the v flag, which is stricter.
  for (const social of SOCIALS) assert.doesNotThrow(() => new RegExp(`^(?:${inputPattern(social)})$`, "v"), social.key);
});

test("a preview never shows the inside of a spoiler", () => {
  assert.equal(safePreview("hello ||the butler did").includes("butler"), false);
  assert.equal(safePreview("a ||secret|| b").includes("secret"), false);
  assert.equal(excerpt("a ||secret|| b").includes("secret"), false);
  assert.equal(excerpt("x".repeat(500)).length, 121);
});

test("replies to one post share a row that's unread while one of them is", () => {
  const rows = groupReplies([
    { id: 4, targetPostId: 9, read: true, postPreview: "cats" },
    { id: 3, targetPostId: 9, label: "You were mentioned by bob", read: true },
    { id: 2, targetPostId: 9, read: false, postPreview: "cats" },
    { id: 1, targetPostId: null, read: true, label: "hi" },
  ]);
  assert.deepEqual(rows.map(({ id, count, read }) => [id, count, read]), [[4, 2, false], [3, 1, true], [1, 1, true]]);
  assert.notEqual(dayOf(new Date(NOW).toISOString(), NOW), dayOf(joined(3), NOW));
});

test("one newcomer card a day, for the right days", () => {
  const on = () => true;
  const card = (days, onboarding = {}, away = {}) => nextCard({ joinedAt: joined(days), onboarding }, away, NOW, on);
  assert.equal(card(0), "welcome");
  assert.equal(card(1, { needsRecoveryEmail: true }), "onboard-recovery");
  assert.equal(card(1, { postCount: 0 }), "onboard-say-hi");
  assert.equal(card(1, { postCount: 0 }, { welcome: NOW }), null, "one was already put away today");
  assert.match(card(1, { postCount: 0 }, { "onboarding-off": NOW }), /^tips/);
  assert.match(card(400), /^tips/);
});

test("badges and cake days", () => {
  assert.equal(badgeFor(0), badgeFor(19));
  assert.notEqual(badgeFor(19), badgeFor(20));
  assert.equal(isCakeday("2025-12-26T23:00:00Z", new Date(NOW)), true);
  assert.equal(isCakeday("2026-12-26T01:00:00Z", new Date(NOW)), false, "not on the first day");
  assert.equal(isCakeday("2024-02-29T01:00:00Z", new Date("2026-03-01T12:00:00Z")), true);
});

test("the export has only the member's own pictures, by address we know", () => {
  const files = exportFiles({ posts: [{ id: 1, parentId: null }, { id: 2, parentId: 1 }] });
  const read = (name) => JSON.parse(files.find((file) => file.name === name).input);
  assert.deepEqual(read("posts.json").map(({ id }) => id), [1]);
  assert.deepEqual(read("replies.json").map(({ id }) => id), [2]);
  assert.deepEqual(exportPictures({ uploads: [{ id: "../../etc", mime: "image/png" }], profile: { id: 5, avatarStatus: "approved" } }),
    [{ path: "/api/avatars/5", name: "images/avatar" }]);
});

test("the upgrade countdown ends on the same day for everybody", () => {
  const deadline = Date.parse("2027-02-01T05:00:00Z") / 1000;
  assert.equal(lastDay(deadline, "en"), "January 31, 2027");
  assert.equal(daysLeft(deadline, deadline * 1000 - 1), 1);
  assert.equal(daysLeft(deadline, deadline * 1000 + DAY), 0);
});

test("the square of a profile picture stays inside it", () => {
  const picture = { x: 10, y: 0, width: 300, height: 200 };
  const [x, y, width, height] = middleSquare(picture);
  assert.deepEqual([x, y, width, height], [60, 0, 200, 200]);
  assert.equal(covers(picture, { x, y, width, height }), true);
  assert.equal(covers(picture, { x: 5, y, width, height }), false);
  assert.equal(canCrop({ size: 5, type: "image/gif" }), false, "a GIF would stop moving");
});

test("settings: links to a panel, and the keys of the tabs", () => {
  assert.equal(anchorFor("Change your password", 1, new Set()), "settings-change-your-password");
  assert.equal(anchorFor("status", 2, new Set(["settings-status"])), "settings-status-2");
  assert.equal(anchorFor("パスワード", 3, new Set()), "settings-section-3");
  assert.deepEqual(["ArrowDown", "ArrowUp", "Home", "End", "a"].map((key) => nextTab(key, 0, 9)), [1, 8, 0, 8, null]);
});

test("signing in: which consent form, why setup is locked, and keys from mail links", () => {
  assert.equal(consentMode("KR", ["KR", "CN"]), "itemized");
  assert.equal(consentMode("CA", ["KR", "CN"]), "combined");
  assert.equal(setupLock({ passwordSecurityConfigured: true, secretConfigured: true }), null);
  assert.equal(setupLock({ passwordSecurityConfigured: true, secretConfigured: false }), "auth.lockedCode");
  assert.equal(keyFromHash(`#token=${"a".repeat(43)}`), "a".repeat(43));
  assert.equal(keyFromHash("#token=<script>"), "");
  assert.deepEqual(readBirth((name) => ({ birthYear: "1990", birthMonth: "5" })[name]), { birthYear: 1990, birthMonth: 5 });
});

test("small things: wall mentions, emoji names, dates", () => {
  assert.equal(withMention("hi", "bob"), "@bob hi");
  assert.equal(withMention("@bob hi", "bob"), "@bob hi");
  assert.equal(withMention("x".repeat(400), "bob").length, 280);
  assert.equal(emojiName(" :Cat: "), "cat");
  const url = "/api/emoji/i/1?v=1";
  assert.deepEqual(readMine([{ id: 1, name: "cat", url, status: "pending" }, { id: 2, name: "dog", url: "https://x.test/", status: "approved" }]),
    [{ id: 1, name: "cat", url, status: "pending" }]);
  assert.equal(longDate("not a date"), "");
});

test("hard-to-read colours get a readable one", async () => {
  // The browser finds the colour library through its import map.
  const hooks = registerHooks({
    resolve: (name, context, next) => next(name.startsWith("/js/vendor/") ? new URL(`../public${name}`, import.meta.url).href : name, context),
  });
  const { PAPER, contrastTrouble, readableOn } = await import("../public/js/members/profile-colours.js");
  hooks.deregister();
  const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  const papers = [...css.matchAll(/--paper: (#[0-9a-f]{6});/g)].map(([, hex]) => hex);
  assert.deepEqual([PAPER.light, PAPER.dark], papers.slice(0, 2));
  assert.equal(contrastTrouble("banner", "#336699"), null);
  assert.equal(contrastTrouble("banner", "nonsense"), null);
  const { better } = contrastTrouble("banner", "#ffff00");
  assert.equal(contrastTrouble("banner", better), null);
  assert.equal(readableOn("#000000", PAPER.light), "#000000");
});
