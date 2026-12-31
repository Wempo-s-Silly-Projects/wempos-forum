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
import test from "node:test";

import { ENGINES } from "../public/js/import-readers/pages/engines/index.js";
import { parseHtml } from "../public/js/import-readers/pages/html-tree.js";

/** Pages made to keep a reader busy for minutes: 200 KB of one piece, never closed. */
const PIECES = {
  posts: '<div class="post" id="post_1">',
  tables: "<table><tr><td>",
  links: '<a href="viewtopic.php?t=1&topic=1&tid=1">',
  quotes: "<blockquote><cite>",
  spans: '<span class="x y z">a',
  lists: "<ul><li>",
  dates: "2018-01-02 10:11 ",
  comments: '</div><li id="Comment_2" class="Item"><a href="/discussion/1/a"><div class="Message">',
  embeds: '<blockquote rel="a"><div data-embedjson="{&quot;embedType&quot;:&quot;quote&quot;,&quot;body&quot;:&quot;a&quot;}">',
  scripts: "<script>window['vanillaInitialLayout'] = {\"a\":[{</script>",
};
const PAGES = {
  phpbb: ["viewtopic.php?t=1", '<body id="phpbb" class="viewtopic"><div id="page-body">'],
  smf: ["index.php?topic=1.0", '<script>var smf_scripturl="x"</script><div id="forumposts">'],
  vbulletin: ["showthread.php?t=1", '<meta name="generator" content="vBulletin 3.8"><div id="posts">'],
  invision: ["index.php?showtopic=1", '<body id="ipboard_body"><div class="ipsLayout">'],
  xenforo: ["threads/a.1/", '<html id="XF" data-template="thread_view"><body>'],
  mybb: ["showthread.php?tid=1", '<div id="posts">'],
  vanilla: ["discussion/1/a", '<body id="vanilla_discussion_index" class="Vanilla"><ul class="MessageList"><li id="Comment_1" class="Item"><div class="Message">'],
};

for (const reader of ENGINES) {
  const engine = reader.id;
  test(`${engine}: a page made to stall the reader is over in seconds`, () => {
    const [path, start] = PAGES[engine];
    for (const [name, piece] of Object.entries(PIECES)) {
      const html = start + piece.repeat(200_000 / piece.length);
      const before = process.cpuUsage();
      const page = { url: `https://old.example/${path}`, html, at: 1_500_000_000, tree: parseHtml(html) };
      reader.detect(page);
      reader.read(page);
      const { user, system } = process.cpuUsage(before);
      assert.ok(user + system < 3_000_000, `${name} took ${Math.round((user + system) / 1000)} ms`);
    }
  });
}
