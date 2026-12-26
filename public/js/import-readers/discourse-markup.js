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
import { decodeEntities } from './markup.js';

/** An upload the post points at: by sha1 (upload://, /original/ paths) or
 *  by its stored url (old /uploads/default/123/ab12.png paths). */
                            
                      
                     
                                                          
                  
                                                                 
                
 

                                  
               
                       
                                                                          
                         
                
 

const BASE62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SHA1_HEX_LEN = 40;
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
const CODE_MARK = '\u0001';
/** Nested blocks unwrap innermost first; this caps the passes. */
const MAX_NESTING = 20;

/** Discourse's upload:// short name -> sha1 hex (40 chars), or null. */
export function sha1FromBase62(encoded        )                {
  if (!/^[0-9A-Za-z]{1,28}$/.test(encoded)) return null;
  let n = 0n;
  for (const c of encoded) n = n * 62n + BigInt(BASE62.indexOf(c));
  const hex = n.toString(16);
  return hex.length > SHA1_HEX_LEN ? null : hex.padStart(SHA1_HEX_LEN, '0');
}

/** sha1 hex -> Discourse's base62 short name (not zero-padded). */
export function base62FromSha1(sha1        )         {
  let n = BigInt(`0x${sha1}`);
  if (n === 0n) return '0';
  let out = '';
  while (n > 0n) {
    out = BASE62[Number(n % 62n)] + out;
    n /= 62n;
  }
  return out;
}

const SHA_IN_PATH = /\/original\/\d+X\/(?:[./\w-]*\/)?([0-9a-f]{40})(?:\.[\w-]+)?$/i;

/** An upload ref for a link target, or null when it isn't one. */
export function uploadRef(target        , inline         , label        )                   {
  const t = target.trim();
  const short = /^upload:\/\/([0-9A-Za-z]+)(?:\.[\w-]+)?$/.exec(t);
  if (short) {
    const sha1 = sha1FromBase62(short[1] ?? '');
    return sha1 === null ? null : { sha1, url: null, inline, label };
  }
  const at = t.indexOf('/uploads/');
  if (at === -1 || !(at === 0 || t.startsWith('//') || /^https?:\/\//i.test(t))) return null;
  const path = t.slice(at).split(/[?#]/)[0] ?? '';
  const sha = SHA_IN_PATH.exec(path);
  return { sha1: sha ? (sha[1] ?? '').toLowerCase() : null, url: path, inline, label };
}

               
                       
                         
                
                 
 

function keep(ctx     , code        )         {
  ctx.code.push(code);
  return `${CODE_MARK}${ctx.code.length - 1}${CODE_MARK}`;
}

/** Fenced blocks out first (kept verbatim), then the rest converted. */
function splitFences(raw        , ctx     )         {
  const lines = raw.split('\n');
  const out           = [];
  let fence                                                       = null;
  for (const line of lines) {
    if (fence) {
      fence.body.push(line);
      const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
      if (close && (close[1] ?? '')[0] === fence.char && (close[1] ?? '').length >= fence.len) {
        out.push(keep(ctx, fence.body.join('\n')));
        fence = null;
      }
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open) {
      const mark = open[1] ?? '```';
      fence = { char: mark[0] ?? '`', len: mark.length, body: [line] };
      continue;
    }
    out.push(line);
  }
  if (fence) out.push(keep(ctx, fence.body.join('\n')));
  return out.join('\n');
}

function protectInlineCode(s        , ctx     )         {
  return s.replace(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, (m) => keep(ctx, m));
}

function altText(alt        )         {
  return (alt.split('|')[0] ?? '').trim();
}

/** A picture: an upload is attached (or, in a quote, named); a remote one
 *  stays as a link. */
function image(ctx     , alt        , src        , quoted         )         {
  const label = altText(alt);
  const ref = uploadRef(src, true, label);
  if (ref) {
    if (quoted) return label === '' ? '(image)' : `(image: ${label})`;
    ctx.uploads.push(ref);
    return '';
  }
  const url = src.trim();
  if (!quoted) ctx.remoteImages.push(url);
  if (!SAFE_LINK.test(url)) return label;
  return label === '' ? url : `[${label.replace(/[[\]]/g, '')}](${url})`;
}

const MD_IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"\n]*")?\s*\)/g;
const HTML_IMG = /<img\b[^>]*>/gi;
const BB_IMG = /\[img\]([\s\S]*?)\[\/img\]/gi;

function attr(tag        , name        )         {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
}

function images(s        , ctx     , quoted         )         {
  return s
    .replace(MD_IMAGE, (_m, alt        , src        ) => image(ctx, alt, src, quoted))
    .replace(HTML_IMG, (tag) => image(ctx, attr(tag, 'alt'), attr(tag, 'src'), quoted))
    .replace(BB_IMG, (_m, src        ) => image(ctx, '', src, quoted));
}

/** [name.pdf|attachment](upload://...) and [text](/uploads/...) links. */
function uploadLinks(s        , ctx     , quoted         )         {
  return s.replace(/\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?\s*\)/g, (m, text        , target        ) => {
    const label = altText(text);
    const ref = uploadRef(target, false, label);
    if (!ref) return m;
    if (!quoted) ctx.uploads.push(ref);
    return label;
  });
}

function quoteName(value        )         {
  const v = value.trim().replace(/^["']|["']$/g, '');
  return (v.split(',')[0] ?? '').trim();
}

/** Unwraps [tag ...]...[/tag] innermost first. */
function unwrap(s        , tag        , render                                          )         {
  const re = new RegExp(`\\[${tag}(?:=([^\\]\\n]*))?(?:\\s[^\\]\\n]*)?\\]((?:(?!\\[${tag}[=\\s\\]])[\\s\\S])*?)\\[\\/${tag}\\]`, 'gi');
  let cur = s;
  for (let i = 0; i < MAX_NESTING; i++) {
    const next = cur.replace(re, (_m, value                    , inner        ) => render(value ?? '', inner));
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

function trimBlock(s        )         {
  return s.replace(/^\s*\n/, '').replace(/\n\s*$/, '').trim();
}

function blocks(s        , ctx     )         {
  let out = unwrap(s, 'quote', (value, inner) => {
    const name = quoteName(value);
    const body = trimBlock(uploadLinks(images(inner, ctx, true), ctx, true)).replace(/\n{3,}/g, '\n\n');
    const lines = body === '' ? [] : body.split('\n');
    const [first = '', ...rest] = lines;
    const head = name === '' ? `> ${first}` : `> @${name}: ${first}`;
    return `\n\n${[head.trimEnd(), ...rest.map((l) => (l.trim() === '' ? '>' : `> ${l}`))].join('\n')}\n\n`;
  });
  out = unwrap(out, 'details', (value, inner) => {
    const summary = value.trim().replace(/^"([^"]*)".*$/, '$1').replace(/^'([^']*)'.*$/, '$1').trim();
    const body = trimBlock(inner);
    return `\n\n${summary === '' ? '' : `**${summary}**\n\n`}${body}\n\n`;
  });
  out = unwrap(out, 'spoiler', (_v, inner) => {
    const body = inner.trim();
    return body === '' ? '' : `||${body}||`;
  });
  out = unwrap(out, 'poll', (_v, inner) => {
    ctx.polls++;
    return `\n\n${trimBlock(inner)}\n\n`;
  });
  return out;
}

function safeLink(text        , href        )         {
  const h = href.trim();
  const t = text.trim();
  if (!SAFE_LINK.test(h)) return text;
  return t === '' || t === h ? h : `[${t.replace(/[[\]]/g, '')}](${h.replace(/[()\s]/g, encodeURIComponent)})`;
}

function bbcodeInline(s        )         {
  return s
    .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '**$1**')
    .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '*$1*')
    .replace(/\[s\]([\s\S]*?)\[\/s\]/gi, '~~$1~~')
    .replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '$1')
    .replace(/\[url=([^\]\n]+)\]([\s\S]*?)\[\/url\]/gi, (_m, href        , text        ) => safeLink(text, href.replace(/^["']|["']$/g, '')))
    .replace(/\[url\]([\s\S]*?)\[\/url\]/gi, (_m, href        ) => safeLink('', href));
}

const INLINE_MARKS                         = { b: '**', strong: '**', i: '*', em: '*', s: '~~', del: '~~', strike: '~~' };

const HTML_TAG = /<(\/?)([A-Za-z][A-Za-z0-9-]*)(\s[^<>]*)?\/?>/y;
const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li', 'table', 'tr']);

/**
 * Leftover HTML in a cooked/raw post -> forum markup, by scanning tags one at
 * a time (links become markdown links, line breaks and blocks become new
 * lines, bold/italic/strike become marks, every other tag goes).
 * The result is forum markup that the client renders as text, never HTML.
 */
function html(s        )         {
  let out = '';
  let link                                         = null;
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) return out + s.slice(i);
    out += s.slice(i, lt);
    HTML_TAG.lastIndex = lt;
    const m = HTML_TAG.exec(s);
    if (!m) {
      out += '<';
      i = lt + 1;
      continue;
    }
    i = lt + m[0].length;
    const closing = m[1] === '/';
    const tag = (m[2] ?? '').toLowerCase();
    if (tag === 'a') {
      if (!closing) link = { href: attr(m[3] ?? '', 'href'), start: out.length };
      else if (link) {
        out = out.slice(0, link.start) + safeLink(out.slice(link.start), link.href);
        link = null;
      }
    } else if (tag === 'br') out += '\n';
    else if (INLINE_MARKS[tag] !== undefined) out += INLINE_MARKS[tag];
    else if (BLOCK_TAGS.has(tag)) out += '\n';
  }
  return out;
}

function finish(s        , ctx     )         {
  return s
    .replace(/^(#{4,6})(?=\s)/gm, '###')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(new RegExp(`${CODE_MARK}(\\d+)${CODE_MARK}`, 'g'), (_m, i        ) => ctx.code[Number(i)] ?? '');
}

// Lines that make markdown-it start a block of raw HTML (CommonMark 4.6),
// after any quote or list marks.
const LINE_MARKS = /^[ \t]*(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]*)*/;
const HTML_BLOCK = new RegExp(
  '^<(?:[!?]|(?:script|pre|style|textarea)(?:[\\s>]|$)|/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|' +
  'fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|' +
  'search|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[\\s>]|/>|$)|/?[a-z][^<>]*>[ \\t]*$)', 'i');

/** Is the text at `at` inside a block of raw HTML? A block runs to the next
 *  empty line, so any line above it in the same paragraph can start one. */
function inHtmlBlock(s        , at        )          {
  const start = Math.max(0, s.lastIndexOf('\n\n', at));
  const end = s.indexOf('\n', at);
  return s.slice(start, end < 0 ? s.length : end).split('\n').some((line) => HTML_BLOCK.test(line.replace(LINE_MARKS, '')));
}

/**
 * HTML comments out, before pictures and links are collected. One that never
 * closes hides the rest of the post when it is raw HTML (Discourse's
 * sanitizer drops it all), and is plain words in the middle of a sentence.
 */
function withoutComments(s        )         {
  let out = '';
  let i = 0;
  for (;;) {
    const open = s.indexOf('<!--', i);
    if (open < 0) return out + s.slice(i);
    out += s.slice(i, open);
    const close = s.indexOf('-->', open + 4);
    if (close >= 0) {
      i = close + 3;
      continue;
    }
    return inHtmlBlock(s, open) ? out : out + s.slice(open);
  }
}

/** Converts one Discourse post `raw`. */
export function convertDiscourseRaw(raw        )                  {
  const ctx      = { uploads: [], remoteImages: [], polls: 0, code: [] };
  let s = raw.replace(/\r\n?/g, '\n').replaceAll(CODE_MARK, '');
  s = splitFences(s, ctx);
  s = protectInlineCode(s, ctx);
  s = withoutComments(s);
  s = blocks(s, ctx);
  s = images(s, ctx, false);
  s = uploadLinks(s, ctx, false);
  s = bbcodeInline(s);
  s = html(s);
  s = decodeEntities(s);
  return { text: finish(s, ctx), uploads: ctx.uploads, remoteImages: ctx.remoteImages, polls: ctx.polls };
}
