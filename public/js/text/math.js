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

// Math: $…$ in a line and $$…$$ on its own. Until KaTeX is there, or when it
// isn't coming, the reader sees what was typed.
import { el } from "../core/dom.js";
import { tokenizeInline } from "../shared/markdown-core.js";

export const MAX_MATH = 2000;

const isSpace = (char) => char === undefined || /\s/.test(char);
const usable = (tex) => tex.trim() !== "" && tex.length <= MAX_MATH && !tex.includes("||");

function display(text, start) {
  const close = text.indexOf("$$", start + 2);
  const tex = text.slice(start + 2, close);
  return close !== -1 && usable(tex) ? { tex, display: true, raw: `$$${tex}$$` } : null;
}

// "$5 and $10" is money: there's a space before the second $, or a number after it.
// The closing $ is remembered, so a text full of lone $ isn't searched again for
// each one. One inside `code` closes nothing.
function inLineFinder(text) {
  const closers = /`[^`]+`|(?<=[^\s\\])\$(?!\d)/g;
  let close = 0;
  return (_, start) => {
    if (isSpace(text[start + 1]) || text[start + 1] === "$") return null;
    if (close <= start) {
      closers.lastIndex = start + 1;
      let found = closers.exec(text);
      while (found && found[0] !== "$") found = closers.exec(text);
      close = found?.index ?? Infinity;
    }
    if (close - start - 1 > MAX_MATH) return null;
    const tex = text.slice(start + 1, close);
    return usable(tex) && !tex.includes("\n") ? { tex, display: false, raw: `$${tex}$` } : null;
  };
}

// The page's own reading of the text decides what a spoiler is, never a count of ||.
const spoilersIn = (text) => (text.includes("||") ? tokenizeInline(text).filter(({ type }) => type === "spoiler") : []);

/**
 * "so $x^2$ is" -> ["so ", { tex: "x^2", display: false, raw: "$x^2$" }, " is"].
 * Not in `code`, spoilers or after a backslash. A spoiler is a piece of its
 * own, so nothing before it can take its cover off.
 */
export function splitMath(text) {
  if (!text.includes("$")) return [text];
  const inLine = inLineFinder(text);
  const math = [];
  const spoilers = spoilersIn(text);
  let ahead = 0;
  const marks = /`[^`]+`|\\[\s\S]|\$\$?/g;
  for (let mark = marks.exec(text); mark; mark = marks.exec(text)) {
    if (mark[0][0] !== "$") continue;
    const start = mark.index;
    while (spoilers[ahead]?.end <= start) ahead += 1;
    const found = (mark[0] === "$$" ? display : inLine)(text, start);
    const end = start + (found?.raw.length ?? 0);
    if (!found || spoilers[ahead]?.start < end) continue;
    math.push({ start, end, part: found });
    marks.lastIndex = end;
  }
  if (math.length === 0) return [text];
  const parts = [];
  let from = 0;
  const covered = spoilers.map(({ start, end }) => ({ start, end, part: text.slice(start, end) }));
  for (const { start, end, part } of [...math, ...covered].sort((a, b) => a.start - b.start)) {
    if (start > from) parts.push(text.slice(from, start));
    parts.push(part);
    from = end;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

export const mathNode = ({ raw, display: own }) => el("span", { class: own ? "math-display" : "math-inline", text: raw });
