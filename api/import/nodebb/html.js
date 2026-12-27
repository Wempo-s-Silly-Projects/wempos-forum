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

// The HTML of a NodeBB post -> forum markup. Only text work, no DOM: a small
// forgiving parser builds a tree, which is turned into the tree the phpBB and
// XenForo readers use, and their renderTree writes the markup. What comes out is
// text for a post, never HTML.
//
// "@name said in ...:" and the quote after it become one quote. Emoji pictures
// become their text. The forum's own pictures come along; one from elsewhere
// stays a link, and is listed.
import { hiddenPartItems, imageType } from "../../../public/js/import-readers/common.js";
import { visibleHtml } from "../../../public/js/import-readers/html-text.js";
import { decodeEntities, renderTree, textOf } from "../../../public/js/import-readers/markup.js";

const NEVER_CLOSED = ["br", "img", "hr", "input", "wbr", "source", "meta", "link", "col", "area", "embed", "track"];
const NOT_WORDS = ["script", "style", "noscript", "template", "svg", "math", "button", "textarea", "select"];
const PLAYERS = ["iframe", "video", "audio", "object"];
const TABLE_PARTS = ["thead", "tbody", "tfoot"];
const SAME_HERE = ["strong", "b", "em", "i", "del", "s", "strike", "li", "table", "tr", "td", "th"];
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
const SAID = /^\s*@([^\s:]+)\s+said(?:\s+in\s+[\s\S]*)?:\s*$/;
const MAX_DEPTH = 40;
const DETAIL_MAX = 300;

// The old forum's HTML isn't trusted, so these take time in step with its
// length: an unclosed comment runs to the end, as in a browser, a tag's name
// can't be split, and attributes stop at the next "<".
const TAG = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*(?:>|$)|<\/?([A-Za-z][A-Za-z0-9-]*)(?![A-Za-z0-9-])((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

const node = (tag, children, attrs = {}, value = "") => ({ tag, value, attrs, children });
const isTag = (item, tag) => typeof item === "object" && item.tag === tag;

// ---- HTML -> a tree with lower-case tags ----

function attributesOf(text) {
  const attrs = {};
  for (const [, name, double, single, bare] of text.matchAll(ATTRIBUTE)) {
    const key = name.toLowerCase();
    if (!Object.hasOwn(attrs, key)) attrs[key] = decodeEntities(double ?? single ?? bare ?? "");
  }
  return attrs;
}

/** Forgiving: a stray end tag is ignored, an unclosed tag closes at the end. */
function parse(html) {
  const root = node("#root", []);
  let open = [root];
  let skipping = null; // inside a <script> and the like
  let from = 0;
  const addText = (raw) => {
    if (!raw || skipping) return;
    const text = decodeEntities(raw);
    open.at(-1).children.push(open.some(({ tag }) => tag === "pre") ? text : text.replace(/\s+/g, " "));
  };
  for (const match of html.matchAll(TAG)) {
    const [whole, name = "", attrs = ""] = match;
    addText(html.slice(from, match.index));
    from = match.index + whole.length;
    const tag = name.toLowerCase();
    const isEnd = whole.startsWith("</");
    const closesItself = whole.endsWith("/>");
    if (!tag) continue; // a comment
    if (skipping) {
      if (isEnd && tag === skipping) skipping = null;
    } else if (isEnd) {
      const at = open.findLastIndex((parent) => parent.tag === tag);
      if (at > 0) open = open.slice(0, at);
    } else if (NOT_WORDS.includes(tag)) {
      if (!closesItself) skipping = tag;
    } else {
      // A paragraph can't hold another one.
      if (tag === "p" && open.at(-1).tag === "p") open.pop();
      const item = node(tag, [], attributesOf(attrs));
      open.at(-1).children.push(item);
      if (!NEVER_CLOSED.includes(tag) && !closesItself && open.length < MAX_DEPTH) open.push(item);
    }
  }
  addText(html.slice(from));
  return root.children;
}

// ---- that tree -> the readers' tree ----
// `post` = { baseUrl, postId, place, images, missing }; the last two fill up.

function addressOf(href = "", { baseUrl }) {
  const typed = href.trim();
  return !typed || /^(javascript|data|vbscript):/i.test(typed) ? null : URL.parse(typed, `${baseUrl}/`);
}

function lose(post, kind, reason, detail) {
  post.missing.push({ kind, reason, sourceId: post.postId, place: post.place, detail: detail.slice(0, DETAIL_MAX) });
}

function fileName(url) {
  const last = url.pathname.split("/").findLast(Boolean) ?? "image";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function picture({ attrs }, post) {
  const isEmoji = /\bemoji\b/.test(attrs.class ?? "") || attrs.src?.includes("/plugins/nodebb-plugin-emoji/");
  if (isEmoji) return [attrs.alt ?? attrs.title ?? ""];
  const url = addressOf(attrs.src, post);
  if (!url) {
    lose(post, "image", "unsupported", "inline picture with no address");
    return [];
  }
  if (url.origin === new URL(post.baseUrl).origin) {
    const filename = fileName(url);
    const contentType = imageType("", filename);
    post.images.push({ sourceId: `${post.postId}:img${post.images.length + 1}`, url: url.href, filename, size: 0, ...(contentType ? { contentType } : {}) });
    return [];
  }
  lose(post, "image", "unsupported", url.href);
  return SAFE_LINK.test(url.href) ? [node("URL", [attrs.alt?.trim() || url.href], { url: url.href })] : [];
}

function link(item, post) {
  const inside = convertAll(item.children, post);
  // A mention links to the old profile: only "@name" is worth keeping.
  if (item.attrs.class?.includes("plugin-mentions")) return [textOf(inside)];
  const url = addressOf(item.attrs.href, post);
  return url ? [node("URL", inside, { url: url.href })] : inside;
}

function codeBlock(item) {
  const code = item.children.find((child) => isTag(child, "code")) ?? item;
  const lang = /(?:^|\s)(?:language|lang)-([A-Za-z0-9_+-]+)/.exec(code.attrs.class ?? item.attrs.class ?? "")?.[1];
  return [node("CODE", [textOf(item.children)], lang ? { lang } : {})];
}

function player({ tag, attrs }, post) {
  const address = addressOf(attrs.src ?? attrs.data, post)?.href ?? tag;
  lose(post, "embed", "embed", address);
  return SAFE_LINK.test(address) ? [`\n${address}\n`] : [];
}

const CONVERT = {
  br: () => ["\n"],
  hr: () => ["\n\n"],
  img: picture,
  a: link,
  pre: codeBlock,
  code: (item) => [node("ICODE", [textOf(item.children)])],
  blockquote: (item, post) => [node("QUOTE", convertAll(item.children, post))],
  ul: (item, post) => [node("LIST", convertAll(item.children, post))],
  ol: (item, post) => [node("LIST", convertAll(item.children, post), {}, "1")],
  p: (item, post) => [node("P", convertAll(item.children, post))],
  div: (item, post) => [node("P", convertAll(item.children, post))],
};

function convertOne(item, post) {
  const { tag, children } = item;
  if (Object.hasOwn(CONVERT, tag)) return CONVERT[tag](item, post);
  if (PLAYERS.includes(tag)) return player(item, post);
  const inside = convertAll(children, post);
  if (/^h[1-6]$/.test(tag)) return [node("HEADING", inside, {}, tag.slice(1))];
  if (SAME_HERE.includes(tag)) return [node(tag.toUpperCase(), inside)];
  return TABLE_PARTS.includes(tag) ? inside.filter((child) => typeof child !== "string") : inside;
}

/** The quote after "@name said in ...:", with the name in front of its first words. */
function quoteBy(name, quote, post) {
  const inside = convertAll(quote.children, post);
  const lead = `@${name}: `;
  const first = inside.findIndex((child) => isTag(child, "P"));
  return node("QUOTE", first < 0 ? [lead, ...inside]
    : inside.with(first, node("P", [lead, ...inside[first].children])));
}

const isBlank = (item) => typeof item === "string" && !item.trim();

function convertAll(items, post) {
  const out = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (typeof item === "string") {
      // A picture taken out leaves the spaces around it behind.
      const text = typeof out.at(-1) === "string" && /[ \n]$/.test(out.at(-1)) ? item.replace(/^ +/, "") : item;
      if (text) out.push(text);
      continue;
    }
    const said = isTag(item, "p") && SAID.exec(textOf(item.children))?.[1];
    const next = said ? items.findIndex((other, at) => at > index && !isBlank(other)) : -1;
    if (next > 0 && isTag(items[next], "blockquote")) {
      out.push(quoteBy(said, items[next], post));
      index = next;
    } else {
      out.push(...convertOne(item, post));
    }
  }
  return out;
}

/** A script or a style never had words in it, so the owner doesn't need to hear of it. */
const hadWords = (part) => !/^<(?:script|style)\b/i.test(part);

/** One post's HTML -> { body, images, missing }. */
export function convertHtml(html, { baseUrl, postId, place }) {
  const post = { baseUrl, postId, place, images: [], missing: [] };
  const { text, hidden } = visibleHtml(html);
  const body = renderTree(convertAll(parse(text), post)).text;
  return { body, images: post.images, missing: [...post.missing, ...hiddenPartItems(hidden.filter(hadWords).length, postId, place)] };
}
