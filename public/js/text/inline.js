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

// The inside of a line: bold, code, spoilers, links, mentions, emoji, math and
// the extra markup. shared/markdown-core.js finds them; here they become
// elements.
import { BOARD_SLUGS, boardLabel } from "../core/boards.js";
import { el } from "../core/dom.js";
import { customEmoji } from "../core/emoji.js";
import { currentLocale, t } from "../core/i18n.js";
import { tokenizeInline } from "../shared/markdown-core.js";
import { shortcodePicture } from "../shared/shortcodes.js";
import { nicer, readDate } from "./markup.js";
import { mathNode, splitMath } from "./math.js";

const MAX_FOOTNOTES = 50;

// --- spoilers

function reveal(event) {
  const spoiler = event.currentTarget;
  if (spoiler.getAttribute("role") !== "button" || (event.type === "keydown" && !["Enter", " "].includes(event.key))) return;
  event.preventDefault();
  event.stopPropagation();
  spoiler.classList.add("spoiler-revealed");
  for (const name of ["role", "aria-label", "aria-expanded"]) spoiler.removeAttribute(name);
  // Not a button anymore, but the keyboard stays where it is.
  spoiler.tabIndex = -1;
}

const spoiler = ({ text }) => el("span", {
  class: "spoiler", role: "button", tabindex: "0", "aria-expanded": "false", "aria-label": t("markdown.spoiler"),
  on: { click: reveal, keydown: reveal },
}, text);

// --- links

function link({ text, href, internal }) {
  return el("a", internal ? { href, rel: "internal" } : { href, target: "_blank", rel: "noopener noreferrer" }, text);
}

/** "#help" goes to the board, any other name to the tag; "#help::tag" is always the tag. */
export function hashtagTarget({ slug, typed, forceTag }) {
  if (forceTag || !BOARD_SLUGS.includes(slug)) {
    return { kind: "tag", href: `/tag/${slug}`, text: `#${typed}`, label: t("tags.pageTitle", { label: slug }) };
  }
  const name = boardLabel(slug);
  return { kind: "board", href: `/c/${slug}`, text: `#${name}`, label: t("hashtags.boardLink", { name }) };
}

function hashtag({ hashtag: found }) {
  const { kind, href, text, label } = hashtagTarget(found);
  return el("a", { href, class: "hashtag", data: { kind }, "aria-label": label }, text);
}

// --- the extra markup

function footnote(id, text, context) {
  const known = id === null ? undefined : context.numbers.get(id);
  if (known === undefined && context.notes.length >= MAX_FOOTNOTES) return null;
  const number = known ?? context.notes.push(text);
  if (id !== null) context.numbers.set(id, number);
  const note = el("span", { class: "footnote-inline", hidden: true }, noteText(text, context));
  const button = el("button", {
    type: "button", class: "footnote-button", "aria-label": t("markup.footnoteLabel", { n: number }), "aria-expanded": "false",
    on: {
      click() {
        note.hidden = !note.hidden;
        button.setAttribute("aria-expanded", String(!note.hidden));
      },
    },
  }, String(number));
  return el("sup", { class: "footnote-ref" }, button, note);
}

function localDate(typed) {
  const date = readDate(typed.date, typed.attributes);
  if (!date) return null;
  const style = date.hasTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium", timeZone: "UTC" };
  return el("time", {
    class: "local-date", datetime: new Date(date.at).toISOString(), title: t("markup.localDateTitle", { when: date.raw, zone: date.timeZone }),
  }, new Intl.DateTimeFormat(currentLocale(), style).format(date.at));
}

/** [X] is ticked for good. */
function checkbox(mark, context) {
  const done = mark !== "";
  const box = el("input", {
    type: "checkbox", class: mark === "X" ? "md-checkbox is-permanent" : "md-checkbox", checked: done, disabled: true,
    "aria-label": t(done ? "markup.checkDone" : "markup.checkTodo"),
  });
  context.boxes.push({ box, mark });
  return box;
}

function extra({ note, ref, date, attributes, check }, context) {
  if (note !== undefined) return footnote(null, note, context);
  if (ref !== undefined) return context.footnotes.has(ref) ? footnote(ref, context.footnotes.get(ref), context) : null;
  return date === undefined ? checkbox(check.trim(), context) : localDate({ date, attributes });
}

function words(text, context) {
  const plain = context.typographer ? nicer : (same) => same;
  const parts = [];
  let from = 0;
  for (const match of context.pattern ? text.matchAll(context.pattern) : []) {
    const node = extra(match.groups, context);
    if (!node) continue;
    if (match.index > from) parts.push(plain(text.slice(from, match.index)));
    parts.push(node);
    from = match.index + match[0].length;
  }
  return from < text.length ? [...parts, plain(text.slice(from))] : parts;
}

// --- emoji

function emoji(name) {
  const own = shortcodePicture(name);
  const src = own ?? customEmoji(name);
  return src && el("img", { src, alt: `:${name}:`, class: own && name.endsWith("_flag") ? "emoji-flag" : "emoji-custom" });
}

function withEmoji(text, context) {
  const parts = [];
  let from = 0;
  for (const match of text.matchAll(/:([a-z0-9_]+):/g)) {
    const picture = emoji(match[1]);
    if (!picture) continue;
    parts.push(words(text.slice(from, match.index), context), picture);
    from = match.index + match[0].length;
  }
  return [...parts, words(text.slice(from), context)];
}

const NODES = Object.freeze({
  text: ({ text }, context) => withEmoji(text, context),
  code: ({ text }) => el("code", {}, text),
  strong: ({ text }, context) => el("strong", {}, words(text, context)),
  em: ({ text }, context) => el("em", {}, words(text, context)),
  del: ({ text }, context) => el("del", {}, words(text, context)),
  mention: ({ text, handle }) => el("a", { href: `/users/${handle}`, class: "mention" }, text),
  spoiler, link, hashtag,
});

/**
 * One line, or a few, as a list of nodes and strings. context:
 *   hashtags, typographer   on or off
 *   pattern                 tokenPattern() of the extra markup
 *   footnotes               what "[^id]" stands for
 *   notes, numbers, boxes, math   filled in on the way
 */
export const inline = (text, context) => tokenizeInline(text, context).flatMap((token) => NODES[token.type](token, context)).flat();

/** Inside a footnote there's no other footnote, box or date. */
export const noteText = (text, { hashtags }) => inline(text, { hashtags });

/** inline, with $math$ in it. KaTeX comes for what's in context.math. */
export const inlineWithMath = (text, context) => splitMath(text).flatMap((part) => {
  if (typeof part === "string") return inline(part, context);
  const node = mathNode(part);
  context.math.push({ ...part, node });
  return node;
});
