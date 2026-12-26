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

// Site health 2026-12-16: early-fetch.js starts the boot reads while app.js's
// module graph is still arriving, and hands each answer out exactly once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EARLY_TTL_MS, bootPaths, homeFeedPath, startEarly, takeEarly } from "#client/early-fetch.js";

test("boot paths: strings, setup status, build stamp and session", () => {
  assert.deepEqual(bootPaths({ search: "" }, null),
    ["/locales/en.json", "/api/setup/status", "/api/version", "/api/session"]);
});

test("a stored non-English locale is fetched early too; junk and 'en' are not", () => {
  assert.ok(bootPaths({ search: "" }, "pt-BR").includes("/locales/pt-BR.json"));
  assert.ok(!bootPaths({ search: "" }, null, true).includes("/api/version"), "the worker already vouches for this build");
  assert.equal(bootPaths({ search: "" }, "en").filter((p) => p.startsWith("/locales/")).length, 1);
  assert.equal(bootPaths({ search: "" }, "../../api/x").filter((p) => p.startsWith("/locales/")).length, 1);
});

test("a sign-in ticket (?wt=) leaves the session read to the normal path", () => {
  assert.ok(!bootPaths({ search: "?wt=abc" }, null).includes("/api/session"));
});

test("each early answer is handed out once; later reads fetch as usual", async () => {
  const calls: string[] = [];
  // A stand-in answer: the test only checks which object comes back.
  startEarly(["/early/a"], (path) => { calls.push(path); return Promise.resolve({ path } as unknown as Response); });
  startEarly(["/early/a"], () => assert.fail("a path already started is not fetched twice"));
  assert.deepEqual(await takeEarly("/early/a"), { path: "/early/a" });
  assert.equal(takeEarly("/early/a"), null);
  assert.equal(takeEarly("/early/never-started"), null);
  assert.deepEqual(calls, ["/early/a"]);
});

test("a failed early read resolves to null so the caller fetches itself", async () => {
  startEarly(["/early/fail"], () => Promise.reject(new Error("offline")));
  assert.equal(await takeEarly("/early/fail"), null);
});

test("index.html starts early-fetch.js async, first of the boot scripts and before app.js, and the module imports nothing", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  // Page speed 2026-12-26: the boot reads used to start above the stylesheets
  // (site health 2026-12-17), but on a slow phone their ~45 KB of strings
  // shared the line with the CSS and held back the first paint. They now
  // start first among the boot scripts, once the CSS is in (js/boot-loader.js),
  // still ahead of app.js; the first screen's own read rides the HTML.
  const template = html.indexOf('<template id="boot-modules">');
  const early = html.indexOf('<script type="module" async src="/js/early-fetch.js">');
  assert.ok(template > 0 && early > template && early < html.indexOf('<script type="module" src="/js/app.js">'));
  assert.ok(early > html.lastIndexOf('<link rel="stylesheet"'), "no script competes with the stylesheets");
  const polyfill = html.indexOf('<script src="/js/polyfill-loader.js">');
  assert.ok(polyfill > 0 && polyfill < html.indexOf('<link rel="stylesheet"'),
    "the classic polyfill gate sits above the stylesheets, so it never waits on CSS");
  const source = readFileSync(new URL("../public/js/early-fetch.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);
});

test("api() and the string loader both take the early answer first", () => {
  const api = readFileSync(new URL("../public/js/api.js", import.meta.url), "utf8");
  const i18n = readFileSync(new URL("../public/js/i18n.js", import.meta.url), "utf8");
  assert.match(api, /takeEarly\(path\)/);
  assert.match(i18n, /takeEarly\(path\)/);
});

const docWith = (modulesOn: string) => ({
  querySelector: () => ({ getAttribute: () => modulesOn }),
});

test("home feed: only a plain home page starts the exact read renderHomeRoute will ask for", () => {
  const home = (search: string) => homeFeedPath({ pathname: "/", search }, docWith(""));
  assert.equal(home(""), "/api/posts");
  assert.equal(home("?view=new"), "/api/posts?sort=new");
  assert.equal(home("?view=latest"), "/api/posts");
  assert.equal(home("?view=junk"), "/api/posts");
  assert.equal(home("?q=cats"), null);
  assert.equal(home("?settings"), null);
  assert.equal(home("?wt=abc"), null);
  assert.equal(homeFeedPath({ pathname: "/c/general", search: "" }, docWith("")), null);
  assert.equal(homeFeedPath({ pathname: "/", search: "" }, null), "/api/posts");
});

test("home feed: with the top-menu module on, a bare / is left to the app (default_homepage picks the view)", () => {
  assert.equal(homeFeedPath({ pathname: "/", search: "" }, docWith("wiki, top-menu")), null);
  assert.equal(homeFeedPath({ pathname: "/", search: "?view=new" }, docWith("top-menu")), "/api/posts?sort=new");
});

test("an early answer nobody took within the TTL is dropped", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  startEarly(["/early/old"], () => Promise.resolve({} as unknown as Response));
  t.mock.timers.tick(EARLY_TTL_MS + 1);
  assert.equal(takeEarly("/early/old"), null);
});
