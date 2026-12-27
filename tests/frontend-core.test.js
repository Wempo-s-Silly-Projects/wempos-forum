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

// The parts of the page scripts that work without a browser. The rest is
// checked in one: tests/e2e/shell.e2e.js.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createKeyReader } from "../public/js/core/keys.js";
import { readMenuLinks, safeMenuHref } from "../public/js/core/menu-links.js";
import { wordsInPath } from "../public/js/core/not-found.js";
import { createRegistry } from "../public/js/core/pages.js";
import { compareCells } from "../public/js/core/polish.js";
import { durationText, fullTime, shortTimeAgo, timeAgo } from "../public/js/core/time.js";
import { errorReport } from "../public/js/core/telemetry.js";
import { readEmoji } from "../public/js/core/emoji.js";
import { importsOf, withPreloads } from "../scripts/preloads.js";

const JS = new URL("../public/js/", import.meta.url);
const AREAS = ["read", "write", "members", "desk", "online", "fun", "text"];

test("every area's modules export exactly the names they list", async () => {
  const areas = await Promise.all(AREAS.map(async (name) => (await import(new URL(`${name}/index.js`, JS))).default));
  createRegistry(areas, { onHookError: assert.fail });
  for (const [load, names] of areas.flatMap(({ modules }) => modules)) {
    const module = await load();
    for (const [list, exported] of [["pages", "PAGES"], ["actions", "ACTIONS"], ["forms", "FORMS"]]) {
      assert.deepEqual(Object.keys(module[exported] ?? {}).sort(), [...names[list] ?? []].sort(), `${load} ${exported}`);
    }
  }
});

test("the registry loads a module once, tries again after a failure and refuses two owners", async () => {
  let loads = 0;
  const load = async () => {
    loads += 1;
    if (loads === 1) throw new Error("offline");
    return { PAGES: { post: () => "the post" } };
  };
  const area = { modules: [[load, { pages: ["post"] }]] };
  const registry = createRegistry([area], { onHookError: assert.fail });
  await assert.rejects(registry.find("pages", "post"), /offline/);
  assert.equal((await registry.find("pages", "post"))(), "the post");
  await registry.find("pages", "post");
  assert.equal(loads, 2);
  assert.equal(await registry.find("pages", "constructor"), null);
  assert.throws(() => createRegistry([area, area], {}), /two modules list pages: post/);
});

test("one area's broken hook doesn't stop the others", async () => {
  const seen = [];
  const areas = [{ onStart() { throw new Error("oops"); } }, { onStart: async () => seen.push("started") }, {}];
  await createRegistry(areas, { onHookError: (hook, error) => seen.push(`${hook}: ${error.message}`) }).tell("onStart");
  assert.deepEqual(seen.sort(), ["onStart: oops", "started"]);
  assert.equal(createRegistry([{ onClick: () => false }, { onClick: () => true }], {}).ask("onClick"), true);
});

test("an error report always fits and never says which page wasn't found", () => {
  const error = Object.assign(new Error("é".repeat(900)), { stack: "é".repeat(5000) });
  const text = errorReport({ page: "not-found", kind: "window-error", error, build: "abc" });
  assert.ok(Buffer.byteLength(text) <= 4000);
  const report = JSON.parse(text);
  assert.deepEqual([report.route, report.kind, report.message.length, report.build], ["home", "window-error", 500, "abc"]);
  assert.equal(JSON.parse(errorReport({ page: "post", kind: "k", error: undefined })).message, "Unknown client exception");
});

test("only our own pages and https addresses become menu links", () => {
  for (const good of ["/top", "https://example.org/a?b=c"]) assert.equal(safeMenuHref(good), good);
  for (const bad of ["//evil.example", "javascript:alert(1)", "http://example.org", "https://", "/a b", "/\\evil.example", "/" + "a".repeat(300), 4, null]) {
    assert.equal(safeMenuHref(bad), null, String(bad));
  }
  assert.deepEqual(readMenuLinks([{ id: "3", label: "rules", href: "/rules" }, { id: 0, label: "x", href: "/" }, { id: 1, label: "", href: "/" }, null]),
    [{ id: 3, label: "rules", href: "/rules" }]);
});

test("community emoji only show pictures from our own address", () => {
  const good = { name: "blob", url: "/api/emoji/i/4?v=1a-b" };
  assert.deepEqual(readEmoji([good, { name: "x", url: good.url }, { name: "blob", url: "https://evil.example/i.png" }, {}, null]), [good]);
  assert.deepEqual(readEmoji("nope"), []);
});

test("shortcuts: one key, two keys in time, and too late", () => {
  const read = createKeyReader({ "g h": 1, "/": 1, "?": 1 });
  assert.equal(read("g", 0), null);
  assert.equal(read("h", 900), "g h");
  read("g", 0);
  assert.equal(read("h", 1100), null);
  read("g", 0);
  assert.equal(read("/", 10), "/");
  assert.equal(read("h", 20), null);
  assert.equal(read("toString", 30), null);
});

test("tables sort numbers by size and words by the alphabet", () => {
  assert.deepEqual(["1,200", "30", "4"].sort(compareCells), ["4", "30", "1,200"]);
  assert.deepEqual(["bob", "Ann"].sort(compareCells), ["Ann", "bob"]);
});

test("times read like people say them", () => {
  const now = Date.UTC(2026, 5, 20, 12);
  const at = { now, locale: "en" };
  const [minute, hour, day] = [60_000, 3_600_000, 86_400_000];
  assert.deepEqual([-minute, 20_000, 59.9 * minute, 23.9 * hour, 6.9 * day].map((ago) => timeAgo(now - ago, at)),
    ["now", "now", "59 minutes ago", "23 hours ago", "6 days ago"]);
  assert.equal(timeAgo(now - 7 * day, at), "Jun 13, 2026");
  assert.equal(shortTimeAgo(now - 5 * minute, at), "5m ago");
  assert.equal(shortTimeAgo(now - 20 * day, at), "3w ago");
  assert.deepEqual([timeAgo("nope", at), shortTimeAgo(null, at), fullTime(undefined, "en")], ["", "", ""]);
  assert.deepEqual([3 * day + 14 * minute, 2 * hour, 59_000, -5, NaN].map((left) => durationText(left, "en")), ["3d 0h 14m", "2h 0m", "0m", "0m", "0m"]);
});

test("a page that isn't there offers the words in its address", () => {
  assert.equal(wordsInPath("/posts/My-cool%20cat.html"), "My cool cat");
  assert.equal(wordsInPath("/%E0%A4%A"), "E0 A4");
  assert.equal(wordsInPath("/c/7"), "");
});

test("the preload list in index.html is up to date", () => {
  const html = readFileSync(new URL("../index.html", JS), "utf8");
  assert.equal(html, withPreloads(html), "run: pnpm preloads");
});

test("page scripts only import files that exist", () => {
  const files = readdirSync(JS, { recursive: true }).filter((name) => name.endsWith(".js") && !name.startsWith("vendor"));
  for (const name of files) {
    for (const target of importsOf(`/js/${name}`, readFileSync(new URL(name, JS), "utf8"))) {
      if (!target.startsWith("/js/vendor/")) assert.ok(files.includes(target.slice("/js/".length)), `${name} imports ${target}`);
    }
  }
});
