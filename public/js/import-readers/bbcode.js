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

// Parsers that turn stored old-forum text into the MNode tree
// (api/import/forums/markup.ts):
//
//   parseBbcode(text)            XenForo 2: [B], [URL=..], [QUOTE="a, post: 1"]
//   parseBbcode(text, { uid })   phpBB 3.0: [b:uid] tags, HTML-escaped text,
//                                smilies and magic links as HTML comments
//   parseS9e(xml)                phpBB 3.1+: <r><B><s>[b]</s>..<e>[/b]</e></B></r>
//
// A tag that never closes, or closes without opening, stays as typed.
import { decodeEntities,                           } from './markup.js';

const KNOWN = new Set([
  'B', 'I', 'U', 'S', 'STRIKE', 'COLOR', 'SIZE', 'FONT', 'URL', 'EMAIL', 'IMG', 'QUOTE',
  'CODE', 'ICODE', 'PHP', 'HTML', 'PLAIN', 'LIST', '*', 'LI', 'LEFT', 'CENTER', 'RIGHT',
  'JUSTIFY', 'INDENT', 'SPOILER', 'ISPOILER', 'MEDIA', 'ATTACH', 'ATTACHMENT', 'USER',
  'HEADING', 'TABLE', 'TR', 'TD', 'TH', 'SUB', 'SUP', 'FLASH', 'YOUTUBE', 'HR', 'ALIGN',
]);
/** Their content is kept as typed, tags and all. */
const RAW = new Set(['CODE', 'ICODE', 'PHP', 'HTML', 'PLAIN']);

                                
                                                                               
               
 

                                 
              
 

function parseOptions(opt        , decode                       )                                                   {
  const attrs                         = {};
  let value = '';
  let rest = opt;
  if (rest.startsWith('=')) {
    const m = /^=\s*("([^"]*)"|'([^']*)'|([^\s]*))/.exec(rest);
    // An unquoted [url=...] value runs to the end (it may hold spaces).
    const quoted = m?.[2] ?? m?.[3];
    value = quoted !== undefined ? quoted : rest.slice(1).trim();
    rest = quoted !== undefined && m ? rest.slice(m[0].length) : '';
  }
  for (const m of rest.matchAll(/([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*("([^"]*)"|'([^']*)'|(\S+))/g)) {
    attrs[(m[1] ?? '').toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? '');
  }
  return { value: decode(value), attrs };
}

/** phpBB 3.0 stores smilies and auto-links as HTML; keep their text. */
const PHPBB3_SMILIE = /<!-- s(\S*?) --><img [^>]*?\/?><!-- s\1 -->/y;
const PHPBB3_AUTOLINK = /<!-- [mlw] --><a [^>]*?href="([^"]*)"[^>]*>[\s\S]*?<\/a><!-- [mlw] -->/y;
const PHPBB3_EMAIL = /<!-- e --><a [^>]*>([\s\S]*?)<\/a><!-- e -->/y;

function matchAt(re        , s        , at        )                         {
  re.lastIndex = at;
  return re.exec(s);
}

/**
 * A scan, not a replace chain: every "<!--" either matches one of phpBB's
 * wrappers (smilie code, auto-link href, e-mail text are kept) or starts a
 * comment that is skipped up to its "-->". Body text is forum markup, never
 * HTML, so nothing here is a security boundary.
 */
function cleanPhpbb3Html(s        )         {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const at = s.indexOf('<!--', i);
    if (at < 0) return out + s.slice(i);
    out += s.slice(i, at);
    const m = matchAt(PHPBB3_SMILIE, s, at) ?? matchAt(PHPBB3_AUTOLINK, s, at) ?? matchAt(PHPBB3_EMAIL, s, at);
    if (m) {
      out += m[1] ?? '';
      i = at + m[0].length;
      continue;
    }
    const close = s.indexOf('-->', at + 4);
    i = close < 0 ? s.length : close + 3;
  }
  return out;
}

                 
              
                 
               
              
                
 

function tokenPattern(uid                    )         {
  if (uid !== undefined) {
    const u = uid.replace(/[^A-Za-z0-9]/g, '');
    return new RegExp(`\\[(/?)(\\*|[A-Za-z][A-Za-z0-9]*)([^\\[\\]]*?)(?::[mou])?:${u}\\]`, 'g');
  }
  return /\[(\/?)(\*|[A-Za-z][A-Za-z0-9]*)((?:=|\s)[^[\]]*?)?\]/g;
}

function tokens(text        , uid                    )          {
  const out          = [];
  for (const m of text.matchAll(tokenPattern(uid))) {
    const name = (m[2] ?? '').toUpperCase();
    if (uid === undefined && !KNOWN.has(name)) continue;
    let opt = m[3] ?? '';
    if (m[1] === '/' && uid !== undefined) opt = '';
    out.push({ raw: m[0], close: m[1] === '/', name: name === '*' ? 'LI' : name, opt, index: m.index });
  }
  return out;
}

/** Parse BBCode into the markup tree. */
export function parseBbcode(input        , options                = {})          {
  const uid = options.uid !== undefined && options.uid !== '' ? options.uid : undefined;
  const decode = uid !== undefined ? decodeEntities : (s        ) => s;
  const text = uid !== undefined ? cleanPhpbb3Html(input) : input;
  const root       = { tag: '', value: '', attrs: {}, children: [], raw: '' };
  const stack         = [root];
  const top = ()       => stack[stack.length - 1] ?? root;
  const toks = tokens(text, uid);
  let at = 0;
  let k = 0;
  while (k < toks.length) {
    const t = toks[k]         ;
    if (t.index < at) {
      k += 1;
      continue;
    }
    if (t.index > at) top().children.push(decode(text.slice(at, t.index)));
    at = t.index + t.raw.length;
    k += 1;
    if (!t.close) {
      if (t.name === 'LI' && top().tag === 'LI') stack.pop();
      const { value, attrs } = parseOptions(t.opt, decode);
      const el       = { tag: t.name, value, attrs, children: [], raw: t.raw };
      top().children.push(el);
      if (RAW.has(t.name)) {
        const closeAt = toks.findIndex((c, i) => i >= k && c.close && c.name === t.name);
        if (closeAt === -1) {
          el.children.push(decode(text.slice(at)));
          at = text.length;
          break;
        }
        const close = toks[closeAt]         ;
        el.children.push(decode(text.slice(at, close.index)));
        at = close.index + close.raw.length;
        k = closeAt + 1;
        continue;
      }
      stack.push(el);
      continue;
    }
    const depth = stack.map((s) => s.tag).lastIndexOf(t.name);
    if (depth <= 0) {
      if (t.name !== 'LI') top().children.push(decode(t.raw));
      continue;
    }
    stack.length = depth;
  }
  if (at < text.length) top().children.push(decode(text.slice(at)));
  // Unclosed tags (other than list items) go back to plain text.
  while (stack.length > 1) {
    const el = stack.pop()        ;
    if (el.tag === 'LI') continue;
    const parent = top();
    const i = parent.children.lastIndexOf(el);
    parent.children.splice(i, 1, decode(el.raw), ...el.children);
  }
  return strip(root.children);
}

/** Drop the parser-only `raw` field. */
function strip(nodes         )          {
  return nodes.map((n) => {
    if (typeof n === 'string') return n;
    return { tag: n.tag, value: n.value, attrs: n.attrs, children: strip(n.children) };
  });
}

// ---------------------------------------------------------------- s9e XML

/** Does this look like phpBB 3.1+ stored text? */
export function isS9e(text        )          {
  return /^\s*<([rt])[\s>][\s\S]*<\/\1>\s*$/.test(text) || /^\s*<[rt]\/>\s*$/.test(text);
}

/** <s>, <e> hold the typed BBCode itself; <i> holds ignored text. */
const S9E_HIDDEN = new Set(['s', 'e', 'i']);

/** Parse phpBB 3.1+ s9e XML into the markup tree. */
export function parseS9e(xml        )          {
  const root           = { tag: '', value: '', attrs: {}, children: [] };
  const stack                                                    = [{ el: root, name: '', hidden: false }];
  const pattern = /<(\/?)([A-Za-z0-9_*]+)((?:\s+[A-Za-z0-9_:-]+="[^"]*")*)\s*(\/?)>/g;
  let at = 0;
  const cur = () => stack[stack.length - 1] ?? { el: root, name: '', hidden: false };
  const addText = (s        ) => {
    if (s !== '' && !cur().hidden) cur().el.children.push(decodeEntities(s));
  };
  for (const m of xml.matchAll(pattern)) {
    addText(xml.slice(at, m.index));
    at = m.index + m[0].length;
    const name = m[2] ?? '';
    if (m[1] === '/') {
      const idx = stack.map((s) => s.name).lastIndexOf(name);
      if (idx > 0) stack.length = idx;
      continue;
    }
    if (name === 'br') {
      if (xml[at] !== '\n') addText('\n');
      continue;
    }
    if (name === 'r' || name === 't') continue;
    const attrs                         = {};
    for (const a of (m[3] ?? '').matchAll(/([A-Za-z0-9_:-]+)="([^"]*)"/g)) {
      attrs[(a[1] ?? '').toLowerCase()] = decodeEntities(a[2] ?? '');
    }
    const hidden = cur().hidden || S9E_HIDDEN.has(name);
    const tag = name === '*' ? 'LI' : name.toUpperCase();
    const el           = { tag, value: '', attrs, children: [] };
    if (!hidden) cur().el.children.push(el);
    if (m[4] !== '/') stack.push({ el, name, hidden });
  }
  addText(xml.slice(at));
  return root.children;
}
