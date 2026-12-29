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
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { scopeProfileCss } from "../api/profile-css.js";

const moduleUrl = new URL("../api/profile-css.js", import.meta.url).href;

// Back-to-back sheets that hung css-tree 3.2.1 before the buffer reset.
const HANGING_PAIRS = [
  ["color:red,url(a))[{,{] f({", "()b]{;"],
  [":1px, (1px,b]]f(1pxurl(a)a", "[]) )url(a)("],
  ["f(a1px(1px}),()f(url(a)url(a)}", "{a}),("],
];

// Runs the sheets in a child with a timeout, so a hang fails the test instead of the run.
function scopeInChild(sheets) {
  const script = `import { scopeProfileCss } from ${JSON.stringify(moduleUrl)};\n` +
    "process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map((s) => scopeProfileCss(s))));";
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script, JSON.stringify(sheets)], { timeout: 10_000, encoding: "utf8" });
  if (run.signal || run.status !== 0) return { finished: false, output: run.stderr };
  return { finished: true, output: JSON.parse(run.stdout) };
}

test("the sandbox finishes on sheets that used to hang the parser, and earlier sheets don't change later ones", () => {
  for (const pair of HANGING_PAIRS) assert.equal(scopeInChild(pair).finished, true, JSON.stringify(pair));
  const sheet = ".a { color: red } @media (min-width: 1px) { .b { margin: 0 1px } }";
  const fresh = scopeInChild([sheet]);
  const afterOthers = scopeInChild([...HANGING_PAIRS.flat(), sheet]);
  assert.ok(fresh.output[0].length > 0);
  assert.equal(afterOthers.output.at(-1), fresh.output[0]);
});

test("selectors are scoped and only safe properties, functions and same-origin urls survive", () => {
  assert.equal(scopeProfileCss(".a{color:red;position:fixed;z-index:9}"), ".profile-theme-scope .a{color:red}");
  assert.equal(scopeProfileCss(".a{background:url(/img/x.png)}"), ".profile-theme-scope .a{background:url(/img/x.png)}");
  for (const bad of ["//evil.test/x", "https://evil.test/x", "data:image/png;base64,AA", "javascript:alert(1)"]) {
    assert.equal(scopeProfileCss(`.a{background:url(${bad})}`), "", bad);
  }
  assert.equal(scopeProfileCss(".a{width:expression(alert(1))}"), "");
  assert.equal(scopeProfileCss(".a{background:image-set(\"/x.png\" 1x)}"), "");
  assert.equal(scopeProfileCss(".a{color:var(--x)}"), ".profile-theme-scope .a{color:var(--x)}");
  assert.equal(scopeProfileCss(".a,.b{opacity:.5!important}"), ".profile-theme-scope .a,.profile-theme-scope .b{opacity:.5!important}");
});

test("at-rules: @media recurses, @keyframes is renamed, everything else drops", () => {
  assert.equal(scopeProfileCss("@import url(/x.css); .a{color:red}"), ".profile-theme-scope .a{color:red}");
  assert.equal(scopeProfileCss("@font-face{font-family:x} @supports (display:grid){.a{color:red}}"), "");
  assert.equal(scopeProfileCss("@keyframes spin{from{opacity:0}to{opacity:1}}"), "@keyframes profile-spin{from{opacity:0}to{opacity:1}}");
  assert.equal(scopeProfileCss("@media (min-width:1px){.a{margin:0}}"), "@media (min-width:1px){.profile-theme-scope .a{margin:0}}");
});

test("escapes, comments and unterminated input fail closed", () => {
  assert.equal(scopeProfileCss("@\\69mport url(/x.css); .a{color:red}"), ".profile-theme-scope .a{color:red}");
  assert.equal(scopeProfileCss(".a{background:u\\72l(https://evil.test)}"), "");
  assert.equal(scopeProfileCss(".a{color:red} /* never closed"), "");
  assert.equal(scopeProfileCss(".a{content:\"never closed}"), "");
  assert.equal(scopeProfileCss(".a{color:/* hi */red}"), ".profile-theme-scope .a{color:red}");
  assert.equal(scopeProfileCss("> .a{color:red}"), "");
  assert.equal(scopeProfileCss(".a{& .b{color:red}}"), "");
  assert.equal(scopeProfileCss(null), "");
});
