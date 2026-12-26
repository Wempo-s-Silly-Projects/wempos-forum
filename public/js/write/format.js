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

// What the formatting buttons do to the text. Each plan is { start, end,
// text, select }: put `text` over start..end, then select that part.
import { replaceRange } from "./field.js";

const around = (mark) => (value, start, end) => {
  const picked = value.slice(start, end);
  if (isInside(value, start, end, mark)) {
    const from = start - mark.length;
    return { start: from, end: end + mark.length, text: picked, select: [from, from + picked.length] };
  }
  const from = start + mark.length;
  return { start, end, text: mark + picked + mark, select: [from, from + picked.length] };
};

// Pressing the button again takes the marks away. The one star of *this* isn't
// half of the two around **this**.
function isInside(value, start, end, mark) {
  if (value.slice(Math.max(0, start - mark.length), start) !== mark || value.slice(end, end + mark.length) !== mark) return false;
  return mark !== "*" || /\**$/.exec(value.slice(0, start))[0].length !== 2;
}

const inFront = (mark) => (value, start, end) => {
  const from = value.lastIndexOf("\n", start - 1) + 1;
  const next = value.indexOf("\n", end);
  const to = next === -1 ? value.length : next;
  const text = value.slice(from, to).split("\n").map((line) => mark + line).join("\n");
  return { start: from, end: to, text, select: [from, from + text.length] };
};

const ADDRESS = "https://";
function link(value, start, end) {
  const label = value.slice(start, end);
  // With words picked the address comes next, without any the words do.
  const from = label ? start + label.length + 3 : start + 1;
  return { start, end, text: `[${label}](${ADDRESS})`, select: [from, label ? from + ADDRESS.length : from] };
}

const FENCE = "```";
function codeBlock(value, start, end) {
  const picked = value.slice(start, end);
  const opening = `${start > 0 && value[start - 1] !== "\n" ? "\n" : ""}${FENCE}\n`;
  const closing = `\n${FENCE}${end < value.length && value[end] !== "\n" ? "\n" : ""}`;
  const from = start + opening.length;
  return { start, end, text: opening + picked + closing, select: [from, from + picked.length] };
}

/** In the toolbar's order. key: with Ctrl or Cmd. */
export const FORMATS = Object.freeze([
  { kind: "bold", icon: "letter-b", key: "b", plan: around("**") },
  { kind: "italic", icon: "italic", key: "i", plan: around("*") },
  { kind: "strike", icon: "strikethrough", plan: around("~~") },
  { kind: "code", icon: "code", plan: around("`") },
  { kind: "spoiler", icon: "eye-off", plan: around("||") },
  { kind: "link", icon: "link", key: "k", plan: link },
  { kind: "quote", icon: "text-quote", plan: inFront("> ") },
  { kind: "list", icon: "list", plan: inFront("- ") },
  { kind: "heading", icon: "heading-1", plan: inFront("# ") },
  { kind: "codeBlock", icon: "square-code", plan: codeBlock },
]);

export function format(field, { plan }) {
  const { start, end, text, select } = plan(field.value, field.selectionStart, field.selectionEnd);
  replaceRange(field, start, end, text, select);
}
