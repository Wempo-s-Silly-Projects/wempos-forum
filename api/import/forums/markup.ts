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

// Old-forum post markup -> forum markup (public/js/markdown.js: **bold**,
// *italic*, ~~strike~~, ||spoiler||, `code`, ``` fences, "# " headings,
// "- " lists, "> " quotes, [text](url)).
//
// Both phpBB storage formats (s9e XML since 3.1, [b:uid] BBCode in 3.0) and
// XenForo's plain BBCode are parsed into one small tree (MNode), then one
// renderer turns the tree into forum markup. Pure string work: the result
// is text for the post body, never HTML.
//
// Things the forum can't show are collected for the owner's report:
// remote [img] pictures (kept as a link) and media embeds.

export interface MElement {
  /** Upper-case tag name: B, QUOTE, URL, LI ('*' is stored as LI)... */
  tag: string;
  /** [tag=value] value, or ''. */
  value: string;
  /** Named attributes (s9e XML, [tag a="b"]), lower-case keys. */
  attrs: Record<string, string>;
  children: MNode[];
}
export type MNode = string | MElement;

export interface RenderResult {
  text: string;
  /** Remote pictures from [img]; the forum doesn't show inline images. */
  remoteImages: string[];
  /** Media embeds (YouTube...), as "site:id" or the URL. */
  embeds: string[];
  /** Parts a visitor of the old forum never saw, left out. */
  hiddenParts?: number;
  /** Attachments named in those parts: ids, file names or addresses. */
  hiddenFiles?: ReadonlySet<string>;
}

interface Ctx {
  remoteImages: string[];
  embeds: string[];
  /** Code block bodies, swapped back in after newline clean-up. */
  code: string[];
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  hellip: '\u2026', ndash: '\u2013', mdash: '\u2014', lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201c', rdquo: '\u201d', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
};

/** Decode HTML/XML character references. Unknown names stay as typed. */
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (m, ref: string) => {
    if (ref.startsWith('#')) {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[ref] ?? m;
  });
}

const SAFE_LINK = /^(https?:\/\/|ftp:\/\/|mailto:)/i;
const CODE_MARK = '\u0001';
const BLOCK_TAGS_CODE = new Set(['CODE', 'PHP', 'HTML', 'PLAIN']);
const DROP_TAGS = new Set(['ATTACH', 'ATTACHMENT', 'HR']);
const ORDERED_LIST = /^(1|a|i|decimal|lower-alpha|upper-alpha|lower-roman|upper-roman)$/i;

/** Plain text of a subtree, no markup. */
export function textOf(nodes: readonly MNode[]): string {
  return nodes.map((n) => (typeof n === 'string' ? n : textOf(n.children))).join('');
}

function wrapInline(inner: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  const [lead, core, trail] = m ? [m[1] ?? '', m[2] ?? '', m[3] ?? ''] : ['', inner, ''];
  return core === '' ? inner : `${lead}${mark}${core}${mark}${trail}`;
}

/** Collapse blank-line runs and put code bodies back. */
function finish(s: string, ctx: Ctx): string {
  return s
    .replace(/(?<![ \t])[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(new RegExp(`${CODE_MARK}(\\d+)${CODE_MARK}`, 'g'), (_m, i: string) => ctx.code[Number(i)] ?? '');
}

function quoteAuthor(el: MElement): string {
  const raw = el.attrs.author ?? el.attrs.name ?? el.value;
  // XenForo: "name, post: 12, member: 3"
  return raw.replace(/,\s*(post|member|thread|user)\s*:[\s\S]*$/i, '').replace(/^["']|["']$/g, '').trim();
}

function renderQuote(el: MElement, ctx: Ctx): string {
  const author = quoteAuthor(el);
  const inner = finish(renderNodes(el.children, ctx), ctx);
  const body = author === '' ? inner : `**${author}** wrote:\n${inner}`;
  const lines = body.split('\n').map((l) => (l === '' ? '>' : `> ${l}`));
  return `\n\n${lines.join('\n')}\n\n`;
}

function renderCode(el: MElement, ctx: Ctx): string {
  const body = textOf(el.children).replace(/^\n+|\n+$/g, '');
  const lang = (el.attrs.lang ?? el.value).replace(/[^A-Za-z0-9_+-]/g, '');
  ctx.code.push(`\`\`\`${lang}\n${body}\n\`\`\``);
  return `\n\n${CODE_MARK}${ctx.code.length - 1}${CODE_MARK}\n\n`;
}

function renderList(el: MElement, ctx: Ctx): string {
  const ordered = ORDERED_LIST.test(el.attrs.type ?? el.value);
  const items = el.children.filter((c): c is MElement => typeof c !== 'string' && c.tag === 'LI');
  const lines = items.map((item, i) => {
    const inner = finish(renderNodes(item.children, ctx), ctx);
    const [first = '', ...rest] = inner.split('\n');
    const mark = ordered ? `${i + 1}. ` : '- ';
    return [`${mark}${first}`, ...rest.map((l) => `  ${l}`)].join('\n');
  });
  return lines.length === 0 ? '' : `\n${lines.join('\n')}\n`;
}

function renderUrl(el: MElement, ctx: Ctx): string {
  const text = renderNodes(el.children, ctx);
  const href = (el.attrs.url ?? el.attrs.email ?? (el.value || textOf(el.children))).trim();
  const link = el.tag === 'EMAIL' && !href.startsWith('mailto:') ? `mailto:${href}` : href;
  if (!SAFE_LINK.test(link)) return text;
  if (el.tag === 'EMAIL') return text.trim() === '' ? href : text;
  if (text.trim() === '' || text.trim() === href) return href;
  return `[${text.replace(/[[\]]/g, '')}](${href.replace(/[()\s]/g, encodeURIComponent)})`;
}

function renderImg(el: MElement, ctx: Ctx): string {
  const src = (el.attrs.src ?? (el.value.startsWith('http') ? el.value : textOf(el.children))).trim();
  if (src === '') return '';
  ctx.remoteImages.push(src);
  return SAFE_LINK.test(src) ? src : '';
}

const MEDIA_LINKS: Record<string, (id: string) => string> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${id}`,
  vimeo: (id) => `https://vimeo.com/${id}`,
};

function renderMedia(el: MElement, ctx: Ctx): string {
  const site = (el.tag === 'MEDIA' ? el.value : el.tag).toLowerCase();
  const id = (el.attrs.id ?? textOf(el.children)).trim();
  const url = el.attrs.url ?? '';
  ctx.embeds.push(url !== '' ? url : `${site}:${id}`);
  if (SAFE_LINK.test(url)) return `\n${url}\n`;
  const make = MEDIA_LINKS[site];
  return make && /^[A-Za-z0-9_-]+$/.test(id) ? `\n${make(id)}\n` : '';
}

function renderTable(el: MElement, ctx: Ctx): string {
  const rows = el.children.filter((c): c is MElement => typeof c !== 'string' && c.tag === 'TR');
  const lines = rows.map((r) => r.children
    .filter((c): c is MElement => typeof c !== 'string' && (c.tag === 'TD' || c.tag === 'TH'))
    .map((c) => finish(renderNodes(c.children, ctx), ctx).replace(/\n/g, ' '))
    .join(' | '));
  return `\n${lines.join('\n')}\n`;
}

function renderEmoji(el: MElement): string {
  const text = textOf(el.children);
  if (text !== '' || !el.attrs.seq) return text;
  try {
    return String.fromCodePoint(...el.attrs.seq.split('-').map((h) => parseInt(h, 16)));
  } catch {
    return '';
  }
}

const MEDIA_TAGS = new Set(['MEDIA', 'YOUTUBE', 'VIMEO', 'DAILYMOTION', 'FACEBOOK', 'TWITTER', 'INSTAGRAM', 'SOUNDCLOUD', 'SPOTIFY', 'TWITCH', 'FLASH', 'TIKTOK', 'REDDIT', 'IMGUR', 'GIFV', 'VIDEO', 'AUDIO']);

function renderElement(el: MElement, ctx: Ctx): string {
  const tag = el.tag;
  if (DROP_TAGS.has(tag)) return '';
  if (BLOCK_TAGS_CODE.has(tag)) return renderCode(el, ctx);
  if (MEDIA_TAGS.has(tag)) return renderMedia(el, ctx);
  switch (tag) {
    case 'B': case 'STRONG': return wrapInline(renderNodes(el.children, ctx), '**');
    case 'I': case 'EM': return wrapInline(renderNodes(el.children, ctx), '*');
    case 'S': case 'STRIKE': case 'DEL': return wrapInline(renderNodes(el.children, ctx), '~~');
    case 'SPOILER': case 'ISPOILER': return wrapInline(renderNodes(el.children, ctx), '||');
    case 'ICODE': {
      const t = textOf(el.children);
      return t.includes('`') ? `\`\` ${t} \`\`` : `\`${t}\``;
    }
    case 'QUOTE': return renderQuote(el, ctx);
    case 'LIST': return renderList(el, ctx);
    case 'URL': case 'EMAIL': return renderUrl(el, ctx);
    case 'IMG': return renderImg(el, ctx);
    case 'TABLE': return renderTable(el, ctx);
    case 'E': case 'EMOJI': return renderEmoji(el);
    case 'HEADING': {
      const level = Math.min(3, Math.max(1, Number(el.value) || 2));
      return `\n${'#'.repeat(level)} ${finish(renderNodes(el.children, ctx), ctx).replace(/\n/g, ' ')}\n`;
    }
    case 'P': return `${renderNodes(el.children, ctx)}\n\n`;
    default: return renderNodes(el.children, ctx);
  }
}

function renderNodes(nodes: readonly MNode[], ctx: Ctx): string {
  let out = '';
  // Asking `out` itself how it ends would copy the whole post for every node.
  let last = '';
  for (const n of nodes) {
    let piece: string;
    if (typeof n !== 'string') piece = renderElement(n, ctx);
    // Text right after a block (quote, list, code) starts its line clean.
    else piece = last.endsWith('\n') ? n.replaceAll(CODE_MARK, '').replace(/^[ \t]+/, '') : n.replaceAll(CODE_MARK, '');
    out += piece;
    if (piece !== '') last = piece;
  }
  return out;
}

/** Render a parsed post to forum markup. */
export function renderTree(nodes: readonly MNode[]): RenderResult {
  const ctx: Ctx = { remoteImages: [], embeds: [], code: [] };
  const text = finish(renderNodes(nodes, ctx), ctx);
  return { text, remoteImages: ctx.remoteImages, embeds: ctx.embeds };
}
