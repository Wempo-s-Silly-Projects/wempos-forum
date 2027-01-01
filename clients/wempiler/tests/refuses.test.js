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

// What the translator doesn't know it must refuse, with the line, never guess.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { it } from "node:test";
import { LANGUAGES, translate } from "../src/index.js";

const refuse = (source, message) => assert.throws(
  () => translate({ name: "screen", language: "rust", css: "", js: "", ...source }),
  (error) => error.name === "Untranslatable" && message.test(error.message), JSON.stringify(source),
);

it("JavaScript it can't translate stops with the line", () => {
  const cases = [
    ["\nlet a = 1;", /^screen\.js:2:/],
    ["function f(a) { while (a) {} }", /only use const, if and return/],
    ["function f(a) { return a == 1; }", /screen\.js:1/],
    ["function f(a) { return a.reverse(); }", /\.reverse\(\)/],
    ["function f(a) { return /x/.test(a); }", /regular expressions|\.test/],
    ["function f() { return document; }", /document/],
    ["function f() { return new Date(); }", /NewExpression/],
    ["async function f() { return 1; }", /async/],
    ["import { x } from \"y\";", /only import \{ el, act \}/],
    ["import { act, el } from \"wempiler\"; function f() { return el(\"a\", { on: { click: () => alert(1) } }); }", /act\.something/],
    ['import { act, el } from "wempiler"; function f() { return el("p", { on: { scroll: () => act.a() } }); }', /"scroll".*click, contextmenu, input or enter/],
    ["function f( {", /^screen\.js:1:/],
  ];
  for (const [js, message] of cases) refuse({ js }, message);
});

it("CSS it can't translate stops with the line", () => {
  const cases = [
    [".a { color: red; }", /isn't a color/], [".a {\n  float: left; }", /^screen\.css:2:.*"float"/], [".a .b { gap: 1px; }", /one class/],
    [".a { gap: 2em; }", /isn't a size/], [".a { color: var(--nope); }", /--nope isn't set/], [".a { gap: 1px;", /never closed/],
    [".a { position: fixed; }", /"fixed" isn't one of absolute/], [".a { box-shadow: 1px 2px 9px 4px #000; }", /write a shadow as/], [".a { padding: 1px 2px 3px 4px 5px; }", /at most four/],
    [".a { font-family: Comic Neue, serif; }", /write a font as/], [".a { line-height: 20px; }", /isn't a plain number/],
  ];
  for (const [css, message] of cases) refuse({ css }, message);
});

it("a comment that never closes stops with the line, right away", () => {
  refuse({ css: ".a { gap: 1px; }\n/* oops" }, /^screen\.css:2:.*never closed/);
  const start = performance.now();
  refuse({ css: "/*a".repeat(200_000) }, /never closed/);
  assert.ok(performance.now() - start < 1000);
});

it("CSS it knows becomes these fields", () => {
  const { code } = translate({ name: "screen", language: "kotlin", js: "", css: `
    :root { --ink: #112233; }
    .a { position: absolute; top: -0.5rem; left: 0; border-radius: 1px 2px 3px 4px; box-shadow: 3px 4px 0 var(--ink); line-height: 1.5; opacity: 0.5; }
    .b { white-space: pre-wrap; overflow-y: hidden; max-height: 2rem; font-family: "My Font"; text-decoration: line-through; }` });
  for (const field of ["floats = true", "top = -8f", "left = 0f", "radiusTopLeft = 1f", "radiusBottomLeft = 4f", "shadowX = 3f", "shadowColor = 0x112233ffL to 0x112233ffL", "lineHeight = 1.5f",
    "opacity = 0.5f", "flow = true", "clip = true", "maxHeight = 32f", "font = \"My Font\"", "decoration = \"through\""]) assert.ok(code.includes(field), `${field}\n${code}`);
});

it("paper, tape and buttons that react become these fields", () => {
  const { code } = translate({ name: "screen", language: "kotlin", js: "", css: `
    .a { transform: translateY(-1px) rotate(-0.25deg); letter-spacing: -0.04em; border: 2px dashed #112233; border-left: 6px solid #445566; box-shadow: 1px 2px 9px #000000; }
    .b { background-image: radial-gradient(#112233 0.6px, transparent 0.6px); background-size: 12px; }
    .c { background-image: repeating-linear-gradient(to bottom, transparent 0, transparent 30px, #112233 31px, transparent 32px); }
    .c:hover:not(:disabled) { opacity: 0.5; } .c:active { opacity: 0.4; } .c:focus-visible { outline: 3px solid #112233; }` });
  for (const field of ["tilt = -0.25f", "lift = -1f", "letterSpacing = -0.04f", "dashed = true", "edge = \"left\"", "edgeWidth = 6f", "shadowBlur = 9f", "dotGap = 12f", "ruleGap = 32f",
    "Rule(\"c\", \"hover\"", "Rule(\"c\", \"active\"", "Rule(\"c\", \"focus\"", "outlineWidth = 3f"]) assert.ok(code.includes(field), `${field}\n${code}`);
  refuse({ css: ".a:visited { gap: 1px; }" }, /^screen\.css:1:/);
});

it("text can't break out of the code it becomes", () => {
  const nasty = "\"); evil(\"\\ ${evil()} \\(evil()) \n\u202e";
  for (const language of Object.keys(LANGUAGES)) {
    const { code } = translate({ name: "screen", language, js: `export const words = ${JSON.stringify(nasty)};` });
    const line = code.split("\n").find((one) => one.includes("evil"));
    assert.ok(!line.includes("\u202e") && line.includes("\\\"); evil(\\\"\\\\"), line);
    if (language === "kotlin") assert.ok(line.includes("\\${evil()}"), line);
  }
});

it("more contrast is a second set of colors, only for the rules it changes", () => {
  const css = `:root { --ink: #111111; --paper: #eeeeee; } @media (prefers-color-scheme: dark) { :root { --ink: #dddddd; } }
    @media (prefers-contrast: more) { :root { --ink: #000000; } } @media (prefers-contrast: more) and (prefers-color-scheme: dark) { :root { --ink: #ffffff; } }
    .a { background: var(--paper); } .b { color: var(--ink); background: var(--paper); }`;
  const { code } = translate({ name: "screen", language: "kotlin", js: "", css });
  assert.match(code, /Rule\("b", "", Style\(background = \S+ to \S+, color = 0x111111ffL to 0xddddddffL\)\)/);
  assert.match(code, /val STRONG = listOf<Pair<Int, Style>>\(\n {2}1 to Style\(color = 0x000000ffL to 0xffffffffL\),\n\)/);
  refuse({ css: "@media (prefers-contrast: more) { .a { gap: 1px; } }" }, /only :root/);
});

it("a long list is made in parts, because one Java method can only be 64 KB", () => {
  const css = Array.from({ length: 205 }, (_, at) => `.a${at} { gap: 1px; }`).join("\n");
  const { code } = translate({ name: "screen", language: "kotlin", js: "", css });
  assert.match(code, /private fun styles2\(\) = listOf<Rule>\(\n {2}Rule\("a200"/);
  assert.match(code, /val STYLES = styles0\(\) \+ styles1\(\) \+ styles2\(\)\n/);
});
