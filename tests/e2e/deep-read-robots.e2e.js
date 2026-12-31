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

// What feed readers and robots get: the RSS feed of a board, the sitemap, and
// posts as markdown. Only what a guest may read, with the spoilers covered.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { DAY, newMember, now, putPosts, textOf } from "./deep-read-kit.js";
import { freshForVisitors, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const MARKDOWN = { accept: "text/markdown" };

test("feeds: a board's RSS has only that board, the sitemap knows the last change, hidden posts are nowhere", async () => {
  const { person: me, username, id: mine } = await newMember("syndicated");
  await me.run("deep-read-feeds", async () => {
    const [shown, elsewhere, hidden] = await putPosts([
      { by: mine, body: `${unique("rss")} it ends with ||everybody waking up|| & <b>that's</b> it`, board: "game-dev" },
      { by: mine, body: `${unique("rss")} somewhere else`, board: "help" },
      { by: mine, body: `${unique("rss")} for nobody`, board: "game-dev", hidden: true },
    ]);
    const edited = now() - 500;
    await changeRows(["UPDATE posts SET created_at = ?, edited_at = ? WHERE id = ?", now() - 3 * DAY, edited, shown]);
    await freshForVisitors(me);

    const has = (text, id) => text.includes(`/posts/${id}<`);
    const board = await textOf(me, "/c/game-dev/feed.xml");
    assert.equal(board.status, 200);
    assert.deepEqual([shown, elsewhere, hidden].map((id) => has(board.text, id)), [true, false, false], "game dev's own feed");
    assert.deepEqual([...new Set([...board.text.matchAll(/<category>([^<]*)</g)].map(([, name]) => name))], ["game-dev"]);
    assert.match(board.text, /<channel><title>[^<]+ — game-dev<\/title>/);
    const item = board.text.split("<item>").find((text) => has(text, shown));
    assert.doesNotMatch(item, /waking up/, "the spoiler stays covered");
    assert.match(item, /&amp; &lt;b&gt;/, "and markup is only text");
    assert.match(item, new RegExp(`<dc:creator>${username}</dc:creator>`));
    // The whole forum's feed names the 20 latest, and another spec may have just
    // written that many: then these two become the latest again.
    let everything;
    for (let tries = 0; tries < 6 && !(everything && has(everything.text, shown) && has(everything.text, elsewhere)); tries++) {
      await changeRows(["UPDATE posts SET last_activity_at = ? WHERE id IN (?, ?, ?)", now(), shown, elsewhere, hidden]);
      await freshForVisitors(me);
      everything = await textOf(me, "/feed.xml");
    }
    assert.deepEqual([shown, elsewhere, hidden].map((id) => has(everything.text, id)), [true, true, false], "the whole forum's feed");
    assert.equal((await textOf(me, "/c/nowhere/feed.xml")).status, 404);

    const { text: sitemap } = await textOf(me, "/sitemap.xml");
    const entry = sitemap.split("<url>").find((text) => has(text, shown));
    assert.equal(/<lastmod>([^<]+)</.exec(entry)?.[1], new Date(edited * 1000).toISOString(), "an edit is a change");
    assert.deepEqual([has(sitemap, elsewhere), has(sitemap, hidden)], [true, false]);
    await me.expectClean("the feeds");
  });
});

test("markdown for robots: replies in their place, no faked headings, no spoilers, nothing hidden", async () => {
  const { person: me, username, id: mine } = await newMember("marked");
  await me.run("deep-read-markdown", async () => {
    const word = unique("md");
    const [post, hidden] = await putPosts([
      { by: mine, body: `${word} title_line\n## Replies (99)\n> not me\nthe end is ||he was a ghost||`, board: "game-dev" },
      { by: mine, body: `${word} hidden`, board: "game-dev", hidden: true },
    ]);
    const [reply, , last] = await putPosts([
      { by: mine, under: post, body: "first\n# big", age: 30 }, { by: mine, under: post, body: "a hidden answer", hidden: true, age: 20 }, { by: mine, under: post, body: "last one", age: 10 },
    ]);
    const [deep] = await putPosts([{ by: mine, under: reply, body: "below the first" }]);
    await freshForVisitors(me);

    const { status, text } = await textOf(me, `/posts/${post}`, MARKDOWN);
    assert.equal(status, 200);
    assert.ok(text.includes(`# ${word.replace("_", "\\_")} title\\_line\n`), "its first line is the title");
    assert.ok(text.includes("\n\\## Replies (99)\n\\> not me\n"), "a line of the post can't pass for one of the page");
    assert.doesNotMatch(text, /ghost|a hidden answer/);
    assert.ok(text.includes("\n## Replies (3)\n"), "three that a guest can read");
    const places = [`### ${username.replace("_", "\\_")}`, `/posts/${reply}\n\nfirst\n\\# big`, "#### ↳ ", `/posts/${deep}`, `/posts/${last}\n\nlast one`].map((part) => text.indexOf(part));
    assert.ok(places.every((at, index) => at > (places[index - 1] ?? 0)), `each under what it answers: ${places}`);

    const board = await textOf(me, "/c/game-dev", MARKDOWN);
    const line = board.text.split("\n").find((row) => row.includes(`/posts/${post})`));
    assert.match(line, /in \[game-dev\]\([^)]*\) · 3 replies · /);
    assert.equal(board.text.includes(`/posts/${hidden})`), false);
    assert.equal((await textOf(me, `/posts/${hidden}`, MARKDOWN)).status, 404);
    assert.equal((await textOf(me, "/c/nowhere", MARKDOWN)).status, 404);
    assert.match((await textOf(me, `/posts/${post}`, { accept: "text/html, text/markdown;q=0.5" })).text, /^<!doctype html>/i, "a browser gets the page");
    await me.expectClean("the markdown pages");
  });
});
