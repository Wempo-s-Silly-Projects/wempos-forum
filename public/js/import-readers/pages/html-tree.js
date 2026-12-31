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

// A saved page as a small tree, for the readers of dead forums (pages/).
// It runs in the owner's browser and in Node, never shows anything, and never
// runs a script. Browsers repair broken pages in a thousand ways; this repairs
// the ways old forum themes break them: unclosed <li>, <p>, <td> and <tr>,
// crossed <b><i></b></i>, stray end tags, tables that aren't closed.
//
// Pages are hostile input: every step moves forward, and nesting has a limit.
//
// A node is a string (text, entities decoded) or an El.

const MAX_DEPTH = 400;
/** No forum page comes near. A few packed KB can hold millions of tags, and
 *  gigabytes of them in memory would take the browser down. */
const MAX_TAGS = 500_000;
const VOID = new Set(["area", "base", "basefont", "bgsound", "br", "col", "embed", "frame", "hr", "img", "input", "keygen", "link", "meta", "param", "source", "track", "wbr"]);
/** Only their own end tag ends these. */
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);
/** RAW ones whose text a browser decodes. */
const DECODED = new Set(["textarea", "title"]);
/** Their text is no part of what a visitor reads. */
const UNREAD = new Set(["script", "style", "noscript", "template", "title", "head", "iframe", "noembed", "noframes"]);
const INLINE = new Set(["a", "abbr", "acronym", "b", "bdi", "bdo", "big", "cite", "code", "del", "dfn", "em", "font", "i", "ins", "kbd", "label", "mark", "nobr", "q", "s", "samp", "small", "span", "strike", "strong", "sub", "sup", "time", "tt", "u", "var"]);
const CELLS = new Set(["td", "th", "caption"]);
/** An end tag never reaches out of these, unless it is theirs. */
const WALLS = new Set(["#root", "table", "td", "th", "caption", "object", "button", "template"]);
const ENDS_P = new Set(["address", "article", "aside", "blockquote", "center", "details", "dir", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "summary", "table", "ul"]);
/** A new <name> ends an open one of these, unless one of `stop` sits between. */
const ENDS = {
  li: { ends: ["li"], stop: ["ul", "ol", "menu", "dir"] },
  dt: { ends: ["dt", "dd"], stop: ["dl"] },
  dd: { ends: ["dt", "dd"], stop: ["dl"] },
  option: { ends: ["option"], stop: ["select"] },
  optgroup: { ends: ["option", "optgroup"], stop: ["select"] },
  td: { ends: ["td", "th", "caption"], stop: ["table", "tr"] },
  th: { ends: ["td", "th", "caption"], stop: ["table", "tr"] },
  tr: { ends: ["tr", "td", "th", "caption"], stop: ["table"], all: true },
  tbody: { ends: ["tbody", "thead", "tfoot", "tr", "td", "th", "caption"], stop: ["table"], all: true },
  thead: { ends: ["tbody", "thead", "tfoot", "tr", "td", "th", "caption"], stop: ["table"], all: true },
  tfoot: { ends: ["tbody", "thead", "tfoot", "tr", "td", "th", "caption"], stop: ["table"], all: true },
};
const BLOCK = new Set([...ENDS_P, "li", "tr", "td", "th", "dt", "dd", "br", "tbody", "thead", "option", "caption", "legend"]);

const LATIN = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const NAMES = new Map([
  ...LATIN.split(" ").map((name, i) => [name, String.fromCodePoint(160 + i)]),
  ...Object.entries({
    commat: "@", period: ".", lowbar: "_", plus: "+", num: "#", sol: "/", colon: ":", comma: ",", lpar: "(", rpar: ")", lsqb: "[", rsqb: "]",
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", sbquo: "‚",
    ldquo: "“", rdquo: "”", bdquo: "„", trade: "™", bull: "•", euro: "€", lsaquo: "‹", rsaquo: "›", larr: "←", uarr: "↑", rarr: "→",
    darr: "↓", harr: "↔", hearts: "♥", diams: "♦", clubs: "♣", spades: "♠", infin: "∞", ne: "≠", le: "≤", ge: "≥", asymp: "≈", minus: "−",
    OElig: "Œ", oelig: "œ", Scaron: "Š", scaron: "š", Yuml: "Ÿ", fnof: "ƒ", circ: "ˆ", tilde: "˜", dagger: "†", Dagger: "‡", permil: "‰",
    ensp: " ", emsp: " ", thinsp: " ", zwnj: "‌", zwj: "‍", lrm: "‎", rlm: "‏", star: "☆", starf: "★", check: "✓", loz: "◊", sum: "∑",
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", pi: "π", sigma: "σ", mu: "μ", omega: "ω", Omega: "Ω", Delta: "Δ", lambda: "λ", theta: "θ",
  }),
]);
/** What browsers make of &#128; to &#159;: old Windows letters. */
const WINDOWS = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";

/** Entities to letters, the way a browser does. Unknown names stay as typed.
 *  In an attribute a name without its ";" is no entity: ?a=1&copy=2. */
export function decodeHtml(s, inAttribute = false) {
  if (!s.includes("&")) return s;
  return s.replace(/&(?:#x([0-9a-f]{1,8})|#(\d{1,9})|([a-z][a-z0-9]{1,31}));?/gi, (whole, hex, dec, name) => {
    if (name !== undefined) {
      if (inAttribute && !whole.endsWith(";")) return whole;
      if (NAMES.has(name)) return whole.endsWith(";") || /[&<>"\u00a0-\u00ff]/.test(NAMES.get(name)) ? NAMES.get(name) : whole;
      return whole;
    }
    const code = hex === undefined ? Number(dec) : parseInt(hex, 16);
    if (code >= 128 && code <= 159) return WINDOWS[code - 128];
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\ufffd";
    return String.fromCodePoint(code);
  });
}

export class El {
  constructor(name, attrs, up) {
    this.name = name;
    this.attrs = attrs;
    this.kids = [];
    this.up = up;
  }

  attr(name) { return this.attrs[name] ?? ""; }
  get id() { return this.attr("id"); }
  get classes() { return this.attr("class").split(/\s+/).filter(Boolean); }
  is(...names) { return names.includes(this.name); }
  hasClass(...names) { const own = this.classes; return names.some((name) => own.includes(name)); }
  get elements() { return this.kids.filter((kid) => typeof kid !== "string"); }

  /** This element's elements in page order, itself not included. */
  *walk() {
    const stack = [...this.elements].reverse();
    while (stack.length > 0) {
      const el = stack.pop();
      yield el;
      for (let i = el.kids.length - 1; i >= 0; i -= 1) if (typeof el.kids[i] !== "string") stack.push(el.kids[i]);
    }
  }

  /** Every element below that fits the selector (see `compile`), in page order. */
  all(selector) {
    const fits = typeof selector === "function" ? selector : compile(selector);
    const found = [];
    for (const el of this.walk()) if (fits(el, this)) found.push(el);
    return found;
  }

  first(selector) {
    const fits = typeof selector === "function" ? selector : compile(selector);
    for (const el of this.walk()) if (fits(el, this)) return el;
    return null;
  }

  matches(selector) { return compile(selector)(this, null); }

  /** Itself or the nearest one around it that fits, or null. */
  closest(selector) {
    const fits = typeof selector === "function" ? selector : compile(selector);
    for (let el = this; el; el = el.up) if (fits(el, null)) return el;
    return null;
  }

  contains(other) {
    for (let el = other; el; el = el.up) if (el === this) return true;
    return false;
  }

  /** The next (or, with -1, the previous) element beside this one, or null. */
  beside(step = 1) {
    const row = this.up?.elements ?? [];
    return row[row.indexOf(this) + step] ?? null;
  }

  /** What a visitor reads, on one line. */
  get text() { return this.lines.replace(/\s+/g, " ").trim(); }

  /** What a visitor reads, with a new line for every block and <br>. */
  get lines() {
    const out = [];
    const stack = [this];
    while (stack.length > 0) {
      const node = stack.pop();
      if (typeof node === "string") {
        out.push(node);
      } else if (node === this || !UNREAD.has(node.name)) {
        const block = node !== this && BLOCK.has(node.name);
        if (block) out.push("\n");
        if (block && node.name !== "br") stack.push("\n");
        for (let i = node.kids.length - 1; i >= 0; i -= 1) stack.push(node.kids[i]);
      }
    }
    return out.join("");
  }
}

// ---- selectors ----

const cache = new Map();
const SIMPLE = /([a-z][a-z0-9-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w:-]+)(?:([~^$*]?=)"([^"]*)")?\]/iy;

function compilePart(part) {
  const tests = [];
  SIMPLE.lastIndex = 0;
  while (SIMPLE.lastIndex < part.length) {
    const from = SIMPLE.lastIndex;
    const m = SIMPLE.exec(part);
    if (!m) throw new Error(`can't read the selector "${part}" from ${from}`);
    const [, name, id, cls, attr, how, value] = m;
    if (name) tests.push(name === "*" ? () => true : (el) => el.name === name.toLowerCase());
    else if (id) tests.push((el) => el.attrs.id === id);
    else if (cls) tests.push((el) => el.hasClass(cls));
    else if (!how) tests.push((el) => el.attrs[attr] !== undefined);
    else {
      const says = {
        "=": (v) => v === value, "^=": (v) => v.startsWith(value), "$=": (v) => v.endsWith(value),
        "*=": (v) => v.includes(value), "~=": (v) => v.split(/\s+/).includes(value),
      }[how];
      tests.push((el) => el.attrs[attr] !== undefined && says(el.attrs[attr]));
    }
  }
  return (el) => tests.every((test) => test(el));
}

/** A few CSS selectors: `div.post#p12[id^="post"] a, td > b`. Values need
 *  double quotes and can't hold a space, a comma or ">". */
export function compile(selector) {
  const known = cache.get(selector);
  if (known) return known;
  const choices = selector.split(",").map((choice) => {
    const parts = choice.trim().replace(/\s*>\s*/g, " > ").split(/\s+/);
    const steps = [];
    for (let i = 0; i < parts.length; i += 1) {
      if (parts[i] === ">") continue;
      steps.unshift({ fits: compilePart(parts[i]), direct: parts[i - 1] === ">" });
    }
    return steps;
  });
  // `el` fits steps[i]; do the ones around it?
  const around = (el, steps, i, top) => {
    if (i === steps.length) return true;
    for (let at = el.up; at && !(top && at === top.up); at = at.up) {
      if (steps[i].fits(at) && around(at, steps, i + 1, top)) return true;
      if (steps[i - 1].direct) return false;
    }
    return false;
  };
  const fits = (el, top) => choices.some((steps) => steps[0].fits(el) && around(el, steps, 1, top));
  if (cache.size > 2000) cache.clear();
  cache.set(selector, fits);
  return fits;
}

// ---- reading ----

const TAG = /<(\/?)([a-z][^\s/>]*)/iy;
const SPACE = /[\s/]*/y;
const ATTR = /([^\s/>=][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*)))?/y;

/** The tag that starts at `from`: null when it's only a "<". */
function readTag(s, from) {
  TAG.lastIndex = from;
  const m = TAG.exec(s);
  if (!m) return null;
  const attrs = Object.create(null);
  let at = TAG.lastIndex;
  for (;;) {
    SPACE.lastIndex = at;
    SPACE.exec(s);
    at = Math.max(at, SPACE.lastIndex);
    if (at >= s.length) return { end: s.length, cut: true };
    if (s[at] === ">") return { name: m[2].toLowerCase(), closing: m[1] === "/", attrs, end: at + 1 };
    ATTR.lastIndex = at;
    const a = ATTR.exec(s);
    if (!a) { at += 1; continue; }
    const name = a[1].toLowerCase();
    if (attrs[name] === undefined) attrs[name] = decodeHtml(a[2] ?? a[3] ?? a[4] ?? "", true);
    at = ATTR.lastIndex;
  }
}

function commentEnd(s, at) {
  if (s.startsWith("<![CDATA[", at)) return [at + 9, null];
  if (!s.startsWith("<!--", at)) {
    const end = s.indexOf(">", at);
    return [end < 0 ? s.length : end + 1, null];
  }
  const empty = /^<!--(?:-?>)/.exec(s.slice(at, at + 7));
  if (empty) return [at + empty[0].length, ""];
  const end = s.indexOf("-->", at + 4);
  return end < 0 ? [s.length, s.slice(at + 4)] : [end + 3, s.slice(at + 4, end)];
}

class Builder {
  constructor() {
    this.root = new El("#root", Object.create(null), null);
    this.root.comments = [];
    this.stack = [this.root];
  }

  get top() { return this.stack[this.stack.length - 1]; }

  text(s) {
    if (s === "") return;
    const { kids } = this.top;
    if (typeof kids[kids.length - 1] === "string") kids[kids.length - 1] += s;
    else kids.push(s);
  }

  /** Closes down to and with stack[i]. An inline one whose end tag already
   *  came while a block was open inside it ends here too. */
  close(i) {
    this.stack.length = i;
    while (this.stack.length > 1 && this.top.ended) this.stack.length -= 1;
  }

  makeRoom(name) {
    if (ENDS_P.has(name)) {
      for (let i = this.stack.length - 1; i > 0; i -= 1) {
        const open = this.stack[i];
        if (open.name === "p") { this.close(i); break; }
        if (!INLINE.has(open.name)) break;
      }
    }
    const rule = ENDS[name];
    if (!rule) return;
    let found = 0;
    for (let i = this.stack.length - 1; i > 0; i -= 1) {
      const open = this.stack[i].name;
      if (rule.stop.includes(open) || (WALLS.has(open) && !rule.ends.includes(open))) break;
      if (rule.ends.includes(open)) {
        found = i;
        if (!rule.all) break;
      }
    }
    if (found) this.close(found);
  }

  open({ name, attrs }) {
    // One <html>, one <body>: a second one only adds what the first lacks.
    if ((name === "html" || name === "body") && this.stack.some((el) => el.name === name)) return null;
    if (name === "a") {
      const i = this.stack.findLastIndex((el) => el.name === "a" || WALLS.has(el.name));
      if (this.stack[i]?.name === "a" && this.stack.slice(i + 1).every((el) => INLINE.has(el.name))) this.close(i);
    }
    this.makeRoom(name);
    const el = new El(name, attrs, this.top);
    this.top.kids.push(el);
    if (VOID.has(name)) return el;
    if (this.stack.length >= MAX_DEPTH) return el; // its kids land beside it
    this.stack.push(el);
    return el;
  }

  end(name) {
    if (name === "br") return void this.open({ name: "br", attrs: Object.create(null) });
    if (name === "p" && !this.stack.some((el) => el.name === "p")) return undefined;
    const table = ["table", "tr", "tbody", "thead", "tfoot"].includes(name);
    let i = this.stack.length - 1;
    for (; i > 0; i -= 1) {
      const open = this.stack[i].name;
      if (open === name) break;
      if (WALLS.has(open) && !(table && CELLS.has(open))) return undefined;
    }
    if (i === 0) return undefined;
    const between = this.stack.slice(i + 1);
    if (!INLINE.has(name) || between.length === 0) return this.close(i);
    if (!between.every((el) => INLINE.has(el.name))) {
      this.stack[i].ended = true; // <font><div></font>…</div>
      return undefined;
    }
    // <b><i></b>…</i>: the <i> goes on after the <b>.
    this.close(i);
    for (const el of between) {
      const again = new El(el.name, el.attrs, this.top);
      this.top.kids.push(again);
      this.stack.push(again);
    }
    return undefined;
  }
}

/** The page's root El. `root.comments` holds its comments, in order. */
export function parseHtml(s) {
  const b = new Builder();
  let i = 0;
  let tags = 0;
  while (i < s.length) {
    const lt = s.indexOf("<", i);
    if (lt < 0) break;
    if (lt > i) b.text(decodeHtml(s.slice(i, lt)));
    const next = s[lt + 1];
    if (next === "!" || next === "?" || (next === "/" && !/[a-z]/i.test(s[lt + 2] ?? ""))) {
      const [end, comment] = commentEnd(s, lt);
      if (comment !== null) b.root.comments.push(comment);
      i = end;
      continue;
    }
    const tag = readTag(s, lt);
    if (tag === null) {
      b.text("<");
      i = lt + 1;
      continue;
    }
    i = tag.end;
    tags += 1;
    // Nothing rather than a part: what says "signed in" may stand at the end.
    if (tags > MAX_TAGS) return new Builder().root;
    if (tag.cut) return b.root;
    if (tag.closing) {
      b.end(tag.name);
      continue;
    }
    const el = b.open(tag);
    if (el && RAW.has(tag.name)) {
      const close = new RegExp(`</${tag.name}(?=[\\s/>])`, "gi");
      close.lastIndex = i;
      const m = close.exec(s);
      const end = m ? m.index : s.length;
      const inside = s.slice(i, end);
      if (inside !== "") el.kids.push(DECODED.has(tag.name) ? decodeHtml(inside) : inside);
      if (b.top === el) b.stack.length -= 1;
      i = m ? (readTag(s, end)?.end ?? s.length) : s.length;
    }
  }
  b.text(decodeHtml(s.slice(i)));
  return b.root;
}
