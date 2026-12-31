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

// How each language writes the few things a translated screen is made of. The
// hard part (what JavaScript means by +, truthy or an empty list) lives in a
// small runtime per language, so the output reads almost the same everywhere.

const pascal = (name) => name.replace(/(^|[-_])(\w)/g, (_, _gap, letter) => letter.toUpperCase());
const snake = (name) => name.replace(/-/g, "_").replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

// Control and invisible characters are written as codes; compilers refuse some of them.
const braces = (char) => `\\u{${char.codePointAt(0).toString(16)}}`;

/** A string literal; `code` writes a control character, `special` is what needs a backslash. */
const literal = (text, code, special = /[\\"]/g) => `"${text.replace(special, "\\$&")
  .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (char) => code(char))}"`;

const indent = (text) => text.split("\n").map((line) => (line ? `  ${line}` : line)).join("\n");
const block = (lines) => `{\n${indent(lines.join("\n"))}\n}`;
const decimal = (value) => (Number.isInteger(value) ? `${value}.0` : String(value));

const RUST_WORDS = "as async await box break const continue crate dyn else enum extern false fn for gen if impl in let loop macro match mod move mut pub ref return self static struct super trait true try type union unsafe use where while yield abstract become do final override priv typeof unsized virtual js";
const KOTLIN_WORDS = "as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while it Js Value";
const SWIFT_WORDS = "as associatedtype break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate for func guard if import in init inout internal is let nil open operator private protocol public repeat rethrows return self Self static struct subscript super switch throw throws true try typealias var where while Any Type Js Value";

const named = (words) => {
  const taken = new Set(words.split(" "));
  return (name) => {
    const plain = name.replace(/\$/g, "_S_");
    return taken.has(plain) ? `${plain}_` : plain;
  };
};

export const RUST = Object.freeze({
  id: "rust", file: (name) => `${snake(name)}.rs`, name: named(RUST_WORDS),
  helper: (name, args) => `js::${snake(name)}(${args.join(", ")})`,
  use: (name) => `${name}.clone()`,
  text: (value) => `js::text(${literal(value, braces)})`,
  number: (value) => `js::number(${decimal(value)})`,
  list: (items) => `js::list(vec![${items.join(", ")}])`,
  object: (entries) => `js::object(vec![${entries.map(([key, value]) => `(${literal(key, braces)}, ${value})`).join(", ")}])`,
  later: (expression) => `|| ${expression}`,
  truthy: (expression) => `${expression}.truthy()`,
  either: (test, yes, no) => `(if ${test} { ${yes} } else { ${no} })`,
  each: (params, lines) => `|${params.map((name) => `${name}: Value`).join(", ")}| -> Value ${block(lines)}`,
  keep: (name, value) => `let ${name} = ${value};`,
  answer: (value) => `return ${value};`,
  when: (test, yes, no) => `if ${test} ${block(yes)}${no ? ` else ${block(no)}` : ""}`,
  fn: (name, params, lines, open) => `${open ? "pub " : ""}fn ${name}(${params.map((param) => `${param}: Value`).join(", ")}) -> Value ${block(lines)}`,
  module: ({ body, rules }) => [
    "#![allow(non_snake_case, unused_variables, unused_parens, unreachable_code, dead_code, clippy::all)]",
    "use web_to_native::{js, Rule, Style, Value};", "", body, "",
    `pub static STYLES: &[Rule] = &[\n${rules.map(({ name, when, style }) => `  Rule { class: "${name}", when: "${when}", style: Style { ${[...style.map(([field, kind, value]) => `${snake(field)}: Some(${
      kind === "color" ? `(0x${value[0]}, 0x${value[1]})` : kind === "size" ? decimal(value) : kind === "word" ? `"${value}"` : value})`), "..Style::NONE"].join(", ")} } },`).join("\n")}\n];`,
  ].join("\n"),
});

export const KOTLIN = Object.freeze({
  id: "kotlin", file: (name) => `${pascal(name)}.kt`, name: named(KOTLIN_WORDS),
  helper: (name, args) => `Js.${name}(${args.join(", ")})`,
  use: (name) => name,
  text: (value) => `Js.text(${kotlinText(value)})`,
  number: (value) => `Js.number(${decimal(value)})`,
  list: (items) => `Js.list(${items.join(", ")})`,
  object: (entries) => `Js.obj(${entries.map(([key, value]) => `${kotlinText(key)} to ${value}`).join(", ")})`,
  later: (expression) => `{ ${expression} }`,
  truthy: (expression) => `${expression}.truthy()`,
  either: (test, yes, no) => `(if (${test}) ${yes} else ${no})`,
  each: (params, lines) => `fun(${params.map((name) => `${name}: Value`).join(", ")}): Value ${block(lines)}`,
  keep: (name, value) => `val ${name} = ${value}`,
  answer: (value) => `return ${value}`,
  when: (test, yes, no) => `if (${test}) ${block(yes)}${no ? ` else ${block(no)}` : ""}`,
  fn: (name, params, lines, open) => `${open ? "" : "private "}fun ${name}(${params.map((param) => `${param}: Value`).join(", ")}): Value ${block(lines)}`,
  module: ({ name, body, rules }) => [
    `@file:Suppress("ALL")`, "", `package webtonative.screens.${snake(name)}`, "", "import webtonative.Js", "import webtonative.Rule", "import webtonative.Style", "import webtonative.Value", "", body, "",
    `val STYLES = listOf<Rule>(\n${rules.map(({ name: rule, when, style }) => `  Rule("${rule}", "${when}", Style(${style.map(([field, kind, value]) => `${field} = ${
      kind === "color" ? `0x${value[0]}L to 0x${value[1]}L` : kind === "size" ? `${value}f` : kind === "word" ? `"${value}"` : value}`).join(", ")})),`).join("\n")}\n)`,
  ].join("\n"),
});

function kotlinText(value) {
  return literal(value, (char) => char.split("").map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`).join(""), /[\\"$]/g);
}

export const SWIFT = Object.freeze({
  id: "swift", file: (name) => `${pascal(name)}.swift`, name: named(SWIFT_WORDS),
  helper: (name, args) => `Js.${name}(${args.join(", ")})`,
  use: (name) => name,
  text: (value) => `Js.text(${literal(value, braces)})`,
  number: (value) => `Js.number(${decimal(value)})`,
  list: (items) => `Js.list([${items.join(", ")}])`,
  object: (entries) => `Js.object([${entries.map(([key, value]) => `(${literal(key, braces)}, ${value})`).join(", ")}])`,
  later: (expression) => `{ ${expression} }`,
  truthy: (expression) => `${expression}.truthy`,
  either: (test, yes, no) => `(${test} ? ${yes} : ${no})`,
  each: (params, lines) => `{ (${params.map((name) => `${name}: Value`).join(", ")}) -> Value in\n${indent(lines.join("\n"))}\n}`,
  keep: (name, value) => `let ${name} = ${value}`,
  answer: (value) => `return ${value}`,
  when: (test, yes, no) => `if ${test} ${block(yes)}${no ? ` else ${block(no)}` : ""}`,
  fn: (name, params, lines, open) => `${open ? "public " : "private "}static func ${name}(${params.map((param) => `_ ${param}: Value`).join(", ")}) -> Value ${block(lines)}`,
  // A screen is one enum, so two screens can both have a "card" function.
  module: ({ name, body, rules }) => `public enum ${pascal(name)}Screen ${block([body, "",
    `public static let styles: [Rule] = [\n${rules.map(({ name: rule, when, style }) => `  Rule("${rule}", "${when}", Style(${style.map(([field, kind, value]) => `${field}: ${
      kind === "color" ? `(0x${value[0]}, 0x${value[1]})` : kind === "word" ? `"${value}"` : value}`).join(", ")})),`).join("\n")}\n]`])}`,
});

export const LANGUAGES = Object.freeze({ rust: RUST, kotlin: KOTLIN, swift: SWIFT });
