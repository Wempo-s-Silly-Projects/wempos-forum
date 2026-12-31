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

// The parts of the reading pages that work without a browser. The rest is
// checked in one: tests/e2e/read.e2e.js.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { slowTime } from "../public/js/core/time.js";
import { afterPick, reactionRows, reminderTime } from "../public/js/read/card-extras.js";
import { isLongEnough, languageFrom, proseOf } from "../public/js/read/lang-detect.js";
import { missingReplies, soonest } from "../public/js/read/live-replies.js";
import { heatLevel } from "../public/js/read/post-card.js";
import { fullSearchAddress, highlightParts, highlightTerms, searchAddress } from "../public/js/read/search-address.js";
import { mastodonHost, shareTargets, shareTitle } from "../public/js/read/share.js";
import { askedPost, postNumbers, postsNamed } from "../public/js/read/take-it-down.js";
import { byVotes, isSlug, slugFor } from "../public/js/read/thread-extras.js";
import { fieldTime } from "../public/js/read/thread-staff.js";
import { addSeen, matches, peopleIn, readSoFar, topReply } from "../public/js/read/thread-tools.js";

test("search addresses keep the words and drop what's the usual", () => {
  assert.equal(searchAddress("cats & dogs", { since: "week", sort: "nonsense" }), "/?q=cats+%26+dogs&since=week");
  assert.equal(fullSearchAddress("cats"), "/search?q=cats");
});

test("found words are marked, whatever their case, and nothing gets lost", () => {
  assert.deepEqual(highlightParts("A cat, a CAT", "cat"), [
    { text: "A ", hit: false }, { text: "cat", hit: true }, { text: ", a ", hit: false }, { text: "CAT", hit: true }]);
  assert.deepEqual(highlightParts("\u0130stanbul", "stan"), [{ text: "\u0130stanbul", hit: false }]);
  assert.deepEqual(highlightParts("", "x"), []);
  const parts = highlightTerms("red fish blue fish", ["fish", "red"]);
  assert.equal(parts.map(({ text }) => text).join(""), "red fish blue fish");
  assert.deepEqual(parts.filter(({ hit }) => hit).map(({ text }) => text), ["red", "fish", "fish"]);
});

test("sharing: only a real Mastodon server, and spoilers stay covered", () => {
  assert.equal(mastodonHost(" https://Mastodon.Social/ "), "mastodon.social");
  for (const bad of ["", null, "localhost", "a.example/path", "me@a.example", "a.example:443", "a.example:0", "javascript:alert(1)", "a.example?x=1"]) {
    assert.equal(mastodonHost(bad), "", String(bad));
  }
  assert.deepEqual(shareTargets("https://f.example/posts/1", "hi", "").map(([name]) => name), ["X", "Bluesky", "Reddit"]);
  assert.equal(new URL(shareTargets("https://f.example/posts/1", "a & b", "m.example")[3][1]).searchParams.get("text"), "a & b https://f.example/posts/1");
  const title = shareTitle("\n\nthe killer is ||the butler||\nmore");
  assert.ok(title.startsWith("the killer is") && !title.includes("butler") && !title.includes("more"), title);
});

test("the filter needs every word and doesn't give a spoiler away", () => {
  assert.equal(matches("Big Red Dog", "dog big"), true);
  assert.equal(matches("Big Red Dog", "dog cat"), false);
  assert.equal(matches("it was ||the butler||", "butler"), false);
  assert.equal(matches("anything", "  "), true);
});

test("the top reply needs two likes, and the first of equals wins", () => {
  assert.equal(topReply([{ id: 1, likeCount: 1 }, { id: 2 }]), null);
  assert.equal(topReply([{ id: 1, likeCount: 2 }, { id: 2, likeCount: 5 }, { id: 3, likeCount: 5 }]).id, 2);
  assert.equal(peopleIn([{ author: { username: "Bo" } }, { author: { username: "bo" } }, { author: null }]), 1);
});

test("seen replies only go up, and old posts are forgotten after 300", () => {
  assert.deepEqual(addSeen({ 4: { id: 90, at: 1 } }, 4, 0, 7), { 4: { id: 90, at: 7 } });
  const many = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [index + 1, { id: 1, at: index }]));
  const next = addSeen(many, 999, 5, 1000);
  assert.equal(Object.keys(next).length, 300);
  assert.ok(!(1 in next) && next[999].id === 5);
});

test("the reading line knows the start, the end and a page that fits", () => {
  assert.equal(readSoFar({ top: 100, height: 2000 }, 1000), 0);
  assert.equal(readSoFar({ top: -500, height: 2000 }, 1000), 50);
  assert.equal(readSoFar({ top: -5000, height: 2000 }, 1000), 100);
  assert.equal(readSoFar({ top: 0, height: 500 }, 1000), null);
});

test("new replies: not twice, and none from before what's loaded", () => {
  const fresh = [{ id: 1 }, { id: 5 }, { id: 9 }];
  assert.deepEqual(missingReplies(fresh, [5, 6], true), [{ id: 9 }]);
  assert.deepEqual(missingReplies(fresh, [5, 6], false), [{ id: 1 }, { id: 9 }]);
  assert.deepEqual(missingReplies(fresh, [], true), fresh);
});

test("one timer: the soonest wins and it runs once", () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let runs = 0;
  const later = soonest(() => { runs += 1; });
  later(1000);
  later(100);
  later(500);
  mock.timers.tick(100);
  assert.equal(runs, 1);
  mock.timers.tick(2000);
  assert.equal(runs, 1);
  later(10);
  mock.timers.tick(10);
  assert.equal(runs, 2);
  mock.timers.reset();
});

test("emoji reactions: one each, the same again takes it back, a retired one stays until it's empty", () => {
  const rows = reactionRows(["a", "b"], [{ emoji: "a", count: 2, mine: true }, { emoji: "old", count: 1 }]);
  assert.deepEqual(rows.map(({ emoji, count, frozen }) => [emoji, count, frozen]), [["a", 2, false], ["b", 0, false], ["old", 1, true]]);
  assert.deepEqual(afterPick(rows, "b").map(({ count, mine }) => [count, mine]), [[1, false], [1, true], [1, false]]);
  assert.deepEqual(afterPick(rows, "a").map(({ count, mine }) => [count, mine]), [[1, false], [0, false], [1, false]]);
  // Counts the server keeps back don't turn into zeros.
  assert.ok(reactionRows(["a"], [{ emoji: "a" }]).every(({ hidden }) => hidden));
});

test("reminders: in three hours, or at nine", () => {
  const now = new Date(2026, 5, 20, 22, 30).getTime();
  assert.equal(reminderTime("later", now) * 1000, now + 3 * 3_600_000);
  assert.equal(reminderTime("tomorrow", now) * 1000, new Date(2026, 5, 21, 9).getTime());
  assert.equal(reminderTime("nextWeek", now) * 1000, new Date(2026, 5, 27, 9).getTime());
});

test("most votes first, and what has none keeps its order at the end", () => {
  assert.deepEqual(byVotes([{ n: 1 }, { n: 2, s: 1 }, { n: 3 }, { n: 4, s: 7 }], ({ s }) => s).map(({ n }) => n), [4, 2, 1, 3]);
});

test("a published page's address", () => {
  const slug = slugFor("Hello, big World!");
  assert.ok(isSlug(slug), slug);
  for (const bad of ["", "-a-", "a b", "../x", "A".repeat(500)]) assert.equal(isSlug(bad), false, bad);
});

test("taking down: posts by address, by number, and from the link", () => {
  assert.deepEqual(postsNamed("https://f.example/posts/12 and /posts/12#reply-3, /posts/9"), [12, 3, 9]);
  assert.deepEqual(postNumbers("4, 4 x -1 0 1.5\n8"), [4, 8]);
  assert.equal(askedPost("?post=7", "https://f.example"), "https://f.example/posts/7");
  assert.equal(askedPost("?post=7%22x", "https://f.example"), "");
});

test("a count gets warmer from the owner's numbers, and 0 is off", () => {
  assert.deepEqual([4, 5, 25, 90].map((likes) => heatLevel(likes, [5, 20, 0])), ["", "low", "medium", "medium"]);
  assert.equal(heatLevel(undefined, [5, 20, 50]), "");
});

test("times for staff", () => {
  assert.equal(slowTime(300, "en"), "5 minutes");
  assert.equal(slowTime(90, "en"), "90 seconds");
  assert.equal(fieldTime(new Date(2026, 0, 2, 3, 4)), "2026-01-02T03:04");
});

test("a language is only named when there's enough text without code and links", () => {
  assert.equal(proseOf("hi @bo `code` [here](https://a.example) **now** https://b.example/x"), "hi here now");
  assert.equal(isLongEnough("short"), false);
  const franc = { data: { Latin: { eng: " th|the|he |and", spa: " de|de |os | la" } }, expressions: { Latin: /[A-Za-z]/g, Hangul: /[\uAC00-\uD7AF]/g } };
  assert.equal(languageFrom("the cat and the dog and the bird and the mouse and the fish", franc), "en");
  assert.equal(languageFrom("```\nthe cat and the dog and the bird and the mouse and the fish\n```", franc), null);
});
