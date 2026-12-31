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

// Post HTML -> the markup tree (markup.js), for forums that keep their posts
// as HTML (bbPress, Vanilla). Hand it only what visibleHtml() left: nothing
// here decides what a visitor saw.
//
// `newlines`: the old forum turned line ends into breaks (WordPress' wpautop,
// Vanilla's fixNl2Br). Without it they are spaces, as in any page.
import { readTag } from "./html-text.js";
import { decodeEntities, textOf } from "./markup.js";

/** Deeper than any real post; past it tags only add their text. */
const MAX_DEPTH = 100;
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const MARKS = { b: "B", strong: "B", i: "I", em: "I", s: "S", del: "S", strike: "S" };
const HEADING = /^h([1-6])$/;
/** How many line ends stand around these. */
const GAPS = {
  p: 2, pre: 2, table: 2, blockquote: 2, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, div: 1, ul: 1, ol: 1, li: 1, dl: 1, dt: 1, dd: 1, address: 1, article: 1, aside: 1, center: 1,
  details: 1, summary: 1, fieldset: 1, figure: 1, figcaption: 1, footer: 1, header: 1, main: 1, nav: 1, section: 1, form: 1, hr: 1,
};
const EMOJI_CLASS = /(?:^|\s)(?:emoji|emoticon|smiley|smilie|wp-smiley)(?:\s|$)/i;
const SPOILER_CLASS = /(?:^|\s)(?:spoiler|js-spoiler|bbcode-spoiler|userspoiler)(?:\s|$)/i;
const PICTURE = /^[^?#]*\.(?:jpe?g|png|gif|webp)(?:[?#]|$)/i;
const QUOTE_AUTHOR = /(?:^|\s)(?:quoteauthor|blockquote-author)(?:\s|$)/i;
/** HTML's own names for U+00A0 to U+00FF, in order, and the common rest. */
const LATIN = ("nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest " +
  "Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig " +
  "agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml").split(" ");
const NAMES = new Map([...LATIN.map((name, i) => [name, String.fromCharCode(160 + i)]),
  ["euro", "\u20ac"], ["bull", "\u2022"], ["larr", "\u2190"], ["rarr", "\u2192"], ["hearts", "\u2665"], ["sbquo", "\u201a"], ["bdquo", "\u201e"], ["lsaquo", "\u2039"], ["rsaquo", "\u203a"],
  ["ensp", "\u2002"], ["emsp", "\u2003"], ["thinsp", "\u2009"], ["zwnj", "\u200c"], ["zwj", "\u200d"], ["OElig", "\u0152"], ["oelig", "\u0153"], ["Scaron", "\u0160"], ["scaron", "\u0161"]]);

/** In one go: "&amp;eacute;" is the text "&eacute;". */
export function htmlText(s) {
  return s.includes("&") ? s.replace(/&(?:#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m) => NAMES.get(m.slice(1, -1)) ?? decodeEntities(m)) : s;
}

const node = (tag, value = "", attrs = {}) => ({ tag, value, attrs, children: [] });

class Builder {
  root = node("");
  frames = [{ name: "", el: null, pre: false }];
  /** Tags past MAX_DEPTH, so their end tags close nothing else. */
  over = new Map();
  /** Line ends at the end of what is written so far. */
  trail = 2;
  afterBreak = false;
  newlines;
  constructor(newlines) {
    this.newlines = newlines;
  }

  /** The element text goes into now. */
  get into() {
    return this.frames.findLast((frame) => frame.el)?.el ?? this.root;
  }

  get inPre() {
    return this.frames.at(-1).pre;
  }

  /** Lists and tables only keep their own parts, so anything else in them
   *  gets a part of its own. */
  push(child) {
    let into = this.into;
    if (into.tag === "LIST" && child.tag !== "LI") into = this.part(into, "LI");
    else if (into.tag === "TABLE" && child.tag !== "TR") into = this.part(this.part(into, "TR"), "TD");
    else if (into.tag === "TR" && child.tag !== "TD") into = this.part(into, "TD");
    into.children.push(child);
  }

  part(into, tag) {
    const made = node(tag);
    into.children.push(made);
    return made;
  }

  text(raw) {
    let s = raw;
    if (this.inPre) {
      this.push(htmlText(s));
      this.trail = 0;
      return;
    }
    if (this.newlines) {
      s = s.replace(/\r\n?/g, "\n");
      if (this.afterBreak) s = s.replace(/^[ \t]*\n/, "");
      s = s.replace(/(?<![ \t])[ \t]*\n[ \t]*/g, "\n");
    } else {
      s = s.replace(/[ \t\r\n\f]+/g, " ");
      if (this.trail > 0) s = s.replace(/^ /, "");
    }
    if (s === "" || (/^\s*$/.test(s) && ["LIST", "TABLE", "TR"].includes(this.into.tag))) return;
    this.afterBreak = false;
    let ends = 0;
    while (s[s.length - 1 - ends] === "\n") ends += 1;
    this.trail = ends === s.length ? this.trail + ends : ends;
    this.push(htmlText(s));
  }

  /** At least `n` line ends before what comes next. */
  gap(n) {
    if (this.inPre || ["LIST", "TABLE", "TR"].includes(this.into.tag)) return;
    if (this.trail < n) this.push("\n".repeat(n - this.trail));
    this.trail = Math.max(this.trail, n);
  }

  open(tag) {
    const { name } = tag;
    if (name === "br") {
      this.push("\n");
      this.trail += 1;
      this.afterBreak = true;
      return;
    }
    this.gap(GAPS[name] ?? 0);
    this.afterBreak = false;
    if (name === "img") this.picture(tag);
    if (["iframe", "embed", "source", "audio", "video"].includes(name)) this.player(tag.attrs.get("src"));
    if (name === "object") this.player(tag.attrs.get("data"));
    if (VOID.has(name)) return;
    // A new item ends the last one, though nobody typed </li>.
    if (name === "li") this.closeInside("li", "LIST");
    if (name === "tr") this.closeInside("tr", "TABLE");
    if (name === "td" || name === "th") for (const cell of ["td", "th"]) this.closeInside(cell, "TR");
    if (this.frames.length > MAX_DEPTH) {
      this.over.set(name, (this.over.get(name) ?? 0) + 1);
      return;
    }
    const el = this.elementFor(tag);
    if (el) this.push(el);
    this.frames.push({ name, el, pre: this.inPre || name === "pre" });
    if (["LI", "TD", "QUOTE", "CODE"].includes(el?.tag)) this.trail = 2;
  }

  picture({ attrs }) {
    const alt = attrs.get("alt") ?? "";
    if (EMOJI_CLASS.test(attrs.get("class") ?? "") && alt !== "") this.push(alt);
    else this.push(node("IMG", "", { src: attrs.get("src") || attrs.get("data-src") || "", alt }));
    this.trail = 0;
  }

  player(src) {
    if (src) this.push(node("MEDIA", "embed", { url: src.startsWith("//") ? `https:${src}` : src }));
  }

  elementFor({ name, attrs }) {
    if (this.inPre) return null;
    const heading = HEADING.exec(name);
    const looks = attrs.get("class") ?? "";
    if (heading) return node("HEADING", heading[1]);
    if (MARKS[name]) return node(MARKS[name]);
    if (SPOILER_CLASS.test(looks)) return node("SPOILER");
    if (QUOTE_AUTHOR.test(looks)) return node("BYLINE");
    if (name === "blockquote") return node("QUOTE", "", { author: attrs.get("rel") ?? "" });
    if (name === "a" && attrs.get("href")) return node("URL", "", { url: attrs.get("href") });
    if (name === "pre") return node("CODE");
    if (name === "code") return node("ICODE");
    if (name === "summary") return node("B");
    if (name === "ul" || name === "ol") return node("LIST", name === "ol" ? "1" : "");
    // An item without a list is just a line.
    if (name === "li") return this.into.tag === "LIST" ? node("LI") : null;
    if (name === "table") return node("TABLE");
    if (name === "tr") return this.into.tag === "TABLE" ? node("TR") : null;
    if (name === "td" || name === "th") return this.into.tag === "TR" ? node("TD") : null;
    return null;
  }

  /** Ends the last open `name`, unless a list or table of its own starts in
   *  between. */
  closeInside(name, wall) {
    for (let i = this.frames.length - 1; i > 0; i -= 1) {
      if (this.frames[i].name === name) return void this.endAt(i);
      if (this.frames[i].el?.tag === wall) return;
    }
  }

  close(name) {
    const over = this.over.get(name) ?? 0;
    if (over > 0) {
      this.over.set(name, over - 1);
      return;
    }
    const at = this.frames.findLastIndex((frame) => frame.name === name);
    if (at > 0) this.endAt(at);
    this.gap(GAPS[name] ?? 0);
  }

  endAt(index) {
    const closed = this.frames.splice(index);
    for (const { el } of closed) {
      if (el?.tag === "BYLINE") this.byline(el);
      // Code over more lines is a block, whatever the tag says.
      if (el?.tag === "ICODE" && textOf(el.children).trim().includes("\n")) el.tag = "CODE";
      if (["LIST", "TABLE", "QUOTE", "CODE"].includes(el?.tag)) this.trail = 0;
    }
  }

  /** "Sam said:" on top of a quote is whose quote it is. */
  byline(el) {
    const quote = this.frames.findLast((frame) => frame.el?.tag === "QUOTE")?.el;
    if (!quote) return;
    const link = el.children.find((child) => child.tag === "URL");
    quote.attrs.author ||= textOf(el.children).replace(/\s+/g, " ").trim().replace(/ ?(?:said|wrote)? ?:$/i, "");
    if (link) quote.attrs.link = link.attrs.url;
    el.children = [];
    this.trail = 2;
  }
}

export function htmlTree(html, { newlines = false } = {}) {
  const build = new Builder(newlines);
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    const to = lt < 0 ? html.length : lt;
    if (to > i) build.text(html.slice(i, to));
    if (lt < 0) break;
    const tag = readTag(html, lt);
    if (tag === "open") break;
    if (tag === "text") {
      build.text("<");
      i = lt + 1;
      continue;
    }
    i = tag.end;
    if (tag.closing) build.close(tag.name);
    else build.open(tag);
  }
  build.endAt(1);
  return build.root.children;
}

/** An address as the old page meant it, or "" when that can't be told. */
export function fullAddress(address, base) {
  const a = address.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(a)) return a;
  if (a.startsWith("//")) return `https:${a}`;
  if (base === undefined || a === "" || a.startsWith("#")) return "";
  try {
    return new URL(a, `${base}/`).href;
  } catch {
    return "";
  }
}

/** Links and pictures with their whole address. `take(url, node)`: is this
 *  picture the forum's own? Then it's attached instead, and leaves the text.
 *  A quote keeps the words of a picture, not another copy. */
export function withAddresses(nodes, base, take, quoted = false) {
  return nodes.flatMap((el) => {
    if (typeof el === "string") return [el];
    if (el.tag === "IMG") {
      const src = fullAddress(el.attrs.src ?? "", base);
      if (src === "") return el.attrs.alt ? [el.attrs.alt] : [];
      if (quoted) return [src.startsWith("data:") ? "(image)" : src];
      return take(src, el) ? [] : [{ ...el, attrs: { ...el.attrs, src } }];
    }
    const url = el.tag === "URL" ? fullAddress(el.attrs.url ?? "", base) : "";
    // A small picture that opens the big one: the big one comes.
    if (!quoted && PICTURE.test(url) && el.children.some((child) => child.tag === "IMG") && textOf(el.children).trim() === "" && take(url, el)) return [];
    const children = withAddresses(el.children, base, take, quoted || el.tag === "QUOTE");
    if (el.tag !== "URL") return [{ ...el, children }];
    // Its picture is attached, so the link around it has nothing to show.
    if (children.length === 0 && el.children.length > 0) return [];
    return [{ ...el, attrs: { ...el.attrs, url }, children }];
  });
}

const HIDE_TAG = /\[(\/?)([a-z0-9_-]{1,40})(?:[=\s][^[\]]{0,200})?\]/gi;

/** "[hide]...[/hide]" and its like cut out of text that isn't BBCode: add-ons
 *  read those codes in HTML and markdown posts too. A code without its end
 *  tag is typed text. */
export function withoutHideCodes(text, codes) {
  const tags = [...text.matchAll(HIDE_TAG)].filter((m) => codes.hides(m[2].toUpperCase()));
  const open = [];
  const cuts = [];
  for (const m of tags) {
    if (m[1] === "") {
      open.push(m);
      continue;
    }
    const at = open.findLastIndex((start) => start[2].toLowerCase() === m[2].toLowerCase());
    if (at >= 0) cuts.push([open.splice(at)[0].index, m.index + m[0].length]);
  }
  const hidden = [];
  let out = "";
  let at = 0;
  for (const [from, to] of cuts.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    if (to <= at) continue;
    out += text.slice(at, Math.max(at, from));
    hidden.push(text.slice(Math.max(at, from), to));
    at = to;
  }
  return { text: out + text.slice(at), hidden };
}

/** The addresses in a piece of HTML that was cut, so its pictures stay out. */
export function addressesIn(html, base) {
  return [...html.matchAll(/\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi)].flatMap((m) => {
    const typed = decodeEntities(m[1]);
    return [typed, fullAddress(typed, base)].filter(Boolean);
  });
}
