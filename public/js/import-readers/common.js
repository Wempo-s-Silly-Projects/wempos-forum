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

// Pieces both old-forum readers (phpbb.ts, xenforo.ts) share: the batch
// they emit, table-prefix detection, member bookkeeping, and the orderer
// that makes every topic's first post come out before its replies even
// though a dump lists posts in whatever order the table had.
                                                                                                    
                                         
                                                
                                                      

/** One slice of bundle records. Members and places come before (or with)
 *  the first post that uses them. */
                             
                          
                        
                      
                         
 

                                     
                                                                                 
                  
                                                                        
                                                                   
                      
                                                                         
                                                                      
                                                   
                                      
                     
 

export const DEFAULT_BATCH_SIZE = 500;
export const NO_SITE_ADDRESS = 'old site address not given';
export const HIDDEN_DETAIL = 'hidden on old forum';
export const HIDDEN_PART_DETAIL = 'part of the post was hidden from visitors on old forum';
export const TOPIC_HIDDEN_DETAIL = 'topic hidden on old forum';
export const TOPIC_GONE_DETAIL = 'topic missing from backup';

const IMAGE_MIME                         = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
};
const IMAGE_TYPES = new Set(Object.values(IMAGE_MIME));

export function str(v                      )         {
  return v === null || v === undefined ? '' : String(v);
}

export function num(v                      )         {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** image/jpeg etc. for a copyable picture, else null. */
export function imageType(mime        , filename        )                {
  const m = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (IMAGE_TYPES.has(m)) return m;
  if (m !== '' && m !== 'application/octet-stream') return null;
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  return IMAGE_MIME[ext] ?? null;
}

export function siteBase(url                    )                     {
  const t = (url ?? '').trim().replace(/\/+$/, '');
  return t === '' ? undefined : t;
}

function noTables(core                   , label        )        {
  return new Error(`This backup doesn't have the ${label} tables (${core.join(', ')}). Is it the right file?`);
}

/** Pick the prefix whose core tables are all in the dump. `given` (the
 *  owner's choice) must fit, or it's an error rather than an empty import. */
export function pickPrefix(tables                     , core                   , preferred        , label        , given         )         {
  if (given !== undefined) {
    if (!core.every((c) => tables.has(given + c))) throw noTables(core.map((c) => given + c), label);
    return given;
  }
  const [anchor = ''] = core;
  const found           = [];
  for (const t of tables) {
    if (!t.endsWith(anchor)) continue;
    const p = t.slice(0, t.length - anchor.length);
    if (core.every((c) => tables.has(p + c))) found.push(p);
  }
  if (found.includes(preferred)) return preferred;
  const [first] = found.sort();
  if (first === undefined) throw noTables(core.map((c) => `…${c}`), label);
  return first;
}

/** Which prefix bucket a table belongs to, for a pass that doesn't know
 *  the prefix yet. Suffixes are tried in order (longest first). */
export function splitTable(table        , suffixes                   , prefix                    )                                            {
  for (const s of suffixes) {
    if (prefix !== undefined ? table === prefix + s : table.endsWith(s)) {
      return { prefix: table.slice(0, table.length - s.length), suffix: s };
    }
  }
  return null;
}

                         

/** Collects records and hands out full batches. */
export class Batcher {
          batch             = { members: [], places: [], posts: [], missing: [] };
                   size        ;
  constructor(size = DEFAULT_BATCH_SIZE) {
    this.size = Math.max(1, size);
  }
  member(m              )       { this.batch.members.push(m); }
  place(p             )       { this.batch.places.push(p); }
  post(p            )       { this.batch.posts.push(p); }
  missing(m             )       { this.batch.missing.push(m); }
  /** A batch if it's full (or `all` and not empty), else null. */
  take(all = false)                    {
    const b = this.batch;
    const empty = b.members.length + b.places.length + b.posts.length + b.missing.length === 0;
    if (empty || (!all && b.posts.length < this.size)) return null;
    this.batch = { members: [], places: [], posts: [], missing: [] };
    return b;
  }
}

/** Members, sent the first time one of their posts comes. */
export class MemberBook {
                   known = new Map                      ();
                   sent = new Set        ();
  add(m              )       { this.known.set(m.sourceId, m); }
  has(id        )          { return this.known.has(id); }
  /** The author id to use; pushes the member into the batch once. */
  use(id        , fallbackName        , out         )         {
    let m = this.known.get(id);
    if (!m) {
      const name = fallbackName.trim() === '' ? 'former member' : fallbackName.trim();
      m = { sourceId: id, displayName: name, sourceUsername: name };
      this.known.set(id, m);
    }
    if (!this.sent.has(id)) {
      this.sent.add(id);
      out.member(m);
    }
    return id;
  }
}

/** A guest (or deleted member) is known only by the name on the post. */
export function guestId(name        )         {
  const n = name.trim();
  return n === '' ? 'guest' : `guest:${n}`;
}

/** Bold topic title above the first post (the forum has no title column). */
export function withTitle(body        , title        )         {
  const t = title.trim().replace(/\s+/g, ' ');
  if (t === '') return body;
  return body.trim() === '' ? `**${t}**` : `**${t}**\n\n${body}`;
}

                      
                         
                     
                        
 

/** Topic starts before replies. Posts come in with topicId null; out they
 *  go with topicId set. The start gets the bold title and `extras`
 *  (pinned; extras.oldPaths go in front of the post's own), and keeps the
 *  old topic id so old topic links can redirect. */
export class TopicOrderer {
                   topics = new Map                    ();

          state(topic        )             {
    let s = this.topics.get(topic);
    if (!s) {
      s = { started: null, firstGone: false, waiting: [] };
      this.topics.set(topic, s);
    }
    return s;
  }

          start(topic        , s            , first            , title        , extras                     )               {
    s.started = first.sourceId;
    const oldPaths = [...(extras.oldPaths ?? []), ...(first.oldPaths ?? [])];
    const head             = {
      ...first, ...extras, body: withTitle(first.body, title), topicId: null, sourceTopicId: topic,
      ...(oldPaths.length > 0 ? { oldPaths } : {}),
    };
    const rest = s.waiting
      .filter((p) => p.sourceId !== first.sourceId)
      .map((p) => ({ ...p, topicId: first.sourceId }));
    s.waiting = [];
    return [head, ...rest];
  }

  add(topic        , firstPostId        , post            , title        , extras                     )               {
    const s = this.state(topic);
    if (s.started !== null) return [{ ...post, topicId: s.started }];
    if (post.sourceId === firstPostId || s.firstGone) return this.start(topic, s, post, title, extras);
    s.waiting.push(post);
    return [];
  }

  /** The topic's first post won't come (hidden, empty): start with the
   *  earliest reply instead. */
  firstGone(topic        , title        , extras                     )               {
    const s = this.state(topic);
    s.firstGone = true;
    if (s.started !== null || s.waiting.length === 0) return [];
    const [first] = sortPosts(s.waiting);
    return first ? this.start(topic, s, first, title, extras) : [];
  }

  /** End of file: topics whose first post never came start with their
   *  earliest post. `info` gives each topic's title and extras. */
  finish(info                                                                   )               {
    const out               = [];
    for (const [topic, s] of this.topics) {
      if (s.started !== null || s.waiting.length === 0) continue;
      s.waiting = sortPosts(s.waiting);
      const [first] = s.waiting;
      if (!first) continue;
      const { title, extras } = info(topic);
      out.push(...this.start(topic, s, first, title, extras));
    }
    return out;
  }
}

function sortPosts(posts              )               {
  return [...posts].sort((a, b) => a.createdAt - b.createdAt || Number(a.sourceId) - Number(b.sourceId));
}

/** Hidden parts, remote [img] pictures and embeds, for the report. */
export function markupMissing(r              , postId        , place        )                {
  return [
    ...hiddenPartItems(r.hiddenParts, postId, place),
    ...r.remoteImages.map((url)              => ({ kind: 'image', reason: 'unsupported', sourceId: postId, place, detail: url.slice(0, 300) })),
    ...r.embeds.map((e)              => ({ kind: 'embed', reason: 'embed', sourceId: postId, place, detail: e.slice(0, 300) })),
  ];
}

/** One line per post, however many parts it hid. */
export function hiddenPartItems(parts                    , postId        , place        )                {
  return parts ? [{ kind: 'other', reason: 'unsupported', sourceId: postId, place, detail: HIDDEN_PART_DETAIL }] : [];
}

/** Attachments of one post: copyable images, or report lines. */
                             
             
                   
               
               
                          
 

/** `hidden` names the ones that sat in a part visitors never saw. */
export function attachmentParts(atts                       , postId        , place        , hidden                      )                                                    {
  const images                = [];
  const missing                = [];
  for (const a of atts) {
    const type = imageType(a.mime, a.filename);
    if (hidden && [a.id, a.filename, a.url].some((name) => name !== undefined && hidden.has(name))) {
      missing.push({ kind: 'file', reason: 'unsupported', sourceId: postId, place, detail: `${a.filename} (${HIDDEN_DETAIL})` });
    } else if (type === null) {
      missing.push({ kind: 'file', reason: 'file_not_image', sourceId: postId, place, detail: a.filename });
    } else if (a.url === undefined) {
      missing.push({ kind: 'image', reason: 'image_fetch_failed', sourceId: postId, place, detail: NO_SITE_ADDRESS });
    } else {
      images.push({ sourceId: a.id, url: a.url, filename: a.filename, size: a.size, contentType: type });
    }
  }
  return { images, missing };
}
