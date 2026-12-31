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

// The forum's markdown, minus the DOM: block scanning and an inline tokenizer
// that the browser renderer turns into nodes (textContent only) and the
// worker uses to mask spoilers on every output path (MCP, feeds, markdown for
// agents, notification previews), so what's masked is exactly what renders
// hidden. Stored text is never changed; masking happens at output only.
//
// Inline syntax in one text run: `code`, **bold**, *italic*, ~~strike~~,
// ||spoiler||, [text](url), @mentions and (module "hashtags") #hashtags.
// A marker is CONSUMED (the text before it emits, then the token, and the
// scan walks past the close) or REFUSED (unterminated, an image, an unsafe or
// malformed link): nothing emits and the scan steps past the marker, so its
// characters ride the next text run exactly once.

const SAFE_PREFIXES = ["http://", "https://", "/"];
const SPOILER_MARK = "||";
export const SPOILER_MASK = "\u2592\u2592\u2592";

/**
 * A link target is safe only with a known-safe scheme or as a same-origin
 * absolute path. Control characters and backslashes are refused first (they
 * can slip a scheme past the prefix test), and so is "//host", which would
 * leave the site while wearing the internal label.
 */
export function isSafeLinkUrl(raw) {
  const value = String(raw ?? "").trim();
  if (value === "" || /[\t\n\r\\]/.test(value) || value.startsWith("//")) return false;
  const lower = value.toLowerCase();
  return SAFE_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

// A mention is an "@" after the text start or a non-word character, then a
// word-only handle: the same shape the API's notify scan uses. The handle is
// [A-Za-z0-9_] only, so it can never escape its /users/<name> href.
const MENTION_PATTERN = /(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]+)/g;
const MENTION_LOOKBEHIND = 1;

function nextMentionOpen(value, from) {
  MENTION_PATTERN.lastIndex = from;
  const match = MENTION_PATTERN.exec(value);
  return match ? match.index + (match[0].length - match[1].length) - 1 : -1;
}

const mentionHandleAt = (value, at) => /^@([a-zA-Z0-9_]+)/.exec(value.slice(at))?.[1] ?? null;

// A hashtag (Discourse's #category / #tag, module "hashtags", off by
// default) is a "#" after the start or a char outside [A-Za-z0-9_&/#] (so
// URL fragments, "&#38;" and "##" never match), then a 2-24 char slug of
// [A-Za-z0-9-] that starts and ends alphanumeric and holds a letter ("#123"
// stays text), then an optional "::tag". A letter or digit of any script
// right after ends the match ("#café" stays text). The slug folds to
// lowercase, so it can never escape its href segment.
const HASHTAG_SLUG = /(?=[A-Za-z0-9-]*[A-Za-z])([A-Za-z0-9](?:[A-Za-z0-9-]{0,22}[A-Za-z0-9]))(::tag)?(?![\p{L}\p{N}_])/u.source;
const HASHTAG_PATTERN = new RegExp("(?:^|[^A-Za-z0-9_&/#])#" + HASHTAG_SLUG, "gu");
const HASHTAG_AT = new RegExp("#" + HASHTAG_SLUG, "uy");
const HASHTAG_LOOKBEHIND = 2; // the char before "#" (2 units when astral)
export const HASHTAGS_MODULE = "hashtags";

function nextHashtagOpen(value, from) {
  HASHTAG_PATTERN.lastIndex = Math.max(0, from - HASHTAG_LOOKBEHIND);
  let match;
  while ((match = HASHTAG_PATTERN.exec(value)) !== null) {
    const at = match.index + match[0].indexOf("#");
    if (at >= from) return at;
    HASHTAG_PATTERN.lastIndex = at + 1;
  }
  return -1;
}

/** The hashtag at a "#": { slug (lowercase), typed, forceTag, length }, or null. */
export function hashtagAt(value, at) {
  HASHTAG_AT.lastIndex = at;
  const match = HASHTAG_AT.exec(value);
  if (!match) return null;
  return { slug: match[1].toLowerCase(), typed: match[1], forceTag: Boolean(match[2]), length: match[0].length };
}

// An italic opener is a "*" that isn't doubled and isn't followed by a space.
function nextItalicOpen(value, from) {
  let at = value.indexOf("*", from);
  while (at !== -1) {
    if (value[at + 1] !== undefined && value[at + 1] !== " " && value.slice(at, at + 2) !== "**") return at;
    at = value.indexOf("*", at + 1);
  }
  return -1;
}

// The scan only moves forward, so a marker's next hit at or after `from`
// stays valid until the scan passes it, and a miss stays a miss. Caching
// each answer keeps marker-heavy bodies linear. `lookbehind` covers patterns
// that consume a character before their hit.
function forwardFinder(search, lookbehind = 0) {
  let lastFrom = -1;
  let lastAt = -1;
  return (from) => {
    if (lastFrom !== -1 && from >= lastFrom && (lastAt === -1 || lastAt - lookbehind >= from)) return lastAt;
    lastFrom = from;
    lastAt = search(from);
    return lastAt;
  };
}

function inlineFinders(value, hashtags) {
  const seek = (needle) => forwardFinder((from) => value.indexOf(needle, from));
  return {
    code: seek("`"),
    bold: seek("**"),
    strike: seek("~~"),
    spoiler: seek(SPOILER_MARK),
    link: seek("["),
    star: seek("*"),
    closeBracket: seek("]"),
    closeParen: seek(")"),
    em: forwardFinder((from) => nextItalicOpen(value, from)),
    mention: forwardFinder((from) => nextMentionOpen(value, from), MENTION_LOOKBEHIND),
    hashtag: hashtags ? forwardFinder((from) => nextHashtagOpen(value, from), HASHTAG_LOOKBEHIND) : () => -1,
  };
}

const pickFirst = (indices) => indices.reduce((best, at) => (at !== -1 && (best === -1 || at < best) ? at : best), -1);

// Paired markers: [token type, marker]. A close right after the open (an
// empty body) refuses, like an unterminated marker.
const PAIRED = [["code", "`"], ["strong", "**"], ["del", "~~"], ["spoiler", SPOILER_MARK]];

function linkAt(value, find, next) {
  if (next > 0 && value[next - 1] === "!") return null; // images are always refused
  const closeBracket = find.closeBracket(next + 1);
  if (closeBracket === -1) return null;
  const parenClose = find.closeParen(closeBracket + 1);
  if (value.indexOf("(", closeBracket + 1) !== closeBracket + 1 || parenClose === -1) return null;
  const label = value.slice(next + 1, closeBracket);
  const url = value.slice(closeBracket + 2, parenClose);
  if (label === "" || !isSafeLinkUrl(url)) return null;
  return { type: "link", text: label, href: url.trim(), internal: url.startsWith("/"), start: next, end: parenClose + 1 };
}

/**
 * Splits one text run into tokens, each { type, text, start, end } with
 * [start, end) offsets into the run: "text", "code", "strong", "del",
 * "spoiler", "em", "link" (+ href, internal), "mention" (+ handle) and
 * "hashtag" (+ hashtag). Text tokens carry raw text; the renderer turns
 * :shortcodes: in them into emoji.
 */
export function tokenizeInline(text, { hashtags = false } = {}) {
  const value = String(text ?? "");
  const find = inlineFinders(value, hashtags);
  const tokens = [];
  let start = 0;
  let index = 0;
  const emitText = (until) => {
    if (until > start) tokens.push({ type: "text", text: value.slice(start, until), start, end: until });
  };
  const consume = (token) => {
    emitText(token.start);
    tokens.push(token);
    start = index = token.end;
  };
  const refuse = (next, width) => {
    emitText(next);
    start = next;
    index = next + width;
  };
  while (index < value.length) {
    const opens = Object.fromEntries(PAIRED.map(([type]) => [type, find[type === "strong" ? "bold" : type === "del" ? "strike" : type](index)]));
    const emOpen = find.em(index);
    const linkOpen = find.link(index);
    const mentionOpen = find.mention(index);
    const hashtagOpen = find.hashtag(index);
    const next = pickFirst([opens.code, opens.strong, opens.del, opens.spoiler, emOpen, linkOpen, mentionOpen, hashtagOpen]);
    if (next === -1 || next >= value.length) break;

    const paired = PAIRED.find(([type]) => opens[type] === next);
    if (paired) {
      const [type, mark] = paired;
      const close = find[type === "strong" ? "bold" : type === "del" ? "strike" : type](next + mark.length);
      if (close === -1 || close === next + mark.length) refuse(next, mark.length);
      else consume({ type, text: value.slice(next + mark.length, close), start: next, end: close + mark.length });
      continue;
    }
    if (next === emOpen) {
      const close = find.star(next + 1);
      const body = close === -1 ? "" : value.slice(next + 1, close);
      if (close === -1 || body === "" || body.startsWith("*") || body.endsWith("*")) refuse(next, 1);
      else consume({ type: "em", text: body, start: next, end: close + 1 });
      continue;
    }
    const hashtag = next === hashtagOpen ? hashtagAt(value, next) : null;
    if (hashtag) {
      consume({ type: "hashtag", text: value.slice(next, next + hashtag.length), hashtag, start: next, end: next + hashtag.length });
      continue;
    }
    const handle = mentionHandleAt(value, next);
    if (handle) {
      consume({ type: "mention", text: "@" + handle, handle, start: next, end: next + 1 + handle.length });
      continue;
    }
    const link = linkAt(value, find, next);
    if (link) consume(link);
    else index = next + 1; // refused link: no text emits, the bracket stays literal
  }
  if (start < value.length) tokens.push({ type: "text", text: value.slice(start), start, end: value.length });
  return tokens;
}

/**
 * Blocks with each line's offset into the body: fenced code (``` ... ```),
 * headings (#..###### ), lists ("- "), quotes ("> ") and paragraphs.
 */
export function scanBlocks(body) {
  const lines = String(body ?? "").split("\n");
  const blocks = [];
  let fence = null;
  let list = null;
  const flushList = () => {
    if (list && list.text.length) blocks.push(list);
    list = null;
  };
  let lineStart = 0;
  for (const line of lines) {
    const at = lineStart;
    lineStart += line.length + 1;
    const trimmed = line.trim();
    const lead = at + line.length - line.trimStart().length;
    const fenceMark = trimmed.startsWith("```");
    if (fence !== null) {
      if (fenceMark) {
        blocks.push(fence);
        fence = null;
      } else {
        fence.text.push(line);
      }
      continue;
    }
    if (fenceMark) {
      flushList();
      fence = { kind: "code", text: [], at: [], info: trimmed.slice(3).trim() };
      continue;
    }
    const heading = /^#{1,6} /.exec(trimmed);
    if (heading) {
      flushList();
      blocks.push({ kind: "heading", text: [trimmed.slice(heading[0].length)], at: [lead + heading[0].length], level: heading[0].length - 1 });
      continue;
    }
    if (trimmed.startsWith("- ")) {
      if (!list) list = { kind: "list", text: [], at: [] };
      list.text.push(trimmed.slice(2));
      list.at.push(lead + 2);
      continue;
    }
    flushList();
    const isQuote = trimmed.startsWith("> ");
    const content = isQuote ? trimmed.slice(2) : line;
    const contentAt = isQuote ? lead + 2 : at;
    const last = blocks[blocks.length - 1];
    if (last && last.kind === (isQuote ? "quote" : "paragraph")) {
      last.text.push(content);
      last.at.push(contentAt);
    } else {
      blocks.push({ kind: isQuote ? "quote" : "paragraph", text: [content], at: [contentAt] });
    }
  }
  flushList();
  if (fence) blocks.push(fence);
  return blocks;
}

/** The blocks without their offsets. */
export const parseBlocks = (body) =>
  scanBlocks(body).map((block) => Object.fromEntries(Object.entries(block).filter(([key]) => key !== "at")));

// Inline runs a block renders: none in code, one per line in lists and
// quotes, one joined run (lines split by "\n") in headings and paragraphs.
function inlineRuns(block) {
  if (block.kind === "code") return [];
  const lines = block.text.map((line, i) => ({ line, at: block.at[i] ?? 0 }));
  return block.kind === "list" || block.kind === "quote" ? lines.map((entry) => [entry]) : [lines];
}

function runSpoilerSpans(run) {
  const offsets = [];
  run.forEach(({ line, at }, i) => {
    for (let k = 0; k < line.length; k += 1) offsets.push(at + k);
    if (i < run.length - 1) offsets.push(at + line.length);
  });
  return tokenizeInline(run.map(({ line }) => line).join("\n"))
    .filter((token) => token.type === "spoiler")
    .map(({ start, end }) => [offsets[start] ?? 0, (offsets[end - 1] ?? 0) + 1]);
}

/** The body with every rendered spoiler (markers included) replaced by the mask. */
export function maskSpoilers(text) {
  const value = String(text ?? "");
  if (!value.includes(SPOILER_MARK)) return value;
  const spans = scanBlocks(value).flatMap(inlineRuns).flatMap(runSpoilerSpans).sort((a, b) => a[0] - b[0]);
  let out = "";
  let cursor = 0;
  for (const [start, end] of spans) {
    if (start < cursor) continue;
    out += value.slice(cursor, start) + SPOILER_MASK;
    cursor = end;
  }
  return out + value.slice(cursor);
}

/** A post's words on one line: spoilers covered, and no marks around bold words, links or code. */
export const plainWords = (text) => parseBlocks(maskSpoilers(text)).flatMap((block) => block.text)
  .map((line) => tokenizeInline(line).map((token) => (token.type === "spoiler" ? SPOILER_MASK : token.text)).join(""))
  .join(" ").replace(/\s+/g, " ").trim();

const ELLIPSIS = "\u2026";

/** maskSpoilers, cut to `max` UTF-16 units with an ellipsis, never splitting a surrogate pair. */
export function maskedExcerpt(text, max) {
  const masked = maskSpoilers(text);
  if (masked.length <= max) return masked;
  const lead = masked.charCodeAt(max - 1);
  const cut = lead >= 0xd800 && lead <= 0xdbff ? max - 1 : max;
  return masked.slice(0, cut) + ELLIPSIS;
}
