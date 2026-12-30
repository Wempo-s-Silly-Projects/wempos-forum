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
    ["import { act, el } from \"web-to-native\"; function f() { return el(\"a\", { on: { click: () => alert(1) } }); }", /act\.something/],
    ["function f( {", /^screen\.js:1:/],
  ];
  for (const [js, message] of cases) refuse({ js }, message);
});

it("CSS it can't translate stops with the line", () => {
  const cases = [
    [".a { color: red; }", /isn't a color/], [".a {\n  float: left; }", /^screen\.css:2:.*"float"/], [".a .b { gap: 1px; }", /one class/],
    [".a { gap: 2em; }", /isn't a size/], [".a { color: var(--nope); }", /--nope isn't set/], [".a { gap: 1px;", /never closed/],
  ];
  for (const [css, message] of cases) refuse({ css }, message);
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
