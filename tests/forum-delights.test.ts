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

// Wave 2026-11-21-7 F2 (thread-author chip) + F3 (read aloud): both
// client-only, built from data the post payload already carries; read aloud
// speaks only through on-device voices and only on an explicit click.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isThreadStarterReply, markThreadStarterReplies, threadStarterId,
} from "#client/thread-starter.js";

import { asFake, countByClass, FakeNode, findByClass, makeFakeDocument } from "./helpers/fake-dom.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const fakeDocument = makeFakeDocument();

// --- F2: thread-author chip ---------------------------------------------------

test("threadStarterId reads the root author id; removed accounts yield null", () => {
  assert.equal(threadStarterId({ author: { id: 7 } }), 7);
  assert.equal(threadStarterId({ author: { id: "12" } }), 12);
  assert.equal(threadStarterId({ author: null }), null);
  assert.equal(threadStarterId({ author: { id: "x" } }), null);
  assert.equal(threadStarterId(null), null);
});

test("isThreadStarterReply matches only replies by the thread starter", () => {
  assert.equal(isThreadStarterReply({ author: { id: 7 }, parent: { id: 1 } }, 7), true);
  assert.equal(isThreadStarterReply({ author: { id: 8 }, parent: { id: 1 } }, 7), false);
  assert.equal(isThreadStarterReply({ author: null, parent: { id: 1 } }, 7), false);
  assert.equal(isThreadStarterReply({ author: { id: 7 }, parent: { id: 1 } }, null), false);
});

test("markThreadStarterReplies chips the starter's replies once, with a hover hint", () => {
  const rows = new Map([["2", new FakeNode("div")], ["3", new FakeNode("div")]]);
  const container = {
    querySelector: (selector: string) => rows.get(/data-post-id="(\d+)"/.exec(selector)?.[1] ?? "") ?? null,
  };
  const replies = [
    { id: 2, author: { id: 7 }, parent: { id: 1 } },
    { id: 3, author: { id: 9 }, parent: { id: 1 } },
  ];
  markThreadStarterReplies(fakeDocument, container, replies, 7);
  markThreadStarterReplies(fakeDocument, container, replies, 7);
  assert.equal(countByClass(asFake(rows.get("2")), "role-badge-op"), 1, "chipped exactly once");
  assert.equal(countByClass(asFake(rows.get("3")), "role-badge-op"), 0);
  const chip = findByClass(asFake(rows.get("2")), "role-badge-op");
  assert.ok(chip);
  assert.ok(chip.textContent.length > 0);
  assert.ok(chip.getAttribute("title"));
  // A missing container or starter is a harmless no-op.
  markThreadStarterReplies(fakeDocument, null, replies, 7);
  markThreadStarterReplies(fakeDocument, container, replies, null);
});

test("post.js chips the starter's replies on first paint, older pages, and sub-replies", () => {
  const source = read("public/js/routes/post.js");
  assert.match(source, /from "\.\.\/thread-starter\.js"/);
  assert.equal((source.match(/markThreadStarterReplies\(/g) || []).length, 2);
  // Older replies, and new ones that arrive live, go through the shared helper.
  assert.match(source, /finishReplyCards\(document, replyList, olderCards/);
  assert.match(read("public/js/reply-cards.js"), /markThreadStarterReplies\(document, list, replies/);
  assert.match(source, /dataset\.starterId/);
  assert.match(read("public/styles.css"), /\.role-badge-op\b/);
});

// --- F3: read aloud was retired 2026-12-15 (auto-translated posts replaced it) ---

test("read aloud is gone: no module, no card control, no navigation stop", () => {
  assert.throws(() => read("public/js/read-aloud.js"));
  assert.doesNotMatch(read("public/js/render.js"), /read-aloud|createReadAloud/);
  assert.doesNotMatch(read("public/js/app.js"), /read-aloud|stopReadAloud/);
  assert.doesNotMatch(read("public/styles.css"), /\.read-aloud/);
});
