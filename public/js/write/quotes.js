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

// Quoting somebody: "> @name: what they said" goes on top of your reply. When
// you've selected a part of their post, only that part.
import { main } from "../core/dom.js";
import { state } from "../core/state.js";
import { SPOILER_MASK } from "../shared/markdown-core.js";
import { replaceRange } from "./field.js";
import { oneLine } from "./snippet.js";

const LONGEST = 120;
const CARD = "article.post-card";
const TEXTS = ".post-body, .post-heading, .md-list, .post-quote, .post-codeblock";

export function quoteLine(name, text) {
  const line = oneLine(text);
  return `> @${oneLine(name)}: ${line.length > LONGEST ? `${line.slice(0, LONGEST)}…` : line}\n`;
}

const elementAt = (node) => (node instanceof Element ? node : node.parentElement);
const isIn = (node, card) => elementAt(node)?.closest(TEXTS)?.closest(CARD) === card;

// The words in it, without the buttons ("copy"), and with every spoiler
// covered, also one this reader opened.
function words(root) {
  return [...root.childNodes].map((node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.data;
    if (!(node instanceof Element) || node.tagName === "BUTTON") return "";
    return node.matches(".spoiler") ? SPOILER_MASK : ` ${words(node)} `;
  }).join("");
}

/** What's selected in this card's own text, on one line, or "". */
export function selectedIn(card) {
  const selection = document.getSelection();
  if (!card || !selection?.rangeCount || selection.isCollapsed) return "";
  const range = selection.getRangeAt(0);
  if (!isIn(range.startContainer, card) || !isIn(range.endContainer, card)) return "";
  if (elementAt(range.commonAncestorContainer).closest(".spoiler")) return SPOILER_MASK;
  return oneLine(words(range.cloneContents()));
}

function quote(button) {
  const { quoteUsername, quoteSnippet = "" } = button.dataset;
  const replies = [...main().querySelectorAll('form[data-form="reply"]')];
  const page = String(state.page.id);
  // The small box under a reply is the one you opened last, so it goes first.
  const form = replies.find((box) => box.closest("[data-reply-composer-for]")) ?? replies.find(({ dataset }) => [dataset.threadId, dataset.postId].includes(page));
  if (!form) return;
  const field = form.elements.body;
  replaceRange(field, 0, 0, quoteLine(quoteUsername, selectedIn(button.closest(CARD)) || quoteSnippet));
  form.scrollIntoView({ block: "nearest" });
}

export const ACTIONS = { quote };
