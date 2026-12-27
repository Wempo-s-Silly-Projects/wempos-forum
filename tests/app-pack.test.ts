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

// The app archives (scripts/app-pack.ts): what a first visit downloads
// instead of ~300 separate files. They must hold every file of the build
// exactly once, the same code line for line, with everything a page starts with in the first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { tokenizer } from "acorn";
import { BOOT_PACK_URL, REST_PACK_URL, blankComments, buildPacks, packBytes } from "../scripts/app-pack.ts";
import { buildManifest } from "../scripts/sw-manifest.ts";

// 327 KB, then 332 with the live connection and 335 with the report page (2026-12-26).
const BOOT_BUDGET_KB = 340;
const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const { boot, rest } = buildPacks("abc1234");

test("the two archives hold every build file once", () => {
  const packed = [...Object.keys(boot.files), ...Object.keys(rest.files)];
  assert.equal(new Set(packed).size, packed.length, "no file twice");
  const expected = [...buildManifest().build.filter((path) => !path.endsWith(".html")), "/locales/en.json",
    ...readdirSync(new URL("../public/icons/lucide/", import.meta.url)).filter((name) => name.endsWith(".svg")).map((name) => "/icons/lucide/" + name)];
  assert.deepEqual([...packed].sort(), [...expected].sort());
  for (const path of ["/js/app.js", "/js/routes/feed.js", "/js/routes/post.js", "/js/routes/auth.js", "/locales/en.json", "/fun.css", "/icons/lucide/reply.svg"]) {
    assert.ok(boot.files[path], path);
  }
  assert.deepEqual(rest.manifest, buildManifest());
});

// Every token with its line: equal means only comments and spacing differ.
const tokens = (source: string): string[] =>
  [...tokenizer(source, { ecmaVersion: "latest", sourceType: "module", locations: true })]
    .map((token) => `${token.loc?.start.line ?? 0} ${token.type.label} ${String((token as { value?: unknown }).value)}`);

test("packed files are the shipped files: the same code on the same lines, everything else byte for byte", () => {
  for (const [path, packed] of [...Object.entries(boot.files), ...Object.entries(rest.files)]) {
    const shipped = read("public" + path);
    if (path.endsWith(".js") && !path.startsWith("/js/vendor/")) assert.deepEqual(tokens(packed), tokens(shipped), path);
    else assert.equal(packed, shipped, path);
  }
});

test("only real comments are blanked", () => {
  assert.equal(blankComments("a(\"// no\", `\n// no\n`, /\\/\\/ no/); // yes\n/* y\nes */b/**/;c"),
    "a(\"// no\", `\n// no\n`, /\\/\\/ no/);  \n \nb ;c");
});

test("both name the commit they were made from", () => {
  assert.equal(boot.commit, "abc1234");
  assert.equal(rest.commit, "abc1234");
  const parsed = JSON.parse(gunzipSync(packBytes(boot)).toString("utf8")) as { commit: string };
  assert.equal(parsed.commit, "abc1234");
});

test(`the start-up archive stays under ${BOOT_BUDGET_KB} KB`, () => {
  const kb = packBytes(boot).length / 1024;
  assert.ok(kb < BOOT_BUDGET_KB, `${Math.round(kb)} KB: something heavy joined the start-up imports`);
});

test("every deploy, preview and local run makes them; git and the file list leave them out", () => {
  assert.match(read("wrangler.toml"), /^\[build\]\ncommand = "node scripts\/app-pack\.ts"$/m);
  assert.match(read(".gitignore"), /^\/public\/js\/app-pack-\*\.bin$/m);
  assert.ok(!buildManifest().build.some((path) => path.endsWith(".bin")));
  const worker = read("public/sw.js");
  assert.ok(worker.includes(`"${BOOT_PACK_URL}"`) && worker.includes(`"${REST_PACK_URL}"`));
});

// A deploy builds from a fresh checkout, which has no local copies of the
// jsDelivr libraries (public/js/vendor/ is git-ignored). 2026-12-26: beta's
// build failed on exactly that while every test here passed.
test("a fresh checkout, with only the files git tracks, makes the same archives", () => {
  const root = fileURLToPath(new URL("../", import.meta.url) as unknown as string);
  const copy = mkdtempSync(join(tmpdir(), "app-pack-"));
  try {
    const tracked = execFileSync("git", ["ls-files", "-z", "public", "src", "scripts", "package.json", "wrangler.toml"], { cwd: root, encoding: "utf8" })
      .split("\0").filter((path) => path && existsSync(join(root, path)));
    for (const path of tracked) cpSync(join(root, path), join(copy, path));
    symlinkSync(join(root, "node_modules"), join(copy, "node_modules"));
    assert.ok(!existsSync(join(copy, "public/js/vendor/nanoevents.js")));
    execFileSync(process.execPath, ["scripts/app-pack.ts"], { cwd: copy, stdio: "pipe" });
    const made = JSON.parse(gunzipSync(readFileSync(join(copy, "public", BOOT_PACK_URL))).toString("utf8")) as { files: Record<string, string> };
    assert.deepEqual(Object.keys(made.files).sort(), Object.keys(boot.files).sort());
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
