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

// Reads a small, strict part of CSS: one class per rule, and variables in
// :root with a dark version. Anything else is an error, never skipped, so a
// screen can't quietly look different from what its author wrote.
import { Untranslatable } from "./fault.js";

const REM = 16;
const SIDES = ["Top", "Right", "Bottom", "Left"];
const ALIGN = { "flex-start": "start", start: "start", center: "center", "flex-end": "end", end: "end", stretch: "stretch" };
const JUSTIFY = { "flex-start": "start", start: "start", center: "center", "flex-end": "end", end: "end", "space-between": "between" };

/** Every field a style can have, in the order the native Style types list them. */
export const FIELDS = Object.freeze({
  row: "bool", wrap: "bool", scroll: "bool", centered: "bool", italic: "bool",
  gap: "size", paddingTop: "size", paddingRight: "size", paddingBottom: "size", paddingLeft: "size",
  width: "size", height: "size", maxWidth: "size", minHeight: "size",
  grow: "size", align: "word", justify: "word",
  background: "color", color: "color", borderColor: "color", borderWidth: "size", radius: "size",
  fontSize: "size", weight: "size", clamp: "size", textAlign: "word",
});

function blocks(text, file) {
  // Comments become spaces, so every line keeps its number.
  const source = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const placeOf = (index) => {
    const before = source.slice(0, index).split("\n");
    return { line: before.length, column: before.at(-1).length };
  };
  const stop = (message, index) => { throw new Untranslatable(message, file, placeOf(index)); };
  const read = (from, to) => {
    const found = [];
    let at = from;
    while (at < to) {
      const open = source.indexOf("{", at);
      if (open === -1 || open >= to) {
        if (source.slice(at, to).trim()) stop("this rule has no { }", at);
        break;
      }
      let depth = 1;
      let end = open + 1;
      for (; end < to && depth > 0; end += 1) depth += source[end] === "{" ? 1 : source[end] === "}" ? -1 : 0;
      if (depth > 0) stop("this { is never closed", open);
      const start = at + source.slice(at, open).search(/\S|$/);
      found.push({ selector: source.slice(at, open).trim().replace(/\s+/g, " "), start, from: open + 1, to: end - 1 });
      at = end;
    }
    return found;
  };
  const declarations = ({ from, to }) => {
    const found = [];
    let at = from;
    for (const part of source.slice(from, to).split(";")) {
      const start = at + part.search(/\S|$/);
      at += part.length + 1;
      if (!part.trim()) continue;
      const colon = part.indexOf(":");
      if (colon === -1) stop(`"${part.trim()}" isn't a property and a value`, start);
      found.push({ name: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim(), start });
    }
    return found;
  };
  return { all: read(0, source.length), read, declarations, stop };
}

function size(value, fail) {
  const match = /^(\d*\.?\d+)(px|rem)?$/.exec(value);
  if (!match || (!match[2] && Number(match[1]) !== 0)) return fail(`"${value}" isn't a size in px or rem`);
  return Number(match[1]) * (match[2] === "rem" ? REM : 1);
}

function plainColor(value, fail) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  if (value === "transparent") return "00000000";
  if (!match) return fail(`"${value}" isn't a color like #1d2836 or var(--name)`);
  const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join("") : match[1];
  return digits.toLowerCase().padEnd(8, "f");
}

function word(value, allowed, fail) {
  return Object.hasOwn(allowed, value) ? allowed[value] : fail(`"${value}" isn't one of ${Object.keys(allowed).join(", ")}`);
}

/** Four sides out of "1", "1 2", "1 2 3" or "1 2 3 4" values. */
function sides(value, fail) {
  const [top, right = top, bottom = top, left = right, ...more] = value.split(/\s+/).map((part) => size(part, fail));
  if (more.length) fail("padding takes at most four sizes");
  return Object.fromEntries([top, right, bottom, left].map((amount, index) => [`padding${SIDES[index]}`, amount]));
}

function readProperty(name, value, color, fail) {
  const whole = (text) => (/^\d+$/.test(text) ? Number(text) : fail(`"${text}" isn't a whole number`));
  const readers = {
    display: () => word(value, { flex: { row: true }, block: { row: false } }, fail),
    "flex-direction": () => ({ row: word(value, { row: "yes", column: "no" }, fail) === "yes" }),
    "flex-wrap": () => ({ wrap: word(value, { wrap: "yes", nowrap: "no" }, fail) === "yes" }),
    "flex-grow": () => ({ grow: whole(value) }),
    "overflow-y": () => word(value, { auto: { scroll: true }, scroll: { scroll: true } }, fail),
    margin: () => word(value, { 0: {}, "0 auto": { centered: true } }, fail),
    gap: () => ({ gap: size(value, fail) }),
    padding: () => sides(value, fail),
    width: () => ({ width: size(value, fail) }),
    height: () => ({ height: size(value, fail) }),
    "max-width": () => ({ maxWidth: size(value, fail) }),
    "min-height": () => ({ minHeight: size(value, fail) }),
    "align-items": () => ({ align: word(value, ALIGN, fail) }),
    "justify-content": () => ({ justify: word(value, JUSTIFY, fail) }),
    background: () => ({ background: color(value, fail) }),
    "background-color": () => ({ background: color(value, fail) }),
    color: () => ({ color: color(value, fail) }),
    border: () => {
      if (value === "0" || value === "none") return { borderWidth: 0 };
      const match = /^(\S+) solid (\S+)$/.exec(value);
      return match ? { borderWidth: size(match[1], fail), borderColor: color(match[2], fail) } : fail("write a border as: 1px solid #1d2836");
    },
    "border-radius": () => ({ radius: size(value, fail) }),
    "font-size": () => ({ fontSize: size(value, fail) }),
    "font-weight": () => ({ weight: value === "bold" ? 700 : value === "normal" ? 400 : whole(value) }),
    "font-style": () => ({ italic: word(value, { italic: "yes", normal: "no" }, fail) === "yes" }),
    "text-align": () => ({ textAlign: word(value, { left: "start", start: "start", center: "center", right: "end", end: "end" }, fail) }),
    "-webkit-line-clamp": () => ({ clamp: whole(value) }),
    "line-clamp": () => ({ clamp: whole(value) }),
  };
  return Object.hasOwn(readers, name) ? readers[name]() : fail(`"${name}" can't be translated yet`);
}

const DARK = /^@media \(prefers-color-scheme: ?dark\)$/;

/** CSS text -> [{ name, style }] in the order written; a color is [light, dark]. */
export function readCss(text, file) {
  const { all, read, declarations, stop } = blocks(text, file);
  const variables = { light: new Map(), dark: new Map() };
  const collect = (block, into) => {
    for (const { name, value, start } of declarations(block)) {
      if (!name.startsWith("--")) stop(":root is only for variables like --ink", start);
      into.set(name, plainColor(value, (message) => stop(message, start)));
    }
  };
  for (const block of all) {
    if (block.selector === ":root") collect(block, variables.light);
    if (!DARK.test(block.selector)) continue;
    for (const inner of read(block.from, block.to)) {
      if (inner.selector !== ":root") stop("only :root can have a dark version", inner.start);
      collect(inner, variables.dark);
    }
  }
  const color = (value, fail) => {
    const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (!name) return [plainColor(value, fail), plainColor(value, fail)];
    const light = variables.light.get(name);
    return light ? [light, variables.dark.get(name) ?? light] : fail(`${name} isn't set in :root`);
  };
  return all.filter(({ selector }) => selector !== ":root" && !DARK.test(selector)).map((block) => {
    const name = /^\.([a-z][\w-]*)$/i.exec(block.selector)?.[1];
    if (!name) stop(`"${block.selector}": a rule is for one class, like .card`, block.start);
    const style = declarations(block).reduce((sofar, { name: property, value, start }) => ({
      ...sofar, ...readProperty(property, value, color, (message) => stop(message, start)),
    }), {});
    return { name, style };
  });
}
