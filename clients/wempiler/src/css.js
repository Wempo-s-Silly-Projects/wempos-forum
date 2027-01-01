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

// Reads a small, strict part of CSS: one class per rule (with :hover, :active
// or :focus-visible behind it if you like), and variables in :root with a dark
// version and one with more contrast. Anything else is an error, never skipped, so a
// screen can't quietly look different from what its author wrote.
import { Untranslatable } from "./fault.js";

const REM = 16;
const SIDES = ["Top", "Right", "Bottom", "Left"].map((side) => `padding${side}`);
const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((corner) => `radius${corner}`);
const ALIGN = { "flex-start": "start", start: "start", center: "center", "flex-end": "end", end: "end", stretch: "stretch" };
const JUSTIFY = { "flex-start": "start", start: "start", center: "center", "flex-end": "end", end: "end", "space-between": "between" };

/** Every field a style can have, in the order the native Style types list them. */
export const FIELDS = Object.freeze({
  row: "bool", wrap: "bool", scroll: "bool", centered: "bool", italic: "bool", flow: "bool", clip: "bool",
  gap: "size", paddingTop: "size", paddingRight: "size", paddingBottom: "size", paddingLeft: "size",
  width: "size", height: "size", maxWidth: "size", minHeight: "size", maxHeight: "size",
  grow: "size", align: "word", justify: "word",
  background: "color", color: "color", borderColor: "color", borderWidth: "size",
  radiusTopLeft: "size", radiusTopRight: "size", radiusBottomRight: "size", radiusBottomLeft: "size",
  shadowX: "size", shadowY: "size", shadowColor: "color", opacity: "size",
  fontSize: "size", lineHeight: "size", weight: "size", clamp: "size", textAlign: "word", font: "word", decoration: "word",
  floats: "bool", top: "size", right: "size", bottom: "size", left: "size",
  // `tilt` is in degrees, `lift` moves the piece down that far, `letterSpacing` is a share of the text size.
  tilt: "size", lift: "size", letterSpacing: "size", shadowBlur: "size", dashed: "bool",
  // One side with a line of its own.
  edge: "word", edgeWidth: "size", edgeColor: "color", edgeDashed: "bool",
  // Ruled paper: a line of `ruleWidth` under every `ruleGap`. Dotted paper: a dot in the middle of every square.
  ruleGap: "size", ruleWidth: "size", ruleColor: "color", dotGap: "size", dotSize: "size", dotColor: "color",
  outlineWidth: "size", outlineColor: "color",
  // A row that goes on past its side and is pushed along.
  swipe: "bool",
});

/** What has to be going on for a rule to count, by how CSS writes it. A disabled button never counts. */
const WHEN = { "": "", ":hover": "hover", ":active": "active", ":focus-visible": "focus" };

/** Comments become spaces, so every line keeps its number. */
function withoutComments(text, stop) {
  const parts = [];
  let at = 0;
  for (let start = text.indexOf("/*"); start >= 0; start = text.indexOf("/*", at)) {
    const end = text.indexOf("*/", start + 2);
    if (end < 0) stop("this comment is never closed", start);
    parts.push(text.slice(at, start), text.slice(start, end + 2).replace(/[^\n]/g, " "));
    at = end + 2;
  }
  return parts.join("") + text.slice(at);
}

function blocks(text, file) {
  const placeOf = (index) => {
    const before = text.slice(0, index).split("\n");
    return { line: before.length, column: before.at(-1).length };
  };
  const stop = (message, index) => { throw new Untranslatable(message, file, placeOf(index)); };
  const source = withoutComments(text, stop);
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

const signed = (value, fail) => (value.startsWith("-") ? -size(value.slice(1), fail) : size(value, fail));

/** "translateY(-1px) rotate(-0.3deg)", either half or "none". */
function transform(value, fail) {
  if (value === "none") return { tilt: 0, lift: 0 };
  const match = /^(?:translateY\(([^)]+)\))? ?(?:rotate\((-?\d*\.?\d+)deg\))?$/.exec(value);
  if (!match?.[0]) return fail("write a transform as: translateY(-1px) rotate(-0.3deg)");
  return { ...(match[1] ? { lift: signed(match[1], fail) } : {}), ...(match[2] ? { tilt: Number(match[2]) } : {}) };
}

/** Paper with lines or with dots; the two kinds of gradient every app can draw. */
function paper(value, color, fail) {
  const rule = /^repeating-linear-gradient\(to bottom, transparent 0, transparent (\S+), (\S+) (\S+), transparent (\S+)\)$/.exec(value);
  // The line fades in and out again, so a full one is half as wide.
  if (rule) return { ruleGap: size(rule[4], fail), ruleWidth: Number(((size(rule[4], fail) - size(rule[1], fail)) / 2).toFixed(3)), ruleColor: color(rule[2], fail) };
  const dot = /^radial-gradient\((\S+) (\S+), transparent (\S+)\)$/.exec(value);
  if (dot && dot[2] === dot[3]) return { dotSize: size(dot[2], fail) * 2, dotColor: color(dot[1], fail) };
  return fail("only lined paper (repeating-linear-gradient to bottom) and dotted paper (radial-gradient) can be translated");
}

/** Four fields out of "1", "1 2", "1 2 3" or "1 2 3 4": sides clockwise from the top, corners from the top left. */
function four(names, value, fail) {
  const [first, second = first, third = first, fourth = second, ...more] = value.split(/\s+/).map((part) => size(part, fail));
  if (more.length) fail("this takes at most four sizes");
  return Object.fromEntries([first, second, third, fourth].map((amount, index) => [names[index], amount]));
}

function readProperty(name, value, color, fail) {
  const whole = (text) => (/^\d+$/.test(text) ? Number(text) : fail(`"${text}" isn't a whole number`));
  const share = (text) => (/^\d*\.?\d+$/.test(text) ? Number(text) : fail(`"${text}" isn't a plain number`));
  const readers = {
    display: () => word(value, { flex: { row: true }, block: { row: false } }, fail),
    "flex-direction": () => ({ row: word(value, { row: "yes", column: "no" }, fail) === "yes" }),
    "flex-wrap": () => ({ wrap: word(value, { wrap: "yes", nowrap: "no" }, fail) === "yes" }),
    "flex-grow": () => ({ grow: whole(value) }),
    "overflow-y": () => word(value, { auto: { scroll: true }, scroll: { scroll: true }, hidden: { clip: true } }, fail),
    "overflow-x": () => word(value, { auto: { swipe: true }, scroll: { swipe: true } }, fail),
    // Text and spans inside run on as one text that keeps its line breaks.
    "white-space": () => word(value, { "pre-wrap": { flow: true } }, fail),
    // Lies on top of the piece it's in, at the sides that are set, and takes no room there.
    position: () => word(value, { absolute: { floats: true } }, fail),
    ...Object.fromEntries(["top", "right", "bottom", "left"].map((side) => [side, () => ({ [side]: signed(value, fail) })])),
    margin: () => word(value, { 0: {}, "0 auto": { centered: true } }, fail),
    gap: () => ({ gap: size(value, fail) }),
    padding: () => four(SIDES, value, fail),
    width: () => ({ width: size(value, fail) }),
    height: () => ({ height: size(value, fail) }),
    "max-width": () => ({ maxWidth: size(value, fail) }),
    "min-height": () => ({ minHeight: size(value, fail) }),
    "max-height": () => ({ maxHeight: size(value, fail) }),
    opacity: () => ({ opacity: share(value) }),
    "line-height": () => ({ lineHeight: share(value) }),
    "align-items": () => ({ align: word(value, ALIGN, fail) }),
    "justify-content": () => ({ justify: word(value, JUSTIFY, fail) }),
    background: () => ({ background: color(value, fail) }),
    "background-color": () => ({ background: color(value, fail) }),
    color: () => ({ color: color(value, fail) }),
    border: () => {
      if (value === "0" || value === "none") return { borderWidth: 0 };
      const match = /^(\S+) (solid|dashed) (\S+)$/.exec(value);
      return match ? { borderWidth: size(match[1], fail), borderColor: color(match[3], fail), dashed: match[2] === "dashed" } : fail("write a border as: 1px solid #1d2836");
    },
    "border-style": () => ({ dashed: word(value, { dashed: "yes", solid: "no" }, fail) === "yes" }),
    ...Object.fromEntries(["top", "right", "bottom", "left"].map((side) => [`border-${side}`, () => {
      const match = /^(\S+) (solid|dashed) (\S+)$/.exec(value);
      return match ? { edge: side, edgeWidth: size(match[1], fail), edgeColor: color(match[3], fail), edgeDashed: match[2] === "dashed" } : fail("write a border as: 1px solid #1d2836");
    }])),
    outline: () => {
      const match = /^(\S+) solid (\S+)$/.exec(value);
      return match ? { outlineWidth: size(match[1], fail), outlineColor: color(match[2], fail) } : fail("write an outline as: 3px solid #1d2836");
    },
    transform: () => transform(value, fail),
    "background-image": () => paper(value, color, fail),
    "background-size": () => ({ dotGap: size(value, fail) }),
    "letter-spacing": () => (/^-?\d*\.?\d+em$/.test(value) ? { letterSpacing: Number(value.slice(0, -2)) } : fail(`"${value}" isn't a size in em`)),
    "border-radius": () => four(CORNERS, value, fail),
    "box-shadow": () => {
      const match = /^(\S+) (\S+) (\S+) (\S+)$/.exec(value);
      if (!match) return fail("write a shadow as: 3px 4px 0 #1d2836");
      return { shadowX: size(match[1], fail), shadowY: size(match[2], fail), shadowBlur: size(match[3], fail), shadowColor: color(match[4], fail) };
    },
    "font-family": () => {
      const name = value === "monospace" ? value : /^"([\w ]+)"$/.exec(value)?.[1];
      return name ? { font: name } : fail(`write a font as monospace or "One Name"`);
    },
    "text-decoration": () => ({ decoration: word(value, { underline: "underline", "line-through": "through", none: "none" }, fail) }),
    "font-size": () => ({ fontSize: size(value, fail) }),
    "font-weight": () => ({ weight: value === "bold" ? 700 : value === "normal" ? 400 : whole(value) }),
    "font-style": () => ({ italic: word(value, { italic: "yes", normal: "no" }, fail) === "yes" }),
    "text-align": () => ({ textAlign: word(value, { left: "start", start: "start", center: "center", right: "end", end: "end" }, fail) }),
    "-webkit-line-clamp": () => ({ clamp: whole(value) }),
    "line-clamp": () => ({ clamp: whole(value) }),
  };
  return Object.hasOwn(readers, name) ? readers[name]() : fail(`"${name}" can't be translated yet`);
}

/** The versions :root can have besides the usual one. */
const LOOKS = [
  [/^@media \(prefers-color-scheme: ?dark\)$/, "dark"],
  [/^@media \(prefers-contrast: ?more\)$/, "strong"],
  [/^@media \(prefers-contrast: ?more\) and \(prefers-color-scheme: ?dark\)$/, "strongDark"],
];
const lookOf = (selector) => LOOKS.find(([pattern]) => pattern.test(selector))?.[1];

/**
 * CSS text -> [{ name, when, style, strong }] in the order written; a color is [light, dark].
 * `strong` has the colors that are others where the reader wants more contrast.
 */
export function readCss(text, file) {
  const { all, read, declarations, stop } = blocks(text, file);
  const variables = { light: new Map(), dark: new Map(), strong: new Map(), strongDark: new Map() };
  const collect = (block, into) => {
    for (const { name, value, start } of declarations(block)) {
      if (!name.startsWith("--")) stop(":root is only for variables like --ink", start);
      into.set(name, plainColor(value, (message) => stop(message, start)));
    }
  };
  for (const block of all) {
    if (block.selector === ":root") collect(block, variables.light);
    const look = lookOf(block.selector);
    if (!look) continue;
    for (const inner of read(block.from, block.to)) {
      if (inner.selector !== ":root") stop("only :root can have a dark version or one with more contrast", inner.start);
      collect(inner, variables[look]);
    }
  }
  const color = (value, fail) => {
    const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (!name) return [plainColor(value, fail), plainColor(value, fail)];
    const light = variables.light.get(name);
    return light ? [light, variables.dark.get(name) ?? light] : fail(`${name} isn't set in :root`);
  };
  const strongColor = (value, fail) => {
    const usual = color(value, fail);
    const name = value.slice("var(".length, -1);
    const light = variables.strong.get(name);
    return [light ?? usual[0], variables.strongDark.get(name) ?? light ?? usual[1]];
  };
  return all.filter(({ selector }) => selector !== ":root" && !lookOf(selector)).map((block) => {
    const [, name, when = ""] = /^\.([a-z][\w-]*)(:[a-z-]+)?(?::not\(:disabled\))?$/i.exec(block.selector) ?? [];
    if (!name || !Object.hasOwn(WHEN, when)) stop(`"${block.selector}": a rule is for one class, like .card or .card:hover`, block.start);
    const styled = (colors) => declarations(block).reduce((sofar, { name: property, value, start }) => ({
      ...sofar, ...readProperty(property, value, colors, (message) => stop(message, start)),
    }), {});
    const style = styled(color);
    const others = Object.entries(styled(strongColor)).filter(([field, value]) => FIELDS[field] === "color" && String(value) !== String(style[field]));
    return { name, when: WHEN[when], style, strong: Object.fromEntries(others) };
  });
}
