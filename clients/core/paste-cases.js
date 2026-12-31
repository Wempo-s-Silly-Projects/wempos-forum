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

// node clients/core/paste-cases.js http://localhost:8787: what the website
// makes of a few pasted pages, into src/paste.cases.json. The apps have to make
// the same of them (paste.rs). It needs a forum on this computer for the
// website's code, jsDelivr for the library that uses, and a browser to read
// HTML with (CHROMIUM: where that is, when it isn't Playwright's own).
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { chromium } from "playwright";

const PAGES = [
  "<p>hi <b>you</b></p>",
  "<b>bold </b>and<i> crooked</i> soup",
  "<p>one</p><p>two<br>three</p>",
  "<h1>big</h1><h3>small <em>one</em></h3><p>text</p>",
  "<ul><li>one</li><li>two</li></ul><p>after</p>",
  "<ol start=\"3\"><li>three</li><li>four</li></ol>",
  "<ul><li>one<ul><li>in it</li><li>too</li></ul></li><li>two</li></ul>",
  "<ul>\n  <li>\n    <p>a paragraph</p>\n  </li>\n  <li><p>another</p><p>and more</p></li>\n</ul>",
  "<ol><li>one<ol><li>in it</li></ol></li></ol>",
  "<blockquote><p>said</p><p>twice</p></blockquote><p>me</p>",
  "<p>see <a href=\"https://moss.example/a (b)\">this page</a>.</p>",
  "<p><a href=\"javascript:alert(1)\">no</a> <a href=\"/posts/3\">yes</a> <a href=\"//x.example\">no</a> <a href=\"mailto:a@b.example\">mail</a></p>",
  "<p><a href=\"https://moss.example\"><b>bold link</b></a></p>",
  "<p><s>gone</s> <del>too</del> <strike>old</strike></p>",
  "<pre><code class=\"language-js\">const a = 1;\n  const b = 2;\n</code></pre>",
  "<p>run <code>pnpm i</code> now</p>",
  "<p><code>a ` b</code></p>",
  "<div>one</div><div>two</div>",
  "<div><div>deep</div> <span>in</span></div>",
  "<p>before</p><hr><p>after</p>",
  "<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>",
  "<p>a picture <img src=\"/x.png\" alt=\"cat\"></p>",
  "<style>p { color: red }</style><script>no()</script><p>only this</p>",
  "<p>  a   lot\n of    space  </p>\n\n<p>b</p>",
  "<p><b></b>empty <i> </i>marks</p>",
  "<p>*not* _this_ [too]</p>",
  "<html><body><!--StartFragment--><p>from a <strong>browser</strong></p><!--EndFragment--></body></html>",
  "<p>one &amp; two &lt;three&gt;&nbsp;four</p>",
  "<p><u>under</u> <sup>up</sup> <kbd>Ctrl</kbd></p>",
  "<p><em><strong>both</strong></em></p>",
  "<ul><li>a <b>bold</b> one<br>on two lines</li></ul>",
];

const LIBRARY = "https://cdn.jsdelivr.net/npm/turndown@7.2.5/lib/turndown.browser.es.js";
const forum = process.argv[2] ?? "http://localhost:8787";
if (new URL(forum).hostname !== "localhost") throw new Error("only ever a forum on this computer");

/** The same file as the website's, checked with the same sum. */
async function library() {
  const start = readFileSync(join(import.meta.dirname, "../../public/index.html"), "utf8");
  if (!start.includes(`"/js/vendor/turndown.js": "${LIBRARY}"`)) throw new Error("the website uses another turndown now: change LIBRARY");
  const sum = start.split(`"${LIBRARY}": "sha384-`)[1].split('"')[0];
  const answer = await globalThis.fetch(LIBRARY);
  const code = Buffer.from(await answer.arrayBuffer());
  if (createHash("sha384").update(code).digest("base64") !== sum) throw new Error(`${LIBRARY} isn't what the website expects`);
  return code;
}

const code = await library();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  await page.route("**", (route) => (new URL(route.request().url()).origin === forum ? route.continue() : route.abort()));
  await page.route("**/js/vendor/turndown.js", (route) => route.fulfill({ contentType: "text/javascript", body: code }));
  await page.goto(`${forum}/robots.txt`);
  const made = await page.evaluate(async (pages) => {
    const { toMarkdown } = await import("/js/write/rich-paste.js");
    return Promise.all(pages.map(async (html) => [html, await toMarkdown(html)]));
  }, PAGES);
  writeFileSync(join(import.meta.dirname, "src/paste.cases.json"), `${JSON.stringify(made, null, 2)}\n`);
  process.stdout.write(`${made.length} pages\n`);
} finally {
  await browser.close();
}
