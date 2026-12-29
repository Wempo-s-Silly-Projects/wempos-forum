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

// A text as elements, without anything that needs a library or the reader: the
// app (index.js) and the server's painted first screen (api/first-screen.js)
// draw with the same code, so both show the same.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { HASHTAGS_MODULE, parseBlocks } from "../shared/markdown-core.js";
import { inline, inlineWithMath, noteText } from "./inline.js";
import { markupOn, splitDetails, takeFootnotes, tokenPattern } from "./markup.js";
import { plainOutboundLinks } from "./plain-links.js";

const BLOCKS = Object.freeze({
  code: ({ text }) => el("pre", { class: "post-codeblock" }, el("code", {}, text.join("\n"))),
  heading: ({ level, text: [text] }, context) => el(`h${Math.min(level + 2, 5)}`, { class: "post-heading" }, inlineWithMath(text, context)),
  list: ({ text }, context) => el("ul", { class: "md-list" }, text.map((item) => el("li", { class: "md-list-item" }, inlineWithMath(item, context)))),
  quote: ({ text }, context) => el("blockquote", { class: "post-quote" }, text.map((line) => el("p", { class: "quote-line" }, inlineWithMath(line, context)))),
  paragraph: ({ text }, context) => el("p", { class: "post-body" }, inlineWithMath(text.join("\n"), context)),
});

/** For a paragraph that may hold a player: its words around the players, without math. */
export const plainParagraph = (text, context) => el("p", { class: "post-body" }, inline(text, context));

function drawParts(parts, context, blocks) {
  const drawBlock = (block) => blocks[block.kind]?.(block, context) ?? BLOCKS[block.kind](block, context);
  return parts.flatMap((part) => (typeof part === "string" ? parseBlocks(part).flatMap(drawBlock)
    : el("details", { class: "md-details", open: part.open }, el("summary", { class: "md-details-summary" }, part.summary || t("markup.detailsSummary")),
      drawParts(part.parts, context, blocks))));
}

/**
 * { elements, context }: what's drawn, and in context what can come later
 * (boxes to tick, math, code to colour).
 *   plainLinks  a new account wrote it: its links are only text
 *   blocks      other ways to draw a kind of block; a null answer means the usual one
 */
export function drawText(text, { plainLinks = false, blocks = {} } = {}) {
  const markup = markupOn();
  const { body, footnotes } = markup.footnotes ? takeFootnotes(text) : { body: text, footnotes: new Map() };
  const context = {
    hashtags: moduleOptedIn(HASHTAGS_MODULE), typographer: markup.typographer, pattern: tokenPattern(markup), footnotes,
    notes: [], numbers: new Map(), boxes: [], math: [], coloured: [], drawn: [], plainLinks,
  };
  const elements = drawParts(markup.details ? splitDetails(body) : [body], context, blocks);
  const { notes } = context;
  if (notes.length) elements.push(el("ol", { class: "md-footnotes", "aria-label": t("markup.footnotes") }, notes.map((note) => el("li", {}, noteText(note, context)))));
  if (plainLinks) plainOutboundLinks(elements);
  return { elements, context };
}
