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

// First-visit budget (page speed 2026-12-26). On a slow phone (4x CPU,
// 1.6 Mbps, 150 ms) the first post used to wait ~4.7 s: ~200 module
// downloads shared the line with the stylesheets, and the post itself needed
// the whole app. Now the post is in the HTML and only the HTML, the CSS and
// two tiny classic scripts stand before the first paint. These checks fail
// when something new lands on that critical path or it grows past budget.
// (Measured with Playwright Chromium + CDP throttling: ~1.1 s home and thread,
// LCP = FCP, CLS ~0.001.)

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import { call, seedPost, seedUser } from "./helpers/seed.ts";
import { threadPath } from "#client/early-fetch.js";
import { carryTyping, holdFirstScreen, resetFirstScreenForTests } from "#client/first-screen.js";

const read = (path: string) => readFileSync(new URL("../public" + path, import.meta.url));
const SHELL = read("/index.html").toString("utf8");
const TEMPLATE = /<template id="boot-modules">[\s\S]*?<\/template>/;
const outside = SHELL.replace(TEMPLATE, "");
const head = outside.slice(0, outside.indexOf("</head>"));

// gzip bytes of everything that blocks the first paint (worker-made
// /emoji.css is ~3 KB and not on disk). Today ~83 KB; budget with headroom.
const CRITICAL_GZIP_BUDGET = 92_000;
const BLOCKING_REQUEST_BUDGET = 7;

function blockingAssets(): string[] {
  const sheets = [...head.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1] ?? "");
  const scripts = [...head.matchAll(/<script src="([^"]+)">/g)].map((m) => m[1] ?? "");
  return [...sheets, ...scripts];
}

test("budget: no module script or module hint can start before the CSS is in", () => {
  assert.ok(TEMPLATE.test(SHELL), "index.html keeps its boot scripts in <template id=\"boot-modules\">");
  assert.doesNotMatch(outside, /<script[^>]*type="module"/, "a module script outside the template");
  assert.doesNotMatch(outside, /rel="modulepreload"/, "a module hint outside the template");
  assert.doesNotMatch(outside, /rel="preload"/, "a preload outside the template");
  const body = outside.slice(outside.indexOf("<body"), outside.indexOf("</body>")).trimEnd();
  assert.ok(body.endsWith('<script src="/js/boot-loader.js"></script>'), "the boot loader is the last thing in <body>");
  const lazyLater = [...(SHELL.match(TEMPLATE)?.[0] ?? "").matchAll(/src="([^"]+)" data-boot="later"/g)].map((m) => m[1]);
  assert.deepEqual(lazyLater.sort(), ["/js/webmcp.js", "/js/who-online.js"], "the non-critical modules wait for load");
});

test("budget: requests and bytes in front of the first paint stay small", () => {
  const blocking = blockingAssets();
  assert.ok(blocking.length <= BLOCKING_REQUEST_BUDGET, `blocking requests: ${blocking.join(", ")}`);
  let bytes = gzipSync(SHELL, { level: 9 }).length;
  for (const path of blocking) {
    if (path === "/emoji.css") continue;
    bytes += gzipSync(read(path), { level: 9 }).length;
  }
  assert.ok(bytes <= CRITICAL_GZIP_BUDGET, `critical path is ${bytes} gzip bytes (budget ${CRITICAL_GZIP_BUDGET})`);
});

test("budget: the served home and thread HTML hold their first post ahead of every script that boots the app", async () => {
  const env = makeEnv({
    ASSETS: makeAssets(() => new Response(SHELL, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } })),
  });
  const author = await seedUser(env.__sqlite, { username: "perfy" });
  const root = seedPost(env.__sqlite, { authorId: author, body: "FIRSTPOSTTXT opening words" });
  seedPost(env.__sqlite, { authorId: author, body: "SECONDPOSTTXT" });
  for (const path of ["/", "/posts/" + root]) {
    const html = await (await call(env, path)).text();
    const firstPost = html.indexOf('<article class="post-card"');
    assert.ok(firstPost > 0, path + " has a first post in its HTML");
    assert.ok(html.indexOf("FIRSTPOSTTXT", firstPost) > firstPost, path + " paints the post's own words");
    assert.ok(firstPost < html.indexOf('<script src="/js/boot-loader.js">'), path);
    assert.doesNotMatch(html.replace(TEMPLATE, ""), /<script[^>]*type="module"|rel="modulepreload"/);
  }
});

test("early reads: a thread page starts the app's own read of exactly the path it asks for", () => {
  assert.equal(threadPath({ pathname: "/posts/42" }), "/api/posts/42");
  assert.equal(threadPath({ pathname: "/posts/007" }), "/api/posts/7", "the router reads Number(id)");
  assert.equal(threadPath({ pathname: "/posts/42/edit" }), null);
  assert.equal(threadPath({ pathname: "/posts/99999999999999999999" }), null);
  assert.equal(threadPath(null), null);
});

// A fake <main> + MutationObserver, enough for holdFirstScreen.
function fakeMain(withFirstScreen: boolean) {
  const nodes: { parentNode: unknown; remove(): void }[] = [];
  const main = {
    childNodes: nodes,
    querySelector: () => (withFirstScreen ? {} : null),
    append(node: { parentNode: unknown; remove(): void }) { node.parentNode = main; nodes.push(node); observers.forEach((o) => o([{ addedNodes: [node] }])); },
  };
  const node = () => { const n = { parentNode: null as unknown, remove() { n.parentNode = null; nodes.splice(nodes.indexOf(n), 1); } }; return n; };
  const observers: ((records: unknown[]) => void)[] = [];
  class Observer { constructor(cb: (records: unknown[]) => void) { observers.push(cb); } observe() {} disconnect() { observers.length = 0; } }
  return { main, node, Observer };
}

type HoldMain = Parameters<typeof holdFirstScreen>[0];
type HoldObserver = NonNullable<Parameters<typeof holdFirstScreen>[1]>;
type CarryNode = Parameters<typeof carryTyping>[0][number];
const asMain = (main: unknown): HoldMain => main as HoldMain;
const asObserver = (observer: unknown): HoldObserver => observer as HoldObserver;

test("first screen hand-over: the server's posts stay until the app's own content goes in, once", () => {
  resetFirstScreenForTests();
  const { main, node, Observer } = fakeMain(true);
  const ssr = node();
  main.append(ssr);
  assert.equal(holdFirstScreen(asMain(main), asObserver(Observer)), true);
  assert.equal(ssr.parentNode, main, "still showing while the app loads");
  const fresh = node();
  main.append(fresh);
  assert.equal(ssr.parentNode, null, "gone in the same step the app's content lands");
  assert.equal(fresh.parentNode, main);
  assert.equal(holdFirstScreen(asMain(main), asObserver(Observer)), false, "only the first render holds");
  resetFirstScreenForTests();
  const plain = fakeMain(false);
  assert.equal(holdFirstScreen(asMain(plain.main), asObserver(plain.Observer)), false);
});

test("first screen hand-over: typed text and the cursor move to the app's form; the app's own values win", () => {
  const field = (id: string, value = "") => ({
    id, value, selectionStart: value.length, selectionEnd: value.length, focused: false, range: [] as unknown[],
    focus() { this.focused = true; }, setSelectionRange(start: number, end: number) { this.range = [start, end]; },
  });
  const panel = (...fields: unknown[]) => ({ querySelectorAll: () => fields }) as unknown as CarryNode;
  const [oldName, oldPass, oldGone] = [field("signin-username", "wem"), field("signin-password", "pw"), field("gone", "x")];
  const [newName, newPass] = [field("signin-username"), field("signin-password", "kept")];
  carryTyping([panel(oldName, oldPass, oldGone), {} as CarryNode], [panel(newName, newPass)], oldName as unknown as Element);
  assert.equal(newName.value, "wem");
  assert.equal(newName.focused, true);
  assert.deepEqual(newName.range, [3, 3]);
  assert.equal(newPass.value, "kept");
  assert.equal(newPass.focused, false);
});
