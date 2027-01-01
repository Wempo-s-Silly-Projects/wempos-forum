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

// The two downloads a build runs from (scripts/app-pack.js): every script once,
// the same code, with what a page starts with in the small one.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { tokenizer } from "acorn";
import { REST_PACK, START_PACK, blankComments, buildPacks, packBytes } from "../scripts/app-pack.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const START_BUDGET_KB = 170;
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const tracked = (...folders) => execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z", ...folders], { cwd: ROOT, encoding: "utf8" })
  .split("\0").filter((path) => path && existsSync(join(ROOT, path)));
const { start, rest } = buildPacks("abc1234def");

test("together they hold every script and style of ours once", () => {
  const packed = [...Object.keys(start.files), ...Object.keys(rest.files)];
  assert.equal(new Set(packed).size, packed.length);
  const ours = tracked("public").map((path) => path.slice("public".length))
    .filter((path) => /^\/(?:js\/(?!vendor\/).+\.js|[\w-]+\.css|locales\/en\.json)$/.test(path));
  assert.deepEqual(packed.toSorted(), ours.toSorted());
  for (const path of ["/js/app.js", "/js/early-fetch.js", "/js/read/feed.js", "/js/read/post.js", "/js/members/sign-in.js", "/locales/en.json"]) assert.ok(start.files[path], path);
});

// Every token with its line: equal means only comments and spacing differ.
const tokens = (source) => [...tokenizer(source, { ecmaVersion: "latest", sourceType: "module", locations: true })]
  .map(({ loc, type, value }) => `${loc.start.line} ${type.label} ${value}`);

test("a packed file is the public file: the same code on the same lines", () => {
  for (const [path, packed] of Object.entries({ ...start.files, ...rest.files })) {
    const source = read(`public${path}`);
    if (path.endsWith(".js")) assert.deepEqual(tokens(packed), tokens(source), path);
    else if (path.endsWith(".json")) assert.equal(packed, JSON.stringify(JSON.parse(source)), path);
    else assert.equal(packed, source, path);
  }
});

test("only real comments are blanked", () => {
  assert.equal(blankComments("a(\"// no\", `\n// no\n`, /\\/\\/ no/); // yes\n/* y\nes */b/**/;c"), "a(\"// no\", `\n// no\n`, /\\/\\/ no/);  \n \nb ;c");
});

test(`the first download stays under ${START_BUDGET_KB} KB`, () => {
  const kb = packBytes(start).length / 1024;
  assert.ok(kb < START_BUDGET_KB, `${Math.round(kb)} KB: something heavy joined what every page starts with`);
});

test("what only staff, a sign-up or a formatted paste needs waits until then", () => {
  for (const path of ["/js/read/thread-staff.js", "/js/members/about-you.js", "/js/write/canned-replies.js", "/js/write/rich-paste.js"]) {
    assert.ok(rest.files[path] && !start.files[path], path);
  }
});

test("every deploy and local start makes them, and git leaves them out", () => {
  assert.match(read("wrangler.toml"), /^\[build\]\ncommand = "node scripts\/app-pack\.js"$/m);
  assert.match(read("deploy/community/wrangler.jsonc"), /"build": \{ "command": "node scripts\/app-pack\.js" \}/);
  assert.match(read(".gitignore"), /^\/public\/js\/app-pack-\*\.bin$/m);
  for (const path of [START_PACK, REST_PACK]) assert.ok(read("public/sw.js").includes(`"${path}"`), path);
});

// A deploy starts from a fresh checkout, without the local library copies.
test("a fresh checkout makes the same ones, named after its commit", () => {
  const copy = mkdtempSync(join(tmpdir(), "app-pack-"));
  try {
    for (const path of tracked("public", "scripts/app-pack.js", "scripts/preloads.js", "package.json")) cpSync(join(ROOT, path), join(copy, path));
    symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"));
    cpSync(join(ROOT, "package.json"), join(copy, "package.json"));
    writeFileSync(join(copy, "COMMIT"), "fedcba9\n");
    execFileSync(process.execPath, ["scripts/app-pack.js"], { cwd: copy, stdio: "pipe" });
    const made = JSON.parse(gunzipSync(readFileSync(join(copy, "public", START_PACK))));
    assert.equal(made.commit, "fedcba9");
    assert.deepEqual(made.files, start.files);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
