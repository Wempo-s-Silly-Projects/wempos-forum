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

// The service worker's precache list (perf wave 2026-12). public/sw.js only
// serves a build once EVERY file in public/sw-manifest.json is cached, so the
// list must match the files that really ship: a module missing from it would
// leave pages to the network, a stale entry would fail every install.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { MANIFEST_PATH, buildManifest, cdnPreloads, manifestText } from "../scripts/sw-manifest.ts";
import { SELF_HOSTED_VENDOR } from "#client/vendor-cdn.js";

const PUBLIC = new URL("../public/", import.meta.url).pathname;
const committed = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as ReturnType<typeof buildManifest>;

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  return statSync(full).isDirectory() ? walk(full) : [full];
});

test("public/sw-manifest.json is fresh (run `pnpm build:client` after adding or removing a file)", () => {
  assert.equal(readFileSync(MANIFEST_PATH, "utf8"), manifestText(buildManifest()));
});

test("every shipped module is precached, and every listed file exists", () => {
  const modules = walk(join(PUBLIC, "js"))
    .map((full) => relative(PUBLIC, full).split(sep).join("/"))
    .filter((path) => !path.endsWith(".bin")) // the archives themselves (scripts/app-pack.ts)
    .filter((path) => !path.startsWith("js/vendor/") || SELF_HOSTED_VENDOR.includes(path.slice("js/vendor/".length)))
    .map((path) => "/" + path);
  const listed = new Set(committed.build);
  assert.deepEqual(modules.filter((path) => !listed.has(path)), []);
  for (const path of [...committed.build, ...committed.locales]) assert.ok(existsSync(join(PUBLIC, path)), path);
  for (const path of ["/js/app.js", "/js/offline-reader.js", "/js/offline-store.js", "/styles.css", "/responsive.css", "/offline.html"]) {
    assert.ok(listed.has(path), path);
  }
  assert.ok(committed.locales.includes("/locales/en.json"));
  assert.equal(committed.build.filter((path) => path.startsWith("/locales/")).length, 0, "locales are chosen per visitor, not all");
});

test("the git-ignored CDN test cache in public/js/vendor never lands in the manifest", () => {
  const vendor = committed.build.filter((path) => path.startsWith("/js/vendor/"));
  assert.deepEqual(vendor, SELF_HOSTED_VENDOR.map((name) => "/js/vendor/" + name).sort());
});

test("cdn rows are index.html's pinned jsDelivr modulepreloads, each with an SRI hash", () => {
  const index = readFileSync(join(PUBLIC, "index.html"), "utf8");
  assert.deepEqual(committed.cdn, cdnPreloads(index));
  assert.ok(committed.cdn.length > 0);
  for (const row of committed.cdn) {
    assert.match(row.url, /^https:\/\/cdn\.jsdelivr\.net\/npm\/(@[^/]+\/)?[^/@]+@\d+\.\d+\.\d+/);
    assert.match(row.integrity, /^sha(256|384|512)-/);
  }
  assert.deepEqual(cdnPreloads('<link rel="modulepreload" href="/js/app.js">'), [], "same-origin preloads are build files, not cdn rows");
});
