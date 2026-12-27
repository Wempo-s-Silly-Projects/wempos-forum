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

// What somebody wrote, as page elements: posts, replies, profiles, rules. HTML
// in it stays text. What needs a library comes a moment later (highlight.js,
// rich.js, players.js); the page is complete without.
import { on } from "../core/bus.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { HASHTAGS_MODULE, parseBlocks } from "../shared/markdown-core.js";
import { letTick } from "./checklist.js";
import { codeBlock } from "./code.js";
import { withPlayers } from "./embeds.js";
import { inline, inlineWithMath, noteText } from "./inline.js";
import { guardLinks } from "./link-guard.js";
import { markupOn, splitDetails, takeFootnotes, tokenPattern } from "./markup.js";
import { fillPictures } from "./pictures.js";
import { hasPlainLinks, plainOutboundLinks } from "./plain-links.js";

const LONG_CHARACTERS = 900;
const LONG_LINES = 14;

function paragraph(text, context) {
  const players = !context.plainLinks && withPlayers(text, (run) => el("p", { class: "post-body" }, inline(run, context)));
  return players || el("p", { class: "post-body" }, inlineWithMath(text, context));
}

const BLOCKS = Object.freeze({
  code: (block, context) => codeBlock(block, context),
  heading: ({ level, text: [text] }, context) => el(`h${Math.min(level + 2, 5)}`, { class: "post-heading" }, inlineWithMath(text, context)),
  list: ({ text }, context) => el("ul", { class: "md-list" }, text.map((item) => el("li", { class: "md-list-item" }, inlineWithMath(item, context)))),
  quote: ({ text }, context) => el("blockquote", { class: "post-quote" }, text.map((line) => el("p", { class: "quote-line" }, inlineWithMath(line, context)))),
  paragraph: ({ text }, context) => paragraph(text.join("\n"), context),
});

const drawBlocks = (body, context) => parseBlocks(body).flatMap((block) => BLOCKS[block.kind](block, context));

const drawParts = (parts, context) => parts.flatMap((part) => (typeof part === "string" ? drawBlocks(part, context)
  : el("details", { class: "md-details", open: part.open }, el("summary", { class: "md-details-summary" }, part.summary || t("markup.detailsSummary")),
    drawParts(part.parts, context))));

// Late, and only when there's something for it to do.
function finish({ coloured, drawn, math }) {
  const later = (work) => work.catch((error) => console.warn("Left as text:", error));
  if (coloured.length) later(import("./highlight.js").then(({ colour }) => colour(coloured)));
  if (drawn.length || math.length) later(import("./rich.js").then(({ enrich }) => enrich({ drawn, math })));
}

function draw(text, checklist, plainLinks) {
  const markup = markupOn();
  const { body, footnotes } = markup.footnotes ? takeFootnotes(text) : { body: text, footnotes: new Map() };
  const context = {
    hashtags: moduleOptedIn(HASHTAGS_MODULE), typographer: markup.typographer, pattern: tokenPattern(markup), footnotes,
    notes: [], numbers: new Map(), boxes: [], math: [], coloured: [], drawn: [], plainLinks,
  };
  const elements = drawParts(markup.details ? splitDetails(body) : [body], context);
  const { notes, boxes } = context;
  if (notes.length) elements.push(el("ol", { class: "md-footnotes", "aria-label": t("markup.footnotes") }, notes.map((note) => el("li", {}, noteText(note, context)))));
  if (checklist && boxes.length) letTick(boxes, checklist);
  if (plainLinks) plainOutboundLinks(elements);
  finish(context);
  return elements;
}

/** Long enough to be folded in a feed. */
export const isLong = (text) => text.length > LONG_CHARACTERS || text.split("\n").length > LONG_LINES;

function folded(id, elements) {
  const content = el("div", { class: "post-body-fold-content", id: `post-body-fold-${id}` }, elements);
  const toggle = el("button", { type: "button", class: "button button-quiet post-fold-toggle", "aria-controls": content.id });
  const box = el("div", { class: "post-body-fold" }, content, toggle);
  const setFolded = (closed) => {
    box.dataset.folded = String(closed);
    toggle.setAttribute("aria-expanded", String(!closed));
    toggle.textContent = t(closed ? "longPost.showMore" : "longPost.showLess");
  };
  toggle.addEventListener("click", () => setFolded(box.dataset.folded === "false"));
  // Tab can land on a link in the part you don't see.
  content.addEventListener("focusin", () => setFolded(false));
  setFolded(true);
  return box;
}

/**
 * The elements for a text.
 *   checklist  { postId, body }: the reader wrote this post and may tick its boxes
 *   author     who wrote it: a new account's links are only text
 *   fold       a post's id: when the text is long, answers one box that opens and closes
 */
export function renderText(text, { checklist = null, author = null, fold = null } = {}) {
  const typed = String(text ?? "");
  let elements;
  try {
    elements = draw(typed, checklist, hasPlainLinks(author));
  } catch (error) {
    // Never a broken page over what somebody typed.
    console.error("This text is shown as it was typed:", error);
    elements = [el("p", { class: "post-body" }, typed)];
  }
  return fold !== null && isLong(typed) ? [folded(fold, elements)] : elements;
}

export default {
  modules: [[() => import("./lightbox.js"), { actions: ["expand-attachment"] }]],
  onStart() {
    guardLinks();
    // The post card leaves a box where its pictures go.
    on("place", (what, box, post) => { if (what === "attachments") fillPictures(box, post); });
  },
};
