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

// XenForo 2.x database export (phpMyAdmin / cPanel / mysqldump) -> bundle
// batches. Same two-pass shape as phpbb.ts:
//   pass 1: xf_user, xf_node, xf_thread, xf_attachment, xf_attachment_data
//   pass 2: xf_post, streamed; each row out as one ImportPost or one
//           MissingItem of kind 'post'
//
//   node_type_id 'Forum' -> ImportPlace (parent 'Category' name as category);
//   'Page' nodes -> missing place (their text isn't a post); links skipped.
//   sticky -> pinned topic start; redirect threads have no posts.
//   discussion_state / message_state other than 'visible' -> missing,
//   "hidden on old forum".
//   user_id 0 (guest or deleted member) -> a guest member by post username.
//   Attachments -> images from <oldSiteUrl>/attachments/<attachment_id>/.
                                                            
                                         
import { AddonMarks, hideMarked, saysHidden } from './addon-marks.js';
import { parseBbcode } from './bbcode.js';
import {
                   attachmentParts, Batcher, DEFAULT_BATCH_SIZE,                                           guestId,
  HIDDEN_DETAIL, markupMissing, MemberBook, num, pickPrefix,           siteBase, splitTable, str,
  TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from './common.js';
import { CustomCodes, withoutHidden } from './hidden-text.js';
import { renderTree,                   } from './markup.js';
import {
  ClosedBoards, closedBoardItem, closedPostItem, listPrivateMessages, needPermissionTables, XENFORO_PERMISSION_TABLES, XenforoGuest,
} from './privacy.js';
import { rows } from './sql-dump.js';

export const XENFORO_DEFAULT_PREFIX = 'xf_';
const PASS1 = [...XENFORO_PERMISSION_TABLES, 'conversation_message', 'bb_code', 'thread_redirect', 'attachment_data', 'attachment', 'addon', 'thread', 'node', 'user']         ;
const CORE = ['post', 'thread', 'user']         ;
const ADDONS = { topic: ['thread_id'], post: ['post_id'], known: new Set        ([...PASS1, ...CORE]), types: { topic: 'thread', post: 'post' } };
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS                      = new Set([]);
const VISIBLE = 'visible';
const NEWS_NAME = /announce|news|updates/i;
const SLUG_MAX = 80;

                                                                            
                                                                                                                     
                                                                      
                     
                                                         
                           
                               
                               
                                                        
                                                             
                               
                     
                      
                  
                          
                                                           
                                   
 

export function convertXenforoText(text        , codes              = new CustomCodes())               {
  const { tree, count, files } = withoutHidden(parseBbcode(text, { codes, openHides: true }), codes);
  return { ...renderTree(tree), hiddenParts: count, hiddenFiles: files };
}

/** XenForo-style URL slug: "My First Thread!" -> "my-first-thread". */
export function xfSlug(title        )         {
  return title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');
}

function emptyCollected()            {
  const nodes = new Map              ();
  return {
    users: new Map(), nodes, threads: new Map(), attachments: [], data: new Map(), stubs: new Map(), codes: new CustomCodes(),
    guest: new XenforoGuest((id) => nodes.get(id)?.parentId), addons: [], privateMessages: 0, markedPosts: new Set(),
  };
}

function collect(c           , suffix        , row     )       {
  if (suffix === 'user') {
    c.users.set(str(row.user_id), { name: str(row.username), joinedAt: num(row.register_date) });
  } else if (suffix === 'node') {
    c.nodes.set(str(row.node_id), {
      id: str(row.node_id), title: str(row.title), parentId: str(row.parent_node_id), type: str(row.node_type_id),
    });
  } else if (suffix === 'thread') {
    if (str(row.discussion_type) === 'redirect') return;
    c.threads.set(str(row.thread_id), {
      id: str(row.thread_id), nodeId: str(row.node_id), title: str(row.title), firstPostId: str(row.first_post_id),
      pinned: num(row.sticky) === 1, hidden: str(row.discussion_state || VISIBLE) !== VISIBLE || saysHidden(row, OWN_COLUMNS),
    });
  } else if (suffix === 'attachment') {
    if (str(row.content_type) !== 'post' || num(row.unassociated) === 1) return;
    c.attachments.push({ id: str(row.attachment_id), dataId: str(row.data_id), postId: str(row.content_id) });
  } else if (suffix === 'attachment_data') {
    c.data.set(str(row.data_id), { filename: str(row.filename), size: num(row.file_size) });
  } else if (suffix === 'thread_redirect') {
    const to = /^thread-(\d+)-/.exec(str(row.redirect_key))?.[1];
    if (to) c.stubs.set(to, [...(c.stubs.get(to) ?? []), str(row.thread_id)]);
  } else if (suffix === 'bb_code') {
    c.codes.addXenforo(row);
  } else if (suffix === 'addon') {
    if (num(row.active) === 1) c.addons.push({ id: str(row.addon_id), name: str(row.title) || str(row.addon_id) });
  } else if (suffix === 'conversation_message') {
    c.privateMessages += 1;
  } else {
    c.guest.add(suffix, row);
  }
}

                     
                 
                  
                                         
 

async function firstPass(reopen                             , options                    )                     {
  const tables = new Set        ();
  const buckets = new Map                   ();
  const marks = new AddonMarks(ADDONS);
  const want = (t        ) => splitTable(t, PASS1, options.prefix) !== null || marks.wants(t);
  const onCreateTable = (t        , columns                   ) => {
    tables.add(t);
    marks.create(t, columns);
  };
  for await (const { table, row } of rows(reopen(), want, { onCreateTable })) {
    tables.add(table);
    marks.add(table, row);
    const where = splitTable(table, PASS1, options.prefix);
    if (!where) continue;
    let c = buckets.get(where.prefix);
    if (!c) {
      c = emptyCollected();
      buckets.set(where.prefix, c);
    }
    collect(c, where.suffix, row);
  }
  const prefix = pickPrefix(tables, CORE, XENFORO_DEFAULT_PREFIX, 'XenForo', options.prefix);
  needPermissionTables(tables, prefix, [...XENFORO_PERMISSION_TABLES, 'node'], 'XenForo');
  const data = buckets.get(prefix) ?? emptyCollected();
  options.onAddons?.(tables.has(`${prefix}addon`) ? data.addons : null);
  hideMarked(data.threads, marks.marked('topic', prefix));
  data.markedPosts = marks.marked('post', prefix);
  const base = siteBase(options.oldSiteUrl);
  const attachments = new Map                      ();
  for (const a of data.attachments) {
    const d = data.data.get(a.dataId);
    const list = attachments.get(a.postId) ?? [];
    list.push({
      id: a.id, filename: d?.filename ?? `attachment-${a.id}`, size: d?.size ?? 0, mime: '',
      url: base === undefined ? undefined : `${base}/attachments/${a.id}/`,
    });
    attachments.set(a.postId, list);
  }
  data.attachments = [];
  return { prefix, data, attachments };
}

function placeOf(node                  , nodes                           , id        )              {
  const name = node?.title || `Forum ${id}`;
  const parent = node ? nodes.get(node.parentId) : undefined;
  return {
    sourceId: id, name, kind: NEWS_NAME.test(name) ? 'announcements' : 'forum',
    ...(parent ? { category: parent.title } : {}),
  };
}

function threadStartExtras(t        , stubs                    )                      {
  const slug = xfSlug(t.title);
  const aliases = stubs.get(t.id);
  return {
    ...(aliases ? { sourceTopicAliases: aliases } : {}),
    ...(t.pinned ? { pinned: true } : {}),
    oldPaths: [...(slug === '' ? [] : [`/threads/${slug}.${t.id}/`]), `/threads/${t.id}/`],
  };
}

/** Stream a XenForo 2 export as bundle batches. */
export async function* readXenforo(reopen                             , options                     = {})                             {
  const { prefix, data, attachments } = await firstPass(reopen, options);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const members = new MemberBook();
  for (const [id, u] of data.users) {
    members.add({ sourceId: id, displayName: u.name, sourceUsername: u.name, ...(u.joinedAt > 0 ? { joinedAt: u.joinedAt } : {}) });
  }
  const sentPlaces = new Map                     ();
  const usePlace = (id        )              => {
    let p = sentPlaces.get(id);
    if (!p) {
      p = placeOf(data.nodes.get(id), data.nodes, id);
      sentPlaces.set(id, p);
      out.place(p);
    }
    return p;
  };
  const closed = new ClosedBoards(data.nodes, (id, asParent) => data.guest.canRead(id, asParent));
  listPrivateMessages(data.privateMessages, out);
  for (const n of data.nodes.values()) {
    if (n.type === 'Forum' && closed.has(n.id)) out.missing(closedBoardItem(n.id, n.title));
    else if (n.type === 'Forum') usePlace(n.id);
    else if (n.type === 'Page') out.missing({ kind: 'place', reason: 'unsupported', sourceId: n.id, place: n.title, detail: 'page' });
  }
  const orderer = new TopicOrderer();
  const emit = (posts              ) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}post`]))) {
    const id = str(row.post_id);
    const thread = data.threads.get(str(row.thread_id));
    if (!thread) {
      out.missing({ kind: 'post', reason: 'unsupported', sourceId: id, detail: TOPIC_GONE_DETAIL });
    } else if (closed.has(thread.nodeId)) {
      out.missing(closedPostItem(id, data.nodes.get(thread.nodeId)?.title));
    } else {
      emit(convertPost(row, thread, usePlace(thread.nodeId), { members, attachments, stubs: data.stubs, codes: data.codes, markedPosts: data.markedPosts, orderer, out }));
    }
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((threadId) => {
    const t = data.threads.get(threadId);
    return { title: t?.title ?? '', extras: t ? threadStartExtras(t, data.stubs) : {} };
  }));
  const last = out.take(true);
  if (last) yield last;
}

                   
                      
                                                 
                            
                     
                                   
                        
               
 

function convertPost(row     , thread        , place             , ctx         )               {
  const id = str(row.post_id);
  const isFirst = id === thread.firstPostId;
  const extras = threadStartExtras(thread, ctx.stubs);
  if (thread.hidden || str(row.message_state || VISIBLE) !== VISIBLE || ctx.markedPosts.has(id) || saysHidden(row, OWN_COLUMNS)) {
    ctx.out.missing({ kind: 'post', reason: 'unsupported', sourceId: id, place: place.name, detail: thread.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return isFirst ? ctx.orderer.firstGone(thread.id, thread.title, extras) : [];
  }
  const rendered = convertXenforoText(str(row.message), ctx.codes);
  const { images, missing } = attachmentParts(ctx.attachments.get(id) ?? [], id, place.name, rendered.hiddenFiles);
  const extra = [...missing, ...markupMissing(rendered, id, place.name)];
  if (rendered.text === '' && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: 'post', reason: 'empty_message', sourceId: id, place: place.name });
    extra.forEach((m) => ctx.out.missing(m));
    return [];
  }
  extra.forEach((m) => ctx.out.missing(m));
  const userId = str(row.user_id);
  const name = str(row.username);
  const authorId = userId === '' || userId === '0'
    ? ctx.members.use(guestId(name), name || 'Guest', ctx.out)
    : ctx.members.use(userId, name, ctx.out);
  const editedAt = num(row.last_edit_date);
  const post             = {
    sourceId: id,
    placeId: place.sourceId,
    authorId,
    createdAt: num(row.post_date),
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/posts/${id}/`],
    ...(editedAt > 0 ? { editedAt } : {}),
  };
  return ctx.orderer.add(thread.id, thread.firstPostId, post, thread.title, extras);
}
