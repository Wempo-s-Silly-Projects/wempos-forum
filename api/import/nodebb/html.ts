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

// NodeBB post HTML -> forum markup. Pure string work, no DOM: a small
// tolerant tokenizer builds the same tree (MNode) the phpBB/XenForo
// readers use, and their renderer (forums/markup.ts) writes the markup.
// The output is text for a post body, never HTML.
//
// Handled: p, br, strong/b, em/i, del/s/strike, code, pre, blockquote, a,
// ul/ol/li, h1-h6, table, img. NodeBB's quote ("@name said in ...:" then a
// blockquote) becomes "> @name: ...". Emoji pictures become their text.
// Pictures from the forum itself (/assets/uploads/...) are copied as
// images; pictures from elsewhere stay as a link and are listed as missing.
import type { ImportImage, MissingItem } from '../bundle.ts';
import { hiddenPartItems, imageType } from '../forums/common.ts';
import { visibleHtml } from '../forums/html-text.ts';
import { decodeEntities, type MElement, type MNode, renderTree, textOf } from '../forums/markup.ts';

const VOID_TAGS = new Set(['br', 'img', 'hr', 'input', 'wbr', 'source', 'meta', 'link', 'col', 'area', 'embed', 'track']);
const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'math', 'button', 'textarea', 'select']);
const EMBED_TAGS = new Set(['iframe', 'video', 'audio', 'object']);
const FLATTEN = new Set(['THEAD', 'TBODY', 'TFOOT']);
// Linear on purpose: the old forum's HTML is untrusted, so an unclosed
// comment runs to the end (as in a browser), a tag name can't be split by
// backtracking, and attributes stop at the next "<".
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*(?:>|$)|<\/?([A-Za-z][A-Za-z0-9-]*)(?![A-Za-z0-9-])((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const SAID = /^\s*@([^\s:]+)\s+said(?:\s+in\s+[\s\S]*)?:\s*$/;
const SAFE_LINK = /^(https?:\/\/|mailto:)/i;
const MAX_DEPTH = 40;

interface Raw { tag: string; attrs: Record<string, string>; children: MNode[] }

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR)) {
    const name = (m[1] ?? '').toLowerCase();
    if (name === '' || name in out) continue;
    out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/** Tolerant HTML -> tree with lower-case tag names. Stray end tags are
 *  ignored, unclosed tags close at the end. */
export function parseHtml(source: string): MNode[] {
  return readShown(visibleHtml(source).text);
}

function readShown(html: string): MNode[] {
  const root: Raw = { tag: '#root', attrs: {}, children: [] };
  const stack: Raw[] = [root];
  let skipping: string | null = null;
  let last = 0;
  const top = (): Raw => stack[stack.length - 1] ?? root;
  const inPre = (): boolean => stack.some((r) => r.tag === 'pre');
  const text = (s: string): void => {
    if (s === '' || skipping !== null) return;
    const t = decodeEntities(s);
    top().children.push(inPre() ? t : t.replace(/\s+/g, ' '));
  };
  for (const m of html.matchAll(TOKEN)) {
    text(html.slice(last, m.index));
    last = (m.index ?? 0) + m[0].length;
    const name = (m[1] ?? '').toLowerCase();
    if (name === '') continue; // comment, doctype, CDATA
    const closing = m[0].startsWith('</');
    if (skipping !== null) {
      if (closing && name === skipping) skipping = null;
      continue;
    }
    if (closing) {
      const at = stack.map((r) => r.tag).lastIndexOf(name);
      if (at > 0) stack.length = at;
      continue;
    }
    if (SKIP_TAGS.has(name)) {
      if (!m[0].endsWith('/>')) skipping = name;
      continue;
    }
    // A paragraph can't hold another one: a new <p> ends the open one.
    if (name === 'p' && top().tag === 'p') stack.pop();
    const el: Raw = { tag: name, attrs: parseAttrs(m[2] ?? ''), children: [] };
    top().children.push(el as unknown as MElement);
    if (!VOID_TAGS.has(name) && !m[0].endsWith('/>') && stack.length < MAX_DEPTH) stack.push(el);
  }
  text(html.slice(last));
  return root.children;
}

export interface HtmlContext {
  /** The old forum's address (normalised, no trailing slash). */
  baseUrl: string;
  /** The post's id, for image ids and report lines. */
  postId: string;
  /** Place name for the report. */
  place: string;
}

export interface HtmlResult {
  body: string;
  images: ImportImage[];
  missing: MissingItem[];
}

interface Acc { ctx: HtmlContext; origin: string; images: ImportImage[]; missing: MissingItem[] }

function el(tag: string, children: MNode[], attrs: Record<string, string> = {}, value = ''): MElement {
  return { tag, value, attrs, children };
}

function absolute(href: string, acc: Acc): string | null {
  const h = href.trim();
  if (h === '' || /^(javascript|data|vbscript):/i.test(h)) return null;
  try {
    return new URL(h, `${acc.ctx.baseUrl}/`).toString();
  } catch {
    return null;
  }
}

function isEmoji(attrs: Record<string, string>): boolean {
  return /\bemoji\b/.test(attrs.class ?? '') || (attrs.src ?? '').includes('/plugins/nodebb-plugin-emoji/');
}

function fileName(url: URL): string {
  const last = url.pathname.split('/').filter((p) => p !== '').pop() ?? 'image';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function convertImg(attrs: Record<string, string>, acc: Acc): MNode[] {
  if (isEmoji(attrs)) return [attrs.alt ?? attrs.title ?? ''];
  const at = { sourceId: acc.ctx.postId, place: acc.ctx.place };
  const src = absolute(attrs.src ?? '', acc);
  if (src === null) {
    acc.missing.push({ kind: 'image', reason: 'unsupported', ...at, detail: 'inline picture with no address' });
    return [];
  }
  const url = new URL(src);
  if (url.origin === acc.origin) {
    const filename = fileName(url);
    const contentType = imageType('', filename);
    acc.images.push({
      sourceId: `${acc.ctx.postId}:img${acc.images.length + 1}`, url: src, filename, size: 0,
      ...(contentType ? { contentType } : {}),
    });
    return [];
  }
  acc.missing.push({ kind: 'image', reason: 'unsupported', ...at, detail: src.slice(0, 300) });
  if (!SAFE_LINK.test(src)) return [];
  return [el('URL', [attrs.alt?.trim() || src], { url: src })];
}

/** "@name said in [x]:" paragraph followed by a blockquote -> name. */
function saidName(node: MNode | undefined): string | null {
  if (node === undefined || typeof node === 'string' || node.tag !== 'p') return null;
  const m = SAID.exec(textOf(node.children));
  return m ? (m[1] ?? null) : null;
}

function quoteWith(name: string, quote: MElement, acc: Acc): MElement {
  const inner = convertNodes(quote.children, acc);
  const firstP = inner.findIndex((n) => typeof n !== 'string' && n.tag === 'P');
  const lead = `@${name}: `;
  if (firstP !== -1) {
    const p = inner[firstP] as MElement;
    inner[firstP] = el('P', [lead, ...p.children]);
  } else inner.unshift(lead);
  return el('QUOTE', inner);
}

function nextNonBlank(nodes: readonly MNode[], from: number): number {
  let i = from;
  while (i < nodes.length && typeof nodes[i] === 'string' && (nodes[i] as string).trim() === '') i += 1;
  return i;
}

function convertNodes(nodes: readonly MNode[], acc: Acc): MNode[] {
  const out: MNode[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n === undefined) continue;
    if (typeof n === 'string') {
      // Pictures pulled out of the text leave their spaces behind: merge them.
      const prev = out[out.length - 1];
      const t = typeof prev === 'string' && /[ \n]$/.test(prev) ? n.replace(/^ +/, '') : n;
      if (t !== '') out.push(t);
      continue;
    }
    const name = saidName(n);
    const q = name === null ? -1 : nextNonBlank(nodes, i + 1);
    const quote = q === -1 ? undefined : nodes[q];
    if (name !== null && quote !== undefined && typeof quote !== 'string' && quote.tag === 'blockquote') {
      out.push(quoteWith(name, quote, acc));
      i = q;
      continue;
    }
    out.push(...convertElement(n, acc));
  }
  return out;
}

function convertLink(e: MElement, acc: Acc): MNode[] {
  const kids = convertNodes(e.children, acc);
  // @mentions link to /uid/N or /user/x: keep just the "@name" text.
  if (/plugin-mentions/.test(e.attrs.class ?? '')) return [textOf(kids)];
  const href = absolute(e.attrs.href ?? '', acc);
  return href === null ? kids : [el('URL', kids, { url: href })];
}

function convertPre(e: MElement): MNode[] {
  const code = e.children.find((c): c is MElement => typeof c !== 'string' && c.tag === 'code');
  const lang = /(?:^|\s)(?:language|lang)-([A-Za-z0-9_+-]+)/.exec(code?.attrs.class ?? e.attrs.class ?? '')?.[1] ?? '';
  return [el('CODE', [textOf(e.children)], lang ? { lang } : {})];
}

function convertElement(e: MElement, acc: Acc): MNode[] {
  const kids = (): MNode[] => convertNodes(e.children, acc);
  const tag = e.tag;
  if (EMBED_TAGS.has(tag)) {
    const src = absolute(e.attrs.src ?? e.attrs.data ?? '', acc) ?? tag;
    acc.missing.push({ kind: 'embed', reason: 'embed', sourceId: acc.ctx.postId, place: acc.ctx.place, detail: src.slice(0, 300) });
    return SAFE_LINK.test(src) ? [`\n${src}\n`] : [];
  }
  if (/^h[1-6]$/.test(tag)) return [el('HEADING', kids(), {}, tag.slice(1))];
  switch (tag) {
    case 'br': return ['\n'];
    case 'hr': return ['\n\n'];
    case 'img': return convertImg(e.attrs, acc);
    case 'a': return convertLink(e, acc);
    case 'pre': return convertPre(e);
    case 'code': return [el('ICODE', [textOf(e.children)])];
    case 'blockquote': return [el('QUOTE', kids())];
    case 'ul': return [el('LIST', kids())];
    case 'ol': return [el('LIST', kids(), {}, '1')];
    case 'p': case 'div': return [el('P', kids())];
    case 'strong': case 'b': case 'em': case 'i': case 'del': case 's': case 'strike':
    case 'li': case 'table': case 'tr': case 'td': case 'th':
      return [el(tag.toUpperCase(), kids())];
    default: {
      const up = tag.toUpperCase();
      return FLATTEN.has(up) ? kids().filter((k) => typeof k !== 'string') : kids();
    }
  }
}

/** Convert one post's HTML. */
/** Scripts and styles were never words: nothing to tell the owner. */
const hadWords = (part: string): boolean => !/^<(?:script|style)\b/i.test(part);

export function convertHtml(html: string, ctx: HtmlContext): HtmlResult {
  const acc: Acc = { ctx, origin: new URL(ctx.baseUrl).origin, images: [], missing: [] };
  const seen = visibleHtml(html);
  const tree = convertNodes(readShown(seen.text), acc);
  const r = renderTree(tree);
  return { body: r.text, images: acc.images, missing: [...acc.missing, ...hiddenPartItems(seen.hidden.filter(hadWords).length, ctx.postId, ctx.place)] };
}
