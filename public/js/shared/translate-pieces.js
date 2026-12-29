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

// What of a post a translator gets to see: prose. Code, addresses, @names,
// :shortcodes: and math stay as they are. The page and the Worker share this.

const KEPT = [
  "`[^`\\n]*`", // code
  "\\]\\([^)\\]\\s]*\\)", // where a link goes; its text is translated. No "]" in it: a wall of "](" would take ages
  "<?\\bhttps?:\\/\\/[^\\s<>]+>?",
  "@[A-Za-z0-9_]+",
  ":[a-z0-9_+-]+:", // :shortcodes:
  "\\$\\$[^$]*\\$\\$|\\$[^$\\n]+\\$", // math
  "!?\\[", // the start of a link or an image
].join("|");
const KEPT_BY_SERVER = new RegExp(KEPT, "g");
// One that is never closed reaches to the end of its line.
const KEPT_ON_DEVICE = new RegExp("\\|\\|.*?(?:\\|\\||$)|" + KEPT, "g");
// Quotes, headings, lists and to-dos: the marks at the start of a line.
const LINE_MARKS = /^(\s*(?:>\s?)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)?)/;
const FENCE = /^\s*(?:```|~~~)/;
const LETTER = /\p{L}/u;

const kept = (text) => ({ text, prose: false });

/** Prose without the spaces around it, which a model drops. */
function prosePieces(text) {
  const words = text.trim();
  if (!words) return [kept(text)];
  const start = text.indexOf(words);
  return [kept(text.slice(0, start)), { text: words, prose: LETTER.test(words) }, kept(text.slice(start + words.length))];
}

function linePieces(line, keptParts) {
  const [marks] = LINE_MARKS.exec(line);
  const rest = line.slice(marks.length);
  const keep = [...rest.matchAll(keptParts)];
  const ends = [0, ...keep.map((match) => match.index + match[0].length)];
  return [
    kept(marks),
    ...ends.flatMap((end, index) => [...prosePieces(rest.slice(end, keep[index]?.index)), kept(keep[index]?.[0] ?? "")]),
  ];
}

/**
 * A post as pieces { text, prose }. All texts in a row are the post again; only
 * prose is translated. A spoiler must not leak on its way to the server's
 * model, so there its whole line stays as it is. onDevice nothing goes
 * anywhere, and only the spoiler itself does.
 */
export function piecesOf(body, { onDevice = false } = {}) {
  let inCode = false;
  return body.split("\n").flatMap((line, index) => {
    const fence = FENCE.test(line);
    const asIs = fence || inCode || (!onDevice && line.includes("||"));
    if (fence) inCode = !inCode;
    return [kept(index ? "\n" : ""), ...(asIs ? [kept(line)] : linePieces(line, onDevice ? KEPT_ON_DEVICE : KEPT_BY_SERVER))];
  }).filter(({ text }) => text);
}
