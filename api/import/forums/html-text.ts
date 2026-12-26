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

// HTML inside old posts, for the readers whose forum allowed it (MyBB boards
// with HTML switched on, Discourse).
//
//   visibleHtml(s)   what a browser would show: comments, display:none and
//                    the like go, with everything in them
//   htmlToMarkup(s)  the tags that are left -> forum markup
//
// Pure string work. The result is text for a post body, never HTML. When a
// tag is too broken to tell, the hidden side wins: staff notes must not
// come out because somebody forgot a closing tag.
import { decodeEntities } from './markup.ts';

export interface VisibleHtml {
  text: string;
  /** The parts that were taken out, tags and all. */
  hidden: string[];
}

interface Tag { name: string; closing: boolean; attrs: ReadonlyMap<string, string>; end: number }

const TAG_NAME = /<(\/?)([A-Za-z][^\s/>]*)/y;
const GAP = /[\s/]*/y;
const ATTR = /([^\s/>=][^\s/>=]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>][^\s>]*)))?/y;
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Never shown as text by a browser that runs scripts. */
const UNSEEN = new Set(['script', 'style', 'template', 'noscript', 'noframes', 'noembed', 'title', 'head']);
/** These show themselves; the words inside are for browsers that can't. */
const PLAYERS = new Set(['iframe', 'object', 'audio', 'video', 'canvas']);
const PLAYER_PARTS = /<(?:source|embed)\b[^<>]*>/gi;
/** Inside these only their own end tag counts. */
const RAW_TEXT = new Set(['script', 'style', 'noscript', 'noframes', 'noembed', 'iframe', 'title']);
/** A <p> ends where one of these starts. */
const ENDS_P = new Set(['address', 'article', 'aside', 'blockquote', 'div', 'dl', 'fieldset', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
const HIDDEN_CLASS = /(?:^|\s)(?:hidden|hide|d-none|display-none|invisible)(?:\s|$)/i;
const HIDDEN_STYLE = /(?:^|;)(?:display:none|visibility:(?:hidden|collapse)|opacity:0(?:\.0*)?(?:%|!|;|$)|font-size:0(?:\.0*)?(?:[a-z%]|!|;|$))/;
/** Pushed off the page, or squeezed to nothing. */
const OFF_PAGE = /(?:^|;)(?:left|top|right|text-indent|margin-left|margin-top):-\d{3,}|(?:^|;)clip:rect\(0/;
const SQUEEZED = /(?:^|;)(?:max-)?(?:height|width):0(?:px)?(?:!|;|$)/;

function at(re: RegExp, s: string, index: number): RegExpExecArray | null {
  re.lastIndex = index;
  return re.exec(s);
}

/** The tag that starts at `index`. 'text': no tag, just a "<". 'open': a tag
 *  that never ends; a browser shows nothing from there on, so callers must
 *  stop (reading on would also take forever on "<a <a <a"). */
function readTag(s: string, index: number): Tag | 'text' | 'open' {
  const open = at(TAG_NAME, s, index);
  if (!open) return 'text';
  const attrs = new Map<string, string>();
  let end = index + open[0].length;
  for (;;) {
    end += at(GAP, s, end)?.[0].length ?? 0;
    if (s[end] === '>') return { name: (open[2] ?? '').toLowerCase(), closing: open[1] === '/', attrs, end: end + 1 };
    const m = at(ATTR, s, end);
    if (!m) {
      // A stray quote or "=": step over it.
      if (end >= s.length) return 'open';
      end += 1;
      continue;
    }
    const name = (m[1] ?? '').toLowerCase();
    if (!attrs.has(name)) attrs.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? ''));
    end += m[0].length;
  }
}

function isHidden(tag: Tag): boolean {
  if (UNSEEN.has(tag.name) || tag.attrs.has('hidden')) return true;
  if (tag.name === 'dialog' && !tag.attrs.has('open')) return true;
  if (tag.name === 'input' && tag.attrs.get('type')?.toLowerCase() === 'hidden') return true;
  if (HIDDEN_CLASS.test(tag.attrs.get('class') ?? '')) return true;
  const style = (tag.attrs.get('style') ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '').toLowerCase();
  return HIDDEN_STYLE.test(style) || OFF_PAGE.test(style) || (style.includes('overflow:hidden') && SQUEEZED.test(style));
}

/** Where a comment, <!...> or <?...> that starts at `index` ends. */
function commentEnd(s: string, index: number): number {
  if (!s.startsWith('<!--', index)) {
    const close = s.indexOf('>', index);
    return close < 0 ? s.length : close + 1;
  }
  const empty = /<!---?>/y;
  const none = at(empty, s, index);
  if (none) return index + none[0].length;
  const close = /--!?>/g;
  close.lastIndex = index + 4;
  const m = close.exec(s);
  return m ? m.index + m[0].length : s.length;
}

const isComment = (s: string, index: number): boolean => s[index + 1] === '!' || s[index + 1] === '?';

function rawTextEnd(s: string, tag: Tag): number {
  const close = new RegExp(`</${tag.name}(?=[\\s/>])[^<>]*>`, 'gi');
  close.lastIndex = tag.end;
  const m = close.exec(s);
  return m ? m.index + m[0].length : s.length;
}

/** Where the element opened by `tag` ends, its end tag included. */
function elementEnd(s: string, tag: Tag): number {
  if (RAW_TEXT.has(tag.name)) return rawTextEnd(s, tag);
  let depth = 1;
  let i = tag.end;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) return s.length;
    if (isComment(s, lt)) {
      i = commentEnd(s, lt);
      continue;
    }
    const next = readTag(s, lt);
    if (next === 'open') return s.length;
    if (next === 'text') {
      i = lt + 1;
      continue;
    }
    if (tag.name === 'p' && !next.closing && ENDS_P.has(next.name)) return lt;
    if (next.name === tag.name) depth += next.closing ? -1 : 1;
    if (depth === 0) return next.end;
    i = !next.closing && RAW_TEXT.has(next.name) ? rawTextEnd(s, next) : next.end;
  }
  return s.length;
}

/** What a browser would show of `s`; the tags that stay are left as they
 *  are. An unclosed comment, tag or hidden element hides the rest. */
export function visibleHtml(s: string): VisibleHtml {
  const hidden: string[] = [];
  let text = '';
  let i = 0;
  const cut = (from: number, to: number): void => {
    hidden.push(s.slice(from, to));
    i = to;
  };
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    text += s.slice(i, lt);
    i = lt;
    if (isComment(s, lt)) {
      cut(lt, commentEnd(s, lt));
      continue;
    }
    const tag = readTag(s, lt);
    if (tag === 'open') {
      cut(lt, s.length);
    } else if (tag === 'text') {
      text += '<';
      i = lt + 1;
    } else if (!tag.closing && isHidden(tag)) {
      cut(lt, VOID.has(tag.name) ? tag.end : elementEnd(s, tag));
    } else if (!tag.closing && PLAYERS.has(tag.name)) {
      i = elementEnd(s, tag);
      text += `${s.slice(lt, tag.end)}${(s.slice(tag.end, i).match(PLAYER_PARTS) ?? []).join('')}</${tag.name}>`;
    } else {
      text += s.slice(lt, tag.end);
      i = tag.end;
    }
  }
  return { text: text + s.slice(i), hidden };
}

const SHOWN_ATTRS = new Set(['src', 'data-src', 'href', 'title', 'alt', 'value', 'placeholder', 'label', 'poster', 'data', 'content']);

/** Would a reader see `token` in this HTML? As text, or as the picture,
 *  address or tip of a tag that shows. */
export function showsToken(html: string, token: string): boolean {
  const { text } = visibleHtml(html);
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (text.slice(i, lt < 0 ? text.length : lt).includes(token)) return true;
    if (lt < 0) return false;
    const read = readTag(text, lt);
    const tag = typeof read === 'string' ? null : read;
    if (tag && [...tag.attrs].some(([name, value]) => SHOWN_ATTRS.has(name) && value.includes(token))) return true;
    i = tag ? tag.end : lt + 1;
  }
  return false;
}

const SAFE_LINK = /^(https?:\/\/|mailto:)/i;

export function safeLink(text: string, href: string): string {
  const h = href.trim();
  const t = text.trim();
  if (!SAFE_LINK.test(h)) return text;
  return t === '' || t === h ? h : `[${t.replace(/[[\]]/g, '')}](${h.replace(/[()\s]/g, encodeURIComponent)})`;
}

const INLINE_MARKS: Record<string, string> = { b: '**', strong: '**', i: '*', em: '*', s: '~~', del: '~~', strike: '~~' };
const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li', 'table', 'tr']);

/**
 * Leftover HTML -> forum markup, by scanning tags one at a time (links
 * become markdown links, line breaks and blocks become new lines,
 * bold/italic/strike become marks, every other tag goes).
 */
export function htmlToMarkup(s: string): string {
  let out = '';
  let link: { href: string; start: number } | null = null;
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) return out + s.slice(i);
    out += s.slice(i, lt);
    const tag = readTag(s, lt);
    if (tag === 'open') return out + s.slice(lt);
    if (tag === 'text') {
      out += '<';
      i = lt + 1;
      continue;
    }
    i = tag.end;
    if (tag.name === 'a') {
      if (!tag.closing) link = { href: tag.attrs.get('href') ?? '', start: out.length };
      else if (link) {
        out = out.slice(0, link.start) + safeLink(out.slice(link.start), link.href);
        link = null;
      }
    } else if (tag.name === 'br') out += '\n';
    else if (INLINE_MARKS[tag.name] !== undefined) out += INLINE_MARKS[tag.name];
    else if (BLOCK_TAGS.has(tag.name)) out += '\n';
  }
  return out;
}
