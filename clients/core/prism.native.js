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

// Colours in code, in Rust, against the website's own Prism: every language it
// has, on a text with a bit of everything, and on some of our own files.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { PRISM_FILE, loadPrism, prismFile } from "./prism.js";

// The order of the rules in public/styles.css: of two for one token the last one counts.
const LOOKS = [
  ["comment", "comment prolog doctype cdata"], ["punctuation", "punctuation"], ["keyword", "keyword atrule attr-name selector tag"],
  ["string", "string char attr-value template-string url"], ["number", "number boolean constant symbol property"], ["function", "function"],
  ["class", "class-name builtin"], ["operator", "operator entity variable"], ["regex", "regex important"], ["deleted", "deleted"], ["inserted", "inserted"],
].map(([look, names]) => [look, names.split(" ")]);

const MIXED = `#!/bin/sh
<?xml version="1.0"?> <!-- a comment --> <a href="/x" class='y'>caf\u00e9 &amp; 👋</a>
/* long
   comment */ // short -- sql ; asm % tex " vim
import { a, b as c } from "./mod.js"; #include <stdio.h>
@annotation class Foo<T> extends Bar::Baz implements Qux { private static final int x = 0x1F + 1.5e-3; }
def hello(name: str = 'hi', *args) -> None:
\tif not name and 1 <= 2 or true: return f"{name!r} \\n \${b} #{c} $d" || null
fn main() -> Result<(), Box<dyn Error>> { let mut v = vec![1, 2]; println!("{}", v[0]); }
SELECT count(*) FROM \`posts\` WHERE id = :id AND "name" LIKE '%x%' GROUP BY 1;
.box:hover > #id { color: #ff0; margin: -1px !important } $var: 10%;
key = "value" [section] - item: yes | ~ ^abc.*[a-z]+$ /re(g)ex/gi
(define (square x) (* x x)) 'sym {:a 1} BEGIN End IF Then ELSE endif
--- a/x
+++ b/x
@@ -1 +1 @@
-old
+new
GET /api HTTP/1.1
Host: example.com

{"a": [1, true, null], "b": {"c": "d"}}
`;
const ROOT = join(import.meta.dirname, "../..");
const FILES = {
  javascript: "public/js/text/inline.js", css: "public/styles.css", rust: "clients/core/src/text.rs", toml: "clients/Cargo.toml", json: "package.json",
  bash: "scripts/check.sh", markdown: "README.md", html: "public/index.html", kotlin: "clients/mobile/android/screens/build.gradle.kts",
  swift: "clients/mobile/ios/Screens/Posts.swift", yaml: "pnpm-lock.yaml", python: "clients/fonts/icons.py", typescript: "public/js/text/code.js",
};

const lookOf = ({ type, alias }, outside) => LOOKS.findLast(([, names]) => [type, alias].flat().some((name) => names.includes(name)))?.[0] ?? outside;

function paint(content, look, lines) {
  for (const node of [content].flat()) {
    if (typeof node !== "string") {
      paint(node.content, lookOf(node, look), lines);
      continue;
    }
    node.split("\n").forEach((piece, index) => {
      if (index) lines.push([]);
      const line = lines.at(-1);
      if (!piece) return;
      if (line.at(-1)?.[0] === look) line.at(-1)[1] += piece;
      else line.push([look, piece]);
    });
  }
  return lines;
}

test("the committed languages are the website's (node clients/core/prism.js)", () => assert.equal(readFileSync(PRISM_FILE, "utf8"), prismFile()));

test("code gets the colours it has on the website", () => {
  const Prism = loadPrism();
  const names = Object.keys(Prism.languages).filter((name) => typeof Prism.languages[name] === "object");
  assert.ok(names.length > 300);
  const files = Object.entries(FILES).map(([name, file]) => [name, readFileSync(join(ROOT, file), "utf8").slice(0, 20_000)]);
  const texts = [...names.map((name) => [name, MIXED]), ...files];
  const run = spawnSync("cargo", ["run", "--quiet", "--release", "--package", "wempos-forum-core", "--example", "read_code"], {
    cwd: join(import.meta.dirname, ".."), input: JSON.stringify(texts), encoding: "utf8", maxBuffer: 1 << 28, env: process.env,
  });
  assert.equal(run.status, 0, run.stderr);
  const answers = JSON.parse(run.stdout);
  const wrong = texts.filter(([name, text], index) => {
    const wanted = paint(Prism.tokenize(text, Prism.languages[name]), "", [[]]);
    return JSON.stringify(answers[index][0]) !== JSON.stringify(wanted);
  });
  assert.deepEqual(wrong.map(([name, text]) => (text === MIXED ? name : `${name} file`)), []);
  const slow = answers.map(([, took], index) => [texts[index][0], took]).filter(([, took]) => took > 1000);
  assert.deepEqual(slow, [], "none takes ages");
});
