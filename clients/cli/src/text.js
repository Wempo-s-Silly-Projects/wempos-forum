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

// What somebody wrote, as lines for a terminal. The website's own rules read
// it (markdown-core.js, markup.js); here it gets colours instead of elements.
import { BOARDS } from "./boards.js";
import { SPOILER_MASK, maskSpoilers, parseBlocks, tokenizeInline } from "./markdown-core.js";
import { readDate, splitDetails, takeFootnotes, tokenPattern } from "./markup.js";

/** What a terminal could take as an order, and marks that turn text around. */
// eslint-disable-next-line no-control-regex
export const NOT_TEXT = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
export const cleanText = (text) => String(text).replace(NOT_TEXT, "");

// Every look ends with its own code, so one can stand inside another. Line by
// line, so a line can be cut or moved without taking its look along.
const look = (on, off) => (text) => text.split("\n").map((line) => (line ? `\u001b[${on}m${line}\u001b[${off}m` : line)).join("\n");
export const bold = look(1, 22);
export const dim = look(2, 22);
const italic = look(3, 23);
const underlined = look(4, 24);
const swapped = look(7, 27);
const struck = look(9, 29);
const [red, green, yellow, magenta, cyan] = [31, 32, 33, 35, 36].map((colour) => look(colour, 39));

/** `text` that opens `href` when it's clicked (OSC 8). A terminal without that shows just the text. */
const clickable = (text, href) => `\u001b]8;;${href}\u001b\\${text}\u001b]8;;\u001b\\`;
// Everything here that isn't text: looks, and where a clickable part starts and ends.
// eslint-disable-next-line no-control-regex
const NOT_SEEN = /(\u001b\[[\d;]*m|\u001b\]8;;[^\u001b]*\u001b\\)/;

/** `line` with every one of `words` standing out. */
export function highlight(line, words) {
  const wanted = words.filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  if (!wanted.length) return line;
  const shape = new RegExp(wanted.join("|"), "gi");
  return line.split(NOT_SEEN).map((part, index) => (index % 2 ? part : part.replace(shape, (found) => swapped(found)))).join("");
}

/** `text` in a colour like "#ff8800", when it's one. */
export function tint(text, colour) {
  const [, ...parts] = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour ?? "") ?? [];
  return parts.length ? look(`38;2;${parts.map((part) => parseInt(part, 16)).join(";")}`, 39)(text) : text;
}

// --- code

const SLASHES = "js javascript mjs ts typescript jsx tsx json json5 java c h cpp cs csharp go rust rs swift kotlin kt php scss css dart zig";
const HASHES = "py python sh bash shell zsh console terminal shell-session yaml yml toml ini ruby rb perl r make makefile dockerfile elixir";
const DASHES = "lua luau polytoria sql haskell";
const comments = new Map([[SLASHES, String.raw`\/\/.*|\/\*[\s\S]*?\*\/`], [HASHES, String.raw`(?<![^\s])#.*`], [DASHES, "--.*"]]
  .flatMap(([names, pattern]) => names.split(" ").map((name) => [name, pattern])));
const WORDS = "async await break case catch class const continue def do elif else elseif end enum export extends false finally fn for from func function if impl import in interface let local match mut new nil none null None True False of or and not package private pub public raise repeat return self static struct super switch then this throw true try type until use var void while with yield select where insert update delete create table";
const COLOURED = 20_000;

function coloured(text, language) {
  const comment = comments.get(language);
  if (!comment || text.length > COLOURED) return text;
  const parts = new RegExp(`(${comment})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`[^\`]*\`)|\\b(\\d[\\w.]*)\\b|\\b(${WORDS.replaceAll(" ", "|")})\\b`, "g");
  return text.replace(parts, (all, note, string, number) => (note ? dim(all) : string ? green(all) : number ? yellow(all) : magenta(all)));
}

function codeLines({ info, text: lines }) {
  const text = lines.join("\n");
  const language = info.split(/\s/)[0].toLowerCase();
  // Colours are all that an ```ansi block may bring along.
  // eslint-disable-next-line no-control-regex
  const shown = ["ansi", "console"].includes(language) && text.includes("\u001b") ? text.split(/(\u001b\[[\d;]*m)/).map((part, index) => (index % 2 ? part : cleanText(part))).join("").split("\n").map((line) => `${line}\u001b[0m`).join("\n")
    : coloured(cleanText(text), language);
  return [...(info ? [dim(`  ${cleanText(info)}`)] : []), ...shown.split("\n").map((line) => `    ${line}`)];
}

// --- the inside of a line

/** The address always shows, so a link's words can't hide where it goes. */
function link({ text, href }, { site, isPlain }) {
  const url = site && !isPlain && URL.canParse(href, site) ? new URL(href, site) : null;
  const to = (shown) => (["https:", "http:"].includes(url?.protocol) ? clickable(shown, url.href) : shown);
  const host = URL.canParse(href) ? new URL(href).hostname : "";
  // Letters from outside a to z can imitate another site. "xn--" is how they really look.
  const real = /(?:^|\.)xn--/.test(host) ? red(` (careful, that's really ${host})`) : "";
  return (text === href ? to(underlined(cyan(cleanText(href)))) : `${to(underlined(cyan(cleanText(text))))}${dim(` (${cleanText(href)})`)}`) + real;
}

const MARKS = { X: "☑", x: "☑", "": "☐" };

function extra({ note, ref, date, attributes, check }, notes) {
  if (note !== undefined) return dim(`[${notes.shown.push(note)}]`);
  if (ref !== undefined) {
    if (!notes.known.has(ref)) return null;
    const text = notes.known.get(ref);
    return dim(`[${notes.shown.includes(text) ? notes.shown.indexOf(text) + 1 : notes.shown.push(text)}]`);
  }
  if (date === undefined) return MARKS[check.trim()];
  const found = readDate(date, attributes);
  const style = found?.hasTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium", timeZone: "UTC" };
  return found && underlined(new Intl.DateTimeFormat(undefined, style).format(found.at));
}

const PATTERN = tokenPattern({ footnotes: true, dates: true, checklist: true });

function words(text, notes) {
  let shown = "";
  let from = 0;
  for (const match of text.matchAll(PATTERN)) {
    const better = extra(match.groups, notes);
    if (!better) continue;
    shown += cleanText(text.slice(from, match.index)) + better;
    from = match.index + match[0].length;
  }
  return shown + cleanText(text.slice(from));
}

const LOOKS = {
  text: ({ text }, notes) => words(text, notes),
  code: ({ text }) => yellow(cleanText(text)),
  strong: ({ text }, notes) => bold(words(text, notes)),
  em: ({ text }, notes) => italic(words(text, notes)),
  del: ({ text }, notes) => struck(words(text, notes)),
  spoiler: ({ text }, { spoilers }) => (spoilers ? swapped(cleanText(text)) : SPOILER_MASK),
  mention: ({ text, handle }, { site }) => (site ? clickable(cyan(text), `${site}/users/${handle}`) : cyan(text)),
  hashtag: ({ text, hashtag: { slug, forceTag } }, { site }) => (site ? clickable(cyan(text), `${site}/${!forceTag && Object.hasOwn(BOARDS, slug) ? "c" : "tag"}/${slug}`) : cyan(text)),
  link,
};
const inline = (text, notes) => tokenizeInline(text, { hashtags: true }).map((token) => LOOKS[token.type](token, notes)).join("");

// --- blocks

const BLOCKS = {
  code: codeLines,
  heading: ({ level, text: [text] }, notes) => [level === 1 ? bold(underlined(inline(text, notes))) : bold(inline(text, notes))],
  list: ({ text }, notes) => text.map((item) => `• ${inline(item, notes)}`),
  quote: ({ text }, notes) => text.map((line) => `${dim("│")} ${inline(line, notes)}`),
  paragraph: ({ text }, notes) => inline(text.join("\n"), notes).split("\n"),
};

const drawParts = (parts, notes) => parts.flatMap((part) => (typeof part === "string"
  ? parseBlocks(part).flatMap((block) => BLOCKS[block.kind](block, notes))
  : [bold(`▾ ${cleanText(part.summary) || "details"}`), ...drawParts(part.parts, notes).map((line) => `  ${line}`)]));

/** The lines of a text. With a `site` names, tags and links can be clicked; `isPlain` leaves its links out. Spoilers are covered first, and again when taking a footnote or a [details] out makes one. */
export function drawText(text, { spoilers = false, site, isPlain = false } = {}) {
  const { body, footnotes } = takeFootnotes(spoilers ? String(text) : maskSpoilers(text));
  const notes = { known: footnotes, shown: [], spoilers, site, isPlain };
  const lines = drawParts(splitDetails(body), notes);
  return [...lines, ...notes.shown.map((note, index) => dim(`[${index + 1}] `) + inline(note, { known: new Map(), shown: [], spoilers, site, isPlain }))];
}

// --- fitting it on the screen

const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const widthOf = (letter) => (wide.test(letter) ? 2 : 1);

/** `line` cut into pieces that fit `width`. Its looks go on in the next piece. */
export function wrap(line, width) {
  const pieces = [""];
  let looks = "";
  let used = 0;
  const next = () => {
    if (looks) pieces[pieces.length - 1] += "\u001b[0m";
    pieces.push(looks);
    used = 0;
  };
  line.replaceAll("\t", "  ").split(NOT_SEEN).forEach((part, index) => {
    if (index % 2) {
      if (!part.startsWith("\u001b]")) looks = part === "\u001b[0m" ? "" : looks + part;
      pieces[pieces.length - 1] += part;
      return;
    }
    for (const word of part.split(/(?<= )/)) {
      const cut = [...letters.segment(word)].map(({ segment }) => segment);
      const size = cut.reduce((sum, letter) => sum + widthOf(letter), 0);
      if (used && used + size > width) next();
      for (const letter of cut) {
        if (used + widthOf(letter) > width) next();
        pieces[pieces.length - 1] += letter;
        used += widthOf(letter);
      }
    }
  });
  return pieces;
}

/** `line` in pieces that fit `width`, all moved in as far as the first. */
export function fitLine(line, width) {
  const [moved] = /^ */.exec(line);
  if (moved.length > width / 2) return wrap(line, width);
  return wrap(line.slice(moved.length), width - moved.length).map((piece) => moved + piece);
}
