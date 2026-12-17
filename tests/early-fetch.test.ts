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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Site health 2026-12-16: early-fetch.js starts the boot reads while app.js's
// module graph is still arriving, and hands each answer out exactly once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bootPaths, startEarly, takeEarly } from "../public/js/early-fetch.js";

test("boot paths: strings, setup status, build stamp and session", () => {
  assert.deepEqual(bootPaths({ search: "" }, null),
    ["/locales/en.json", "/api/setup/status", "/api/version", "/api/session"]);
});

test("a stored non-English locale is fetched early too; junk and 'en' are not", () => {
  assert.ok(bootPaths({ search: "" }, "pt-BR").includes("/locales/pt-BR.json"));
  assert.equal(bootPaths({ search: "" }, "en").filter((p) => p.startsWith("/locales/")).length, 1);
  assert.equal(bootPaths({ search: "" }, "../../api/x").filter((p) => p.startsWith("/locales/")).length, 1);
});

test("a sign-in ticket (?wt=) leaves the session read to the normal path", () => {
  assert.ok(!bootPaths({ search: "?wt=abc" }, null).includes("/api/session"));
});

test("each early answer is handed out once; later reads fetch as usual", async () => {
  const calls = [];
  startEarly(["/early/a"], (path) => { calls.push(path); return Promise.resolve({ path }); });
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

test("index.html loads early-fetch.js before app.js, and the module imports nothing", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const early = html.indexOf('<script type="module" src="/js/early-fetch.js">');
  assert.ok(early > 0 && early < html.indexOf('<script type="module" src="/js/app.js">'));
  const source = readFileSync(new URL("../public/js/early-fetch.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /^\s*import\s/m);
});

test("api() and the string loader both take the early answer first", () => {
  const api = readFileSync(new URL("../public/js/api.js", import.meta.url), "utf8");
  const i18n = readFileSync(new URL("../public/js/i18n.js", import.meta.url), "utf8");
  assert.match(api, /takeEarly\(path\)/);
  assert.match(i18n, /takeEarly\(path\)/);
});
