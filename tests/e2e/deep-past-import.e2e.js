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

// What the page makes of an old MyBB forum, before anything goes up: what
// that forum hid from visitors stays behind, and what it showed doesn't.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { answerOf, onAPage } from "./deep-page1-kit.js";
import { ROOT } from "./server.js";

after(closeBrowser);

const MYBB = "/js/import-readers/mybb.js";

test("old HTML: only what a browser showed of it comes over", () => onAPage("past-import-html", async (page) => {
  const shows = async (html, want, why) => {
    const { text } = await answerOf(page, MYBB, "convertMybbText", html, { html: true });
    assert.equal(text.replace(/\s+/g, " ").trim(), want, why ?? html);
  };
  await shows("one<!-->two<!-- three -->", "onetwo", "the shortest comment ends at once");
  await shows('<p style="display:none">staff only<div>for everyone</div>', "for everyone", "a hidden paragraph ends where a block starts");
  await shows('a<span class="d-none">staff only</span><b hidden>staff only</b><i popover>staff only</i>z', "az");
  await shows("<video><source src=a.mp4>your browser is old</video>end", "end", "words for browsers that can't");
  await shows('<a href="https://a.example/x">https://a.example/x</a>', "https://a.example/x", "a link that is its own text is written once");
  await shows('<a href="https://a.example/x">there</a>', "[there](https://a.example/x)");
}));

test("old codes: what's in a code box stays as typed, and add-ons that hide keep hiding", () => onAPage("past-import-codes", async (page) => {
  const read = async (text) => (await answerOf(page, MYBB, "convertMybbText", text, {})).text;
  assert.match(await read("[code][b]typed[/b] [hide]typed too[/hide][/code]"), /\[b\]typed\[\/b\] \[hide\]typed too\[\/hide\]/);
  for (const name of ["hide", "likehide", "showtogroups", "login2see"]) {
    const text = await read(`before [${name}]staff only[/${name}] after`);
    assert.doesNotMatch(text, /staff only/, name);
    assert.match(text, /before.*after/s, name);
  }
}));

test("a whole backup: closed boards close their topics, a file nobody could see isn't named as a picture, old addresses first", () => onAPage("past-import-backup", async (page) => {
  const backup = (await readFile(join(ROOT, "tests", "fixtures", "import-mybb", "mybb18-phpmyadmin.sql"), "utf8"))
    .replace("`password`) VALUES\n(1, 'General", "`password`, `open`) VALUES\n(1, 'General")
    .replace(/^(\((\d), '(?:General|Chit|News|Our).*'')\)/gm, (_, row, id) => `${row}, ${id === "3" ? 0 : 1})`)
    .replace("  `password` varchar(50) NOT NULL DEFAULT ''\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;\n\nINSERT INTO `mybb_forums`",
      "  `password` varchar(50) NOT NULL DEFAULT '',\n  `open` tinyint(1) NOT NULL DEFAULT 1\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;\n\nINSERT INTO `mybb_forums`");
  const { posts, missing } = await page.evaluate(async (sql) => {
    const { readMybb } = await import("/js/import-readers/mybb.js");
    const all = { posts: [], missing: [] };
    for await (const batch of readMybb(async function* read() { yield sql; }, { oldSiteUrl: "https://old.example" })) {
      all.posts.push(...batch.posts);
      all.missing.push(...batch.missing);
    }
    return all;
  }, backup);
  const byId = new Map(posts.map((post) => [post.sourceId, post]));
  assert.deepEqual([byId.get("1").locked, byId.get("4").locked], [true, true], "one was closed itself, the other's board is");
  assert.equal(byId.get("1").oldPaths[0], "/showthread.php?tid=1", "the address the owner opens to compare works on every MyBB");
  assert.equal(JSON.stringify(posts).includes("aid=3"), false, "a file that wasn't approved");
  assert.ok(missing.some(({ sourceId, detail }) => sourceId === "2" && /^secret\.jpg \(/.test(detail)), "it's on the list of what stayed behind");
}));
