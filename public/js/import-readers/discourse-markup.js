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

// Discourse post `raw` -> forum markup (public/js/markdown.js).
//
// Discourse raw is CommonMark plus a few BBCode-style blocks, so most of it
// is kept as typed: **bold**, *italic*, ~~strike~~, `code`, ``` fences,
// "> " quotes, [text](url), lists, headings, @mentions and :emoji:.
// What changes:
//   [quote="name, post:3, topic:7"]...[/quote] -> "> @name: " quote lines
//   [details="Summary"]...[/details]          -> **Summary** + the text
//   [spoiler]...[/spoiler]                    -> ||...||
//   [poll]...[/poll]                          -> the text, poll listed missing
//   ![alt|690x388](upload://<base62>.png)     -> an upload ref (the image is
//                                                attached, not inline)
//   [name.pdf|attachment](upload://<b62>.pdf) -> an upload ref + the name
//   other images (![](https://...), <img>)    -> a link, listed missing
//   inline HTML                               -> tags dropped, text kept
// Code (fences and `spans`) is never touched. Pure string work: the result
// is text for the post body, never HTML.
import { htmlToMarkup, safeLink, shownParts, visibleHtml } from "./html-text.js";
import { decodeEntities } from "./markup.js";

const BASE62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHA1_HEX_LEN = 40;
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
const CODE_MARK = "\u0001";
/** Nested blocks unwrap innermost first; this caps the passes. */
const MAX_NESTING = 20;
const STOPS = /[\]\n]/g;

/** Discourse's upload:// short name -> sha1 hex (40 chars), or null. */
export function sha1FromBase62(encoded) {
  if (!/^[0-9A-Za-z]{1,28}$/.test(encoded)) return null;
  let n = 0n;
  for (const c of encoded) n = n * 62n + BigInt(BASE62.indexOf(c));
  const hex = n.toString(16);
  return hex.length > SHA1_HEX_LEN ? null : hex.padStart(SHA1_HEX_LEN, "0");
}

/** sha1 hex -> Discourse's base62 short name (not zero-padded). */
export function base62FromSha1(sha1) {
  let n = BigInt(`0x${sha1}`);
  if (n === 0n) return "0";
  let out = "";
  while (n > 0n) {
    out = BASE62[Number(n % 62n)] + out;
    n /= 62n;
  }
  return out;
}

const SHA_IN_PATH = /\/original\/\d+X\/(?:[./\w-]*\/)?([0-9a-f]{40})(?:\.[\w-]+)?$/i;

/** An upload ref for a link target, or null when it isn't one. */
export function uploadRef(target, inline, label) {
  const t = target.trim();
  const short = /^upload:\/\/([0-9A-Za-z]+)(?:\.[\w-]+)?$/.exec(t);
  if (short) {
    const sha1 = sha1FromBase62(short[1] ?? "");
    return sha1 === null ? null : { sha1, url: null, inline, label };
  }
  const at = t.indexOf("/uploads/");
  if (at === -1 || !(at === 0 || t.startsWith("//") || /^https?:\/\//i.test(t))) return null;
  const path = t.slice(at).split(/[?#]/)[0] ?? "";
  const sha = SHA_IN_PATH.exec(path);
  return { sha1: sha ? (sha[1] ?? "").toLowerCase() : null, url: path, inline, label };
}

function keep(ctx, code) {
  ctx.code.push(code);
  return `${CODE_MARK}${ctx.code.length - 1}${CODE_MARK}`;
}

/** Fenced blocks out first (kept verbatim), then the rest converted. */
function splitFences(raw, ctx) {
  const lines = raw.split("\n");
  const out = [];
  let fence = null;
  for (const line of lines) {
    if (fence) {
      fence.body.push(line);
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && (close[1] ?? "")[0] === fence.char && (close[1] ?? "").length >= fence.len) {
        out.push(keep(ctx, fence.body.join("\n")));
        fence = null;
      }
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      const mark = open[1] ?? "```";
      fence = { char: mark[0] ?? "`", len: mark.length, body: [line] };
      continue;
    }
    out.push(line);
  }
  if (fence) out.push(keep(ctx, fence.body.join("\n")));
  return out.join("\n");
}

// Code between backticks ends with its paragraph: at an empty line, or where
// raw HTML, a list or a heading starts.
const INLINE_CODE = new RegExp(
  "\\\\[\\s\\S]|(`+)(?!`)(?:(?!\\n[ \\t>]*(?:\\n|$|[-*+][ \\t]|\\d+[.)][ \\t]|#{1,6}[ \\t]|<(?:!|/?(?:article|details|div|p|pre|script|section|style|table)\\b)))[\\s\\S])*?[^`]\\1(?!`)|`+", "gi");

function protectInlineCode(s, ctx) {
  // Typed "\`" and ticks without a partner are plain text.
  return s.replace(INLINE_CODE, (m, ticks) => (ticks === undefined ? m : keep(ctx, m)));
}

function altText(alt) {
  return (alt.split("|")[0] ?? "").trim();
}

/** A picture: an upload is attached (or, in a quote, named); a remote one
 *  stays as a link. */
function image(ctx, alt, src, quoted) {
  const label = altText(alt);
  const ref = uploadRef(src, true, label);
  if (ref) {
    if (quoted) return label === "" ? "(image)" : `(image: ${label})`;
    ctx.uploads.push(ref);
    return "";
  }
  const url = src.trim();
  if (!quoted) ctx.remoteImages.push(url);
  if (!SAFE_LINK.test(url)) return label;
  return label === "" ? url : `[${label.replace(/[[\]]/g, "")}](${url})`;
}

const MD_IMAGE = /!\[([^[\]\n]*)\]\(\s*<?([^)\s>]{1,2000})>?(?:\s+"[^"\n]*")?\s*\)/g;
const HTML_IMG = /<img\b[^>]*>/gi;

/** replace() for a pattern that runs to the next `last`: what comes after the
 *  final one can't match, and trying every start in it would take forever. */
function replaceUpTo(s, last, pattern, render) {
  const end = s.lastIndexOf(last) + 1;
  return s.slice(0, end).replace(pattern, render) + s.slice(end);
}

function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : "";
}

function images(s, ctx, quoted) {
  const linked = s.replace(MD_IMAGE, (_m, alt, src) => image(ctx, alt, src, quoted));
  const tagged = replaceUpTo(linked, ">", HTML_IMG, (tag) => image(ctx, attr(tag, "alt"), attr(tag, "src"), quoted));
  return replaceTags(tagged, "img", "plain", (_v, src) => image(ctx, "", src, quoted));
}

/** [name.pdf|attachment](upload://...) and [text](/uploads/...) links. */
function uploadLinks(s, ctx, quoted) {
  return s.replace(/\[([^[\]\n]*)\]\(\s*<?([^)\s>]{1,2000})>?\s*\)/g, (m, text, target) => {
    const label = altText(text);
    const ref = uploadRef(target, false, label);
    if (!ref) return m;
    if (!quoted) ctx.uploads.push(ref);
    return label;
  });
}

function quoteName(value) {
  const v = value.trim().replace(/^["']|["']$/g, "");
  return (v.split(",")[0] ?? "").trim();
}

/** Finds the next "]" or line end from a place on. Asked from left to right:
 *  one answer serves every tag before it. */
function nextStop(s) {
  let stop = -1;
  return (from) => {
    if (stop < from) {
      STOPS.lastIndex = from;
      stop = STOPS.exec(s)?.index ?? s.length;
    }
    return stop;
  };
}

/**
 * Replaces [tag]...[/tag], each open tag with the first close tag after it.
 * One walk over the text: a pattern would look for the end of every open tag
 * again, and take seconds for a post full of tags that never end.
 * `head` says which open tags count. "plain": [tag]. "value": [tag=value].
 * "block": those and [tag words], with only the innermost pairs replaced.
 */
function replaceTags(s, tag, head, render) {
  const tokens = new RegExp(`\\[${tag}(?=[=\\s\\]])|\\[/${tag}\\]`, "gi");
  const lineStop = nextStop(s);
  const secondStop = nextStop(s);
  /** Where an open tag ends and its value, or null for one that doesn't count. */
  const readHead = (after) => {
    if (head === "plain") return s[after] === "]" ? { end: after + 1, value: "" } : null;
    const hasValue = s[after] === "=";
    if (head === "value" && !hasValue) return null;
    let close = lineStop(after);
    const value = hasValue ? s.slice(after + 1, close) : "";
    if (head === "value" && value === "") return null;
    // A block's tag may go on for one more line after its value.
    if (head === "block" && s[close] === "\n" && (hasValue || close === after)) close = secondStop(close + 1);
    return s[close] === "]" ? { end: close + 1, value } : null;
  };
  let out = "";
  let done = 0;
  let open = null;
  for (let m = tokens.exec(s); m !== null; m = tokens.exec(s)) {
    if (open !== null && m.index < open.end) continue;
    if (m[0][1] !== "/") {
      if (open !== null && head !== "block") continue;
      const read = readHead(tokens.lastIndex);
      open = read && { ...read, start: m.index };
    } else if (open !== null) {
      out += s.slice(done, open.start) + render(open.value, s.slice(open.end, m.index));
      done = tokens.lastIndex;
      open = null;
    }
  }
  return out + s.slice(done);
}

/** Unwraps [tag ...]...[/tag] innermost first. */
function unwrap(s, tag, render) {
  let cur = s;
  for (let i = 0; i < MAX_NESTING; i++) {
    const next = replaceTags(cur, tag, "block", render);
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

function blocks(s, ctx) {
  let out = unwrap(s, "quote", (value, inner) => {
    const name = quoteName(value);
    const body = uploadLinks(images(inner, ctx, true), ctx, true).trim().replace(/\n{3,}/g, "\n\n");
    const lines = body === "" ? [] : body.split("\n");
    const [first = "", ...rest] = lines;
    const head = name === "" ? `> ${first}` : `> @${name}: ${first}`;
    return `\n\n${[head.trimEnd(), ...rest.map((l) => (l.trim() === "" ? ">" : `> ${l}`))].join("\n")}\n\n`;
  });
  out = unwrap(out, "details", (value, inner) => {
    const summary = value.trim().replace(/^"([^"]*)".*$/, "$1").replace(/^'([^']*)'.*$/, "$1").trim();
    const body = inner.trim();
    return `\n\n${summary === "" ? "" : `**${summary}**\n\n`}${body}\n\n`;
  });
  out = unwrap(out, "spoiler", (_v, inner) => {
    const body = inner.trim();
    return body === "" ? "" : `||${body}||`;
  });
  out = unwrap(out, "poll", (_v, inner) => {
    ctx.polls++;
    return `\n\n${inner.trim()}\n\n`;
  });
  out = unwrap(out, "wrap", (_v, inner) => inner);
  return out;
}

function bbcodeInline(s) {
  let out = s;
  for (const [tag, mark] of [["b", "**"], ["i", "*"], ["s", "~~"], ["u", ""]]) out = replaceTags(out, tag, "plain", (_v, text) => mark + text + mark);
  out = replaceTags(out, "url", "value", (href, text) => safeLink(text, href.replace(/^["']|["']$/g, "")));
  return replaceTags(out, "url", "plain", (_v, href) => safeLink("", href));
}

function finish(s, ctx) {
  return s
    .replace(/^(#{4,6})(?=\s)/gm, "###")
    .replace(/(?<![ \t])[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(new RegExp(`${CODE_MARK}(\\d+)${CODE_MARK}`, "g"), (_m, i) => ctx.code[Number(i)] ?? "");
}

/** Words for browsers that can't show the tag they are in. */
const FALLBACK = /(<(rp|audio|video)\b[^<>]*>)[^<>]+(<\/\2\s*>)/gi;

/** Discourse drops a script with its text; other tags only lose the tag. */
const SCRIPT = /<script\b[^<>]*>[\s\S]*?(?:<\/script\b[^<>]*>|$)/gi;

// Lines that make markdown-it start a block of raw HTML (CommonMark 4.6),
// after any quote or list marks.
const LINE_MARKS = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)*/;
const HTML_BLOCK = new RegExp(
  "^<(?:[!?]|(?:script|pre|style|textarea)(?:[\\s>]|$)|/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|" +
  "fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|" +
  "search|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[\\s>]|/>|$)|/?[a-z][^<>]*>[ \\t]*$)", "i");

/** Is the text at `at` inside a block of raw HTML? A block runs to the next
 *  empty line, so any line above it in the same paragraph can start one. */
function inHtmlBlock(s, at) {
  const start = Math.max(0, s.lastIndexOf("\n\n", at));
  const end = s.indexOf("\n", at);
  return s.slice(start, end < 0 ? s.length : end).split("\n").some((line) => HTML_BLOCK.test(line.replace(LINE_MARKS, "")));
}

/**
 * HTML comments out, before pictures and links are collected. One that never
 * closes hides the rest of the post when it is raw HTML (Discourse's
 * sanitizer drops it all), and is plain words in the middle of a sentence.
 * `page` is what the old page showed: a comment that Discourse didn't take for
 * one ("--" or an empty line in it) stands there in full.
 */
function withoutComments(s, ctx, page) {
  const onPage = (text) => page !== undefined && wordsOf(text).length > 0 && wordsOf(text).every((word) => page.includes(word));
  let out = "";
  let i = 0;
  for (;;) {
    const open = s.indexOf("<!--", i);
    if (open < 0) return out + s.slice(i);
    out += s.slice(i, open);
    const close = s.indexOf("-->", open + 4);
    const whole = close < 0 ? "" : s.slice(open, close + 3);
    const empty = /^<!---?>/.exec(whole)?.[0].length ?? 0;
    if (onPage(whole) && (empty > 0 || page.includes("<!--"))) {
      out += whole.slice(empty);
      i = close + 3;
      continue;
    }
    if (close >= 0) {
      ctx.hidden += 1;
      i = close + 3;
      continue;
    }
    if (!inHtmlBlock(s, open)) return out + s.slice(open);
    ctx.hidden += 1;
    return out;
  }
}

// A markdown link definition: [name]: address "title". It shows nothing by
// itself, so people hide notes in it: [//]: # (like this).
const DEFINITION = /[ \t]{0,3}\[((?:\\.|[^\\[\]]){1,999})\]:[ \t]*\n?[ \t]*(<[^<>\n]*>|[^\s<]\S*)(?:(?:[ \t]+|[ \t]*\n[ \t]*)("(?:\\.|[^"\\\n]|\n(?![ \t]*\n))*"|'(?:\\.|[^'\\\n]|\n(?![ \t]*\n))*'|\((?:\\.|[^()\\\n]|\n(?![ \t]*\n))*\)))?[ \t]*(?=\n|$)/y;
/** Lines after which a new block can start without an empty line. */
const BLOCK_LINE = new RegExp(`^(?:#{1,6}(?:\\s|$)|(?:[-*_][ \\t]*){3,}$|=+\\s*$|\\[/?(?:quote|details|spoiler|poll|wrap|event|calendar|chat|grid|policy|code|date-range|timezones)\\b[^\\]]*\\]\\s*$|${CODE_MARK}\\d+${CODE_MARK}$)`, "i");

const refKey = (name) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Link definitions out; links that use one get its address. */
function withoutDefinitions(s, ctx) {
  const links = new Map();
  let out = "";
  let fresh = true;
  let i = 0;
  while (i < s.length) {
    const end = s.indexOf("\n", i);
    const line = s.slice(i, end < 0 ? s.length : end);
    const marks = LINE_MARKS.exec(line)?.[0] ?? "";
    const startsBlock = fresh || /[-*+.)][ \t]*$/.test(marks);
    // Spaces after a list or quote mark are the mark's, not an indent.
    DEFINITION.lastIndex = i + marks.length;
    const m = startsBlock && !/^(?: {4}|\t)/.test(line) ? DEFINITION.exec(s) : null;
    if (m && !(m[1] ?? "").startsWith("^") && (m[1] ?? "").trim() !== "") {
      const key = refKey(m[1] ?? "");
      if (!links.has(key)) links.set(key, (m[2] ?? "").replace(/^<|>$/g, ""));
      if (m[3] !== undefined || (m[1] ?? "").startsWith("//")) ctx.hidden += 1;
      i = DEFINITION.lastIndex + 1;
      out += "\n";
      fresh = true;
      continue;
    }
    out += end < 0 ? line : `${line}\n`;
    const bare = line.slice(marks.length).trim();
    fresh = bare === "" || BLOCK_LINE.test(bare);
    i = end < 0 ? s.length : end + 1;
  }
  if (links.size === 0) return out;
  return out.replace(/\[([^[\]\n]+)\](?:\[([^[\]\n]*)\])?(?![(:])/g, (whole, text, name) => {
    const href = links.get(refKey(name || text));
    return href === undefined ? whole : `[${text}](${href})`;
  });
}

const HIDE_OPEN = /^\[hide(?:[=\s][^\]\n]*)?\]/i;
const HIDE_CLOSE = "[/hide]";

/** discourse-hide's boxes out. Only a [hide] that starts its line is one:
 *  the text ends on the same line, or at a line that is just [/hide]. When
 *  the forum itself cut more boxes than are found here, everything from the
 *  first tag to the last goes. */
function withoutHideBoxes(s, expected, ctx) {
  const lines = s.split("\n");
  const bare = lines.map((line) => line.replace(LINE_MARKS, "").trim());
  const nextClose = new Array(lines.length).fill(-1);
  const waiting = [];
  bare.forEach((line, i) => {
    if (line.toLowerCase() === HIDE_CLOSE) {
      const open = waiting.pop();
      if (open !== undefined) nextClose[open] = i;
    } else if (HIDE_OPEN.exec(line)?.[0].length === line.length && line !== "") waiting.push(i);
  });
  const out = [];
  let found = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = bare[i] ?? "";
    const close = nextClose[i] ?? -1;
    const oneLine = HIDE_OPEN.test(line) && line.toLowerCase().endsWith(HIDE_CLOSE);
    if (close < 0 && !oneLine) {
      out.push(lines[i] ?? "");
      continue;
    }
    found += 1;
    out.push("");
    if (close >= 0) i = close;
  }
  const left = out.join("\n");
  ctx.hidden += found;
  if (found >= expected) return left;
  const from = left.search(/\[hide[=\s\]]/i);
  const to = left.toLowerCase().lastIndexOf(HIDE_CLOSE);
  if (from < 0) return left;
  ctx.hidden += 1;
  return left.slice(0, from) + (to < from ? "" : left.slice(to + HIDE_CLOSE.length));
}

// [^name]: text. Shown at the end of the post, but only when something in
// the post points at it.
const FOOTNOTE = /^ {0,3}\[\^([^\]\s]+)\]:/;

function withoutUnusedFootnotes(s, ctx) {
  if (!s.includes("[^")) return s;
  const used = new Set();
  const lines = s.split("\n");
  for (const line of lines) {
    const own = FOOTNOTE.exec(line)?.[0].length ?? 0;
    for (const m of line.slice(own).matchAll(/\[\^([^\]\s]{1,200})\]/g)) used.add(m[1] ?? "");
  }
  const out = [];
  let cutting = false;
  let blank = false;
  for (const line of lines) {
    const name = FOOTNOTE.exec(line)?.[1];
    if (name !== undefined) {
      cutting = !used.has(name);
      if (cutting) ctx.hidden += 1;
    } else if (cutting && blank && !/^(?: {4}|\t|\s*$)/.test(line)) {
      // After an empty line only an indented one still belongs to the note.
      cutting = false;
    }
    blank = line.trim() === "";
    if (!cutting) out.push(line);
  }
  return out.join("\n");
}

/** Converts one Discourse post `raw`. `html`: the post is one piece of raw
 *  HTML (cook_method 2: blog and feed topics), with no markdown in it. */
export function convertDiscourseRaw(raw, html = false, options = {}) {
  const ctx = { uploads: [], remoteImages: [], polls: 0, code: [], hidden: 0 };
  let s = raw.replace(/\r\n?/g, "\n").replaceAll(CODE_MARK, "");
  if (html) {
    const seen = visibleHtml(s);
    ctx.hidden += seen.hidden.length;
    s = images(seen.text, ctx, false);
  } else {
    s = splitFences(s, ctx);
    s = protectInlineCode(s, ctx);
    s = withoutComments(s, ctx, options.cooked === undefined ? undefined : pageWords(options.cooked)).replace(SCRIPT, () => { ctx.hidden += 1; return ""; })
      .replace(FALLBACK, (_m, open, _tag, close) => { ctx.hidden += 1; return open + close; });
    if (typeof options.hideBoxes === "number") s = withoutHideBoxes(s, options.hideBoxes, ctx);
    if (options.footnotes !== false) s = withoutUnusedFootnotes(s, ctx);
    s = withoutDefinitions(s, ctx);
    s = blocks(s, ctx);
    s = images(s, ctx, false);
    s = uploadLinks(s, ctx, false);
    s = bbcodeInline(s);
  }
  s = decodeEntities(htmlToMarkup(s));
  return { text: finish(s, ctx), uploads: ctx.uploads, remoteImages: ctx.remoteImages, polls: ctx.polls, hiddenParts: ctx.hidden };
}

// --- only what the old forum's own page showed ---
// `cooked` is the page Discourse made of a post, as visitors got it. An add-on
// that hides text takes it out there, whatever the add-on or its tags are
// called, so a line with words that aren't on the page stays behind.

const WORD = /[\p{L}\p{N}]{3,}/gu;
/** Codes whose settings Discourse turns into something else to look at. */
const SETTINGS = /\[(?:date|date-range|timezones|wrap|event|calendar|chat|policy|grid|poll|quote)\b[^\]\n]*\]/gi;
/** The page names the quoted member by username, we by the name in the quote. */
const QUOTED_NAME = /^(?:> ?)+@[^\n]*?: /;
const FENCE_LINE = /^[>\s]*(?:`{3,}|~{3,})/;
/** A link on its own line can turn into a player or a preview. */
const LONE_LINK = /^[>\s]*https?:\/\/\S*?([^\s/?=&#]+)\/?\s*$/i;

const plain = (s) => s.normalize("NFKC").toLowerCase();
const wordsOf = (s) => plain(s.replace(/&#?\w+;/g, " ")).match(WORD) ?? [];

/** Everything a visitor could read on the page, for looking words up in. Twice:
 *  a tag can stand between two words or in the middle of one. */
function pageWords(cooked) {
  const parts = shownParts(cooked).map(decodeEntities);
  return plain(`${parts.join(" ")} ${parts.join("")}`);
}

const CODE_NAME = /^\[([a-z-]+)/i;
const DATE_CODES = new Set(["date", "date-range", "timezones"]);
const DATE_PARTS = /\d{4}-\d{2}-\d{2}(?:T[\d:]+)?|\b\d{1,2}:\d{2}(?::\d{2})?\b|(?<=\btimezone=["']?)[\w/+-]+/g;

/** The settings of a code never stood on the page as typed. A date keeps its
 *  day, time and place; the rest goes. */
function withoutSettings(line, page) {
  return replaceUpTo(line, "]", SETTINGS, (code) => {
    if (wordsOf(code).every((word) => page.includes(word))) return code;
    return DATE_CODES.has((CODE_NAME.exec(code)?.[1] ?? "").toLowerCase()) ? (code.match(DATE_PARTS) ?? []).join(" ") : "";
  });
}

/** true: every word is on the page; false: one isn't; null: no words to go by. */
function isOnPage(line, page, source) {
  const inSource = FENCE_LINE.test(line) ? line : LONE_LINK.exec(line)?.[1];
  const words = wordsOf(inSource ?? replaceUpTo(line.replace(QUOTED_NAME, ""), "]", SETTINGS, () => " ").replace(/\(image(?=[:)])/g, "("));
  if (words.length === 0) return null;
  return words.every((word) => (inSource === undefined ? page : source).includes(word));
}

/** Is this upload on the page, under any of its names? */
function uploadOnPage(ref, cooked) {
  const names = [ref.sha1, ref.sha1 && base62FromSha1(ref.sha1), ref.url?.split("/").pop()].filter(Boolean);
  return names.some((name) => cooked.includes(name));
}

/** What convertDiscourseRaw made, without what the page didn't show:
 *  everything from the first such line to the last. */
export function asPageShowed(rendered, cooked) {
  const page = pageWords(cooked);
  const source = plain(decodeEntities(cooked));
  const typed = rendered.text.split("\n");
  const seen = typed.map((line) => isOnPage(line, page, source));
  const lines = typed.map((line) => withoutSettings(line, page));
  let from = seen.indexOf(false);
  let to = seen.lastIndexOf(false);
  const uploads = rendered.uploads.filter((ref) => uploadOnPage(ref, cooked));
  const remoteImages = rendered.remoteImages.filter((url) => source.includes(plain(url)));
  if (from < 0) return { ...rendered, text: lines.join("\n").trim(), uploads, remoteImages, hiddenParts: rendered.hiddenParts + (uploads.length < rendered.uploads.length ? 1 : 0) };
  // Lines too short to check go with the hidden ones they touch.
  while (seen[from - 1] === null) from -= 1;
  while (seen[to + 1] === null) to += 1;
  const text = [...lines.slice(0, from), "", ...lines.slice(to + 1)].join("\n").trim();
  return { ...rendered, text, uploads, remoteImages, hiddenParts: rendered.hiddenParts + 1 };
}
