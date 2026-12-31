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
import assert from "node:assert/strict";
import { test } from "node:test";
import { scrubEmails, scrubPost, EMAIL_GONE, VisitorView } from "../public/js/import-readers/pages/private.js";

test("addresses go, however they're spelled", () => {
  for (const spelled of [
    "joe.b+x@mail.example.com", "joe (at) example (dot) com", "joe [at] example [dot] co [dot] uk", "joe at example dot com",
    "joe AT gmail.com", "joe{at}example.com", "joe\uff20example.com", "joe@\u200bexample.com", "joe **@** example.com",
    "**joe**@example.com", "joe%40example.com", "joe_at_example_dot_com", "joe @ example.com", "joe(at)web.de",
    "joe[a]example.com", "joe @ hotmail dot com", "mailto:joe@example.com?subject=hi",
  ]) {
    const { text, count } = scrubEmails(`write to ${spelled} please`);
    assert.equal(count, 1, spelled);
    assert.ok(text.includes(EMAIL_GONE) && !/joe|gmail|hotmail|web\.de/i.test(text), `${spelled} -> ${text}`);
  }
});

test("words that only look like an address stay", () => {
  for (const fine of [
    "look at example.com for it", "we were at school. it was fun", "@joe thanks", "arrive at 10.30", "3 apples @ 2.50 each",
    "he laughed at google.com", "version 1.2 at build.5", "me @ work. in the evening", "(at) last",
  ]) assert.deepEqual(scrubEmails(fine), { text: fine, count: 0 });
});

test("links to an address lose the link, Cloudflare's scrambled ones too", () => {
  const { text } = scrubPost("[write me](mailto:joe@example.com) [x](https://a.example/cdn-cgi/l/email-protection#abcd) https://a.example/cdn-cgi/l/email-protection#ffee");
  assert.equal(text, `write me x ${EMAIL_GONE}`);
});

test("only what a visitor read is open; a member's save alone waits for the owner", () => {
  const view = new VisitorView();
  assert.equal(view.board("1"), null);
  view.read("1", "10", 100);
  assert.equal(view.board("1"), true);
  assert.equal(view.topic("11", "1"), true);
  assert.equal(view.topic("20", "2"), null);
});

test("the newest visitor's page wins, and a tie closes", () => {
  const view = new VisitorView();
  view.read("1", "10", 100);
  view.refused("board", "1", 100);
  assert.equal(view.board("1"), false);
  view.read("1", "10", 200);
  assert.equal(view.board("1"), true);
  view.refused("topic", "10", 300);
  assert.equal(view.topic("10", "1"), false);
  assert.equal(view.topic("12", "1"), true);
});

test("the owner's word settles a board, both ways", () => {
  const view = new VisitorView({ openBoards: ["1"], closedBoards: ["2"] });
  view.read("2", "20", 100);
  assert.equal(view.topic("10", "1"), true);
  assert.equal(view.topic("20", "2"), false);
});
