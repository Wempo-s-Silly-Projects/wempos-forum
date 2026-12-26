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

// Flarum post content -> forum markup.
//
// Flarum (1.x and 2.x) stores every comment as s9e XML, the same family as
// phpBB 3.1+, so parseS9e (bbcode.ts) reads it. Flarum adds its own tags,
// rewritten here before the shared renderer (markup.ts) runs:
//   <POSTMENTION id=".." discussionid=".." displayname="..">@"name"#p12</..>
//       -> "@name"; the first one in the same discussion is the reply target
//   <USERMENTION displayname="..">  -> "@name"
//   <TAGMENTION tagname="..">       -> "#name"
//   <C> (inline code)               -> ICODE
//   <H1>..<H6>                      -> HEADING
//   <UPL-IMAGE-PREVIEW url> / <UPL-IMAGE url> (fof/upload, read as
//       UPL_IMAGE_PREVIEW / UPL_IMAGE): dropped when the
//       file comes as an attachment, else a remote picture (link + report).
// Older 1.x posts wrote mentions as @username#12; the attributes win, the
// text is only a fallback.
import { isS9e, parseS9e } from './bbcode.js';
import { CustomCodes, withoutHidden } from './hidden-text.js';
import {                            renderTree,                    textOf } from './markup.js';

                                                  
                                                                       
                     
 

                                    
                                                                                     
                        
                                                                       
                                     
 

/** Flarum keeps no table of codes: only the add-ons' names are known. */
const CODES = new CustomCodes();
const HEADING = /^H([1-6])$/;
const UPLOAD_IMAGE = new Set(['UPL_IMAGE_PREVIEW', 'UPL_IMAGE']);
/** Extension tags with dashes (UPL-IMAGE-PREVIEW); parseS9e reads only
 *  [A-Za-z0-9_*] names, so dashes become underscores first. */
const DASHED_TAG = /<(\/?)([A-Za-z][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)+)(?=[\s/>])/g;

function mentionName(el          )         {
  const attr = el.attrs.displayname ?? el.attrs.username ?? '';
  if (attr.trim() !== '') return attr.trim();
  const m = /^@"?([^"#]*)"?(#p?\d+)?$/.exec(textOf(el.children).trim());
  return (m?.[1] ?? '').trim();
}

                
                             
                     
 

function rewrite(el          , w      )        {
  if (el.tag === 'POSTMENTION') {
    const sameDiscussion = el.attrs.discussionid === undefined || el.attrs.discussionid === w.options.discussionId;
    const id = el.attrs.id;
    if (w.replyToId === undefined && sameDiscussion && id !== undefined && /^\d+$/.test(id)) w.replyToId = id;
    const name = mentionName(el);
    return name === '' ? '' : `@${name}`;
  }
  if (el.tag === 'USERMENTION') {
    const name = mentionName(el);
    return name === '' ? '' : `@${name}`;
  }
  if (el.tag === 'TAGMENTION') {
    const name = (el.attrs.tagname ?? textOf(el.children).replace(/^#/, '')).trim();
    return name === '' ? '' : `#${name}`;
  }
  if (UPLOAD_IMAGE.has(el.tag)) {
    const url = el.attrs.url ?? '';
    if (url === '' || w.options.uploadedUrls?.has(url)) return '';
    return { tag: 'IMG', value: '', attrs: { src: url }, children: [] };
  }
  const children = el.children.map((c) => (typeof c === 'string' ? c : rewrite(c, w)));
  if (el.tag === 'C') return { tag: 'ICODE', value: '', attrs: el.attrs, children };
  const h = HEADING.exec(el.tag);
  if (h) return { tag: 'HEADING', value: h[1] ?? '2', attrs: el.attrs, children };
  return { ...el, children };
}

/** Converts one Flarum comment's stored content. */
export function convertFlarumText(content        , options                    = {})             {
  const all          = isS9e(content)
    ? parseS9e(content.replace(DASHED_TAG, (_m, close        , name        ) => `<${close}${name.replaceAll('-', '_')}`))
    : [content];
  const { tree, count, files } = withoutHidden(all, CODES);
  const w       = { options };
  const rewritten = tree.map((n) => (typeof n === 'string' ? n : rewrite(n, w)));
  const r = renderTree(rewritten);
  return { ...r, hiddenParts: count, hiddenFiles: files, ...(w.replyToId !== undefined ? { replyToId: w.replyToId } : {}) };
}

/** Flarum DATETIME ("2024-03-01 12:00:00", stored UTC) -> unix seconds. */
export function flarumTime(value        )                     {
  const t = value.trim();
  if (t === '' || t.startsWith('0000')) return undefined;
  const ms = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t.replace(' ', 'T') : `${t.replace(' ', 'T')}Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}
