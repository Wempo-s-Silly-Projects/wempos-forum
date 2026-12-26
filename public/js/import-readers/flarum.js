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

// Flarum 1.x / 2.x MySQL export (phpMyAdmin / mysqldump) -> bundle batches.
// Same two-pass shape as phpbb.ts:
//   pass 1: users, tags, discussion_tag, discussions, fof_upload_files,
//           fof_upload_file_posts, polls (small) into maps
//   pass 2: posts, streamed; each row out as exactly one ImportPost or one
//           MissingItem of kind 'post'
// Tables have no prefix by default; a configured one is found like phpBB's.
//
// What maps where:
//   tags -> ImportPlace (parent tag name as `category`). is_restricted tags
//   (or children of one) -> missing place 'private_place', never read.
//   A discussion goes to its most specific open tag; with tags but none
//   open -> its posts are 'private_place'; with no tags -> "General".
//   discussions is_private (byobu) -> 'private_place'; hidden_at set or
//   is_approved 0 -> "topic hidden on old forum". is_sticky -> pinned.
//   posts type 'comment' only; discussionRenamed, discussionStickied... ->
//   'system_message'. hidden_at / is_approved 0 -> "hidden on old forum";
//   is_private -> 'private_place'.
//   POSTMENTION in the same discussion -> replyToId (flarum-markup.ts).
//   fof/upload files -> images by their stored url; other inline pictures
//   stay a link and are listed. fof/polls -> one MissingItem 'poll' each.
//   users.password (bcrypt) -> passwordHash 'flarum-bcrypt'; nickname
//   (flarum/nicknames) wins over username as the display name.
//
// 1.x vs 2.x: the tables this reader uses kept their columns. Checked
// against flarum/framework 2.x core migrations (2026-12-26):
//   https://github.com/flarum/framework/tree/2.x/framework/core/migrations
//   2023_10_23_000000_drop_post_number_index_column_from_discussions_table.php
//     (discussions.post_number_index gone in 2.x: not read here)
//   2024_05_05_000001_convert_preferences_to_json_in_users.php
//     (users.preferences JSON: not read here)
//   2026_11_12_000000_add_source_columns_to_posts.php
//     (posts.created_via / created_via_name, 2.x only: ignored)
// fof/polls moved polls from discussion_id to post_id in its 2.x line; both
// are read. Missing optional columns (nickname, is_approved, is_private)
// read as "not set".
                                                            
import { AddonMarks, hideMarked, saysHidden } from './addon-marks.js';
import {
                   attachmentParts, Batcher, DEFAULT_BATCH_SIZE,                                          
  HIDDEN_DETAIL, markupMissing, MemberBook, num, pickPrefix,           siteBase, splitTable, str,
  TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from './common.js';
import { convertFlarumText, enabledExtensions,                    flarumHiding, flarumTime } from './flarum-markup.js';
import { ClosedBoards, FLARUM_PERMISSION_TABLES, FlarumGuest, listPrivateMessages, needPermissionTables } from './privacy.js';
import { rows,               } from './sql-dump.js';

export const FLARUM_DEFAULT_PREFIX = '';
const PASS1 = [...FLARUM_PERMISSION_TABLES, 'dialog_messages', 'fof_upload_file_posts', 'fof_upload_files', 'discussion_tag', 'discussions', 'polls', 'users', 'tags', 'settings', 'blog_meta']         ;
const CORE = ['posts', 'discussions', 'users']         ;
const ADDONS = { topic: ['discussion_id'], post: ['post_id'], known: new Set        ([...PASS1, ...CORE]) };
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS                      = new Set(['hidden_at', 'is_private', 'is_approved']);
const NEWS_NAME = /announce|news|updates/i;
const UNTAGGED = 'untagged';
const DELETED_USER = 'deleted';
export const PRIVATE_DISCUSSION_DETAIL = 'private discussion';
export const RESTRICTED_TAG_DETAIL = 'restricted tag';

                                                                                                   
                      
                                                                                                                     
 
                                                                                                              
                     
                                                                                              
                         
                                        
                                       
                                 
                                                  
                                                                                  
                     
                                
                                                                           
                                  
                                                                
                          
                                                           
                                   
 

                                 
const isSet = (v      )          => v !== undefined && v !== null && str(v) !== '';
const flagOn = (v      )          => v !== undefined && v !== null && num(v) === 1;
const flagOff = (v      )          => v !== undefined && v !== null && num(v) === 0;

function emptyCollected()            {
  return { users: new Map(), tags: new Map(), discussionTags: new Map(), discussions: new Map(), files: new Map(), filePosts: [], polls: [], guest: new FlarumGuest(), settings: new Map(), unapprovedArticles: new Set(), privateMessages: 0, markedPosts: new Set() };
}

function collect(c           , suffix        , row     )       {
  if (suffix === 'users') {
    const username = str(row.username);
    const nick = str(row.nickname).trim();
    const joinedAt = flarumTime(str(row.joined_at));
    c.users.set(str(row.id), { name: nick || username, username, password: str(row.password), ...(joinedAt ? { joinedAt } : {}) });
  } else if (suffix === 'tags') {
    c.tags.set(str(row.id), {
      id: str(row.id), name: str(row.name), parentId: str(row.parent_id), primary: isSet(row.position), restricted: flagOn(row.is_restricted),
    });
  } else if (suffix === 'discussion_tag') {
    const d = str(row.discussion_id);
    c.discussionTags.set(d, [...(c.discussionTags.get(d) ?? []), str(row.tag_id)]);
  } else if (suffix === 'discussions') {
    c.discussions.set(str(row.id), {
      id: str(row.id), title: str(row.title), slug: str(row.slug), firstPostId: str(row.first_post_id),
      pinned: flagOn(row.is_sticky), hidden: isSet(row.hidden_at) || flagOff(row.is_approved) || saysHidden(row, OWN_COLUMNS), isPrivate: flagOn(row.is_private),
    });
  } else if (suffix === 'fof_upload_files') {
    c.files.set(str(row.id), {
      id: str(row.id), url: str(row.url), mime: str(row.type), size: num(row.size),
      filename: str(row.base_name) || str(row.path).split('/').pop() || `upload-${str(row.id)}`, postId: str(row.post_id),
    });
  } else if (suffix === 'fof_upload_file_posts') {
    c.filePosts.push({ fileId: str(row.file_id), postId: str(row.post_id) });
  } else if (suffix === 'polls') {
    c.polls.push({ id: str(row.id), discussionId: str(row.discussion_id), postId: str(row.post_id), question: str(row.question) });
  } else if (suffix === 'dialog_messages') {
    c.privateMessages += 1;
  } else if (suffix === 'group_permission') {
    c.guest.add(row);
  } else if (suffix === 'settings') {
    c.settings.set(str(row.key), str(row.value));
    if (str(row.key) === 'version') c.guest.setVersion(str(row.value));
  } else if (suffix === 'blog_meta') {
    if (flagOn(row.is_pending_review)) c.unapprovedArticles.add(str(row.discussion_id));
  }
}

/** The blog add-on hides articles that wait for approval (its
 *  Access/ScopeDiscussionVisibility.php); without it they are plain topics. */
function hideUnapproved(c           )       {
  if (enabledExtensions(c.settings)?.some((name) => name.endsWith('-blog')) === false) return;
  for (const id of c.unapprovedArticles) {
    const d = c.discussions.get(id);
    if (d) c.discussions.set(id, { ...d, hidden: true });
  }
}

async function firstPass(reopen                             , options                    )                                               {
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
  const prefix = pickPrefix(tables, CORE, FLARUM_DEFAULT_PREFIX, 'Flarum', options.prefix);
  needPermissionTables(tables, prefix, FLARUM_PERMISSION_TABLES, 'Flarum');
  const data = buckets.get(prefix) ?? emptyCollected();
  options.onAddons?.(enabledExtensions(data.settings)?.map((id) => ({ id, name: id })) ?? null);
  hideMarked(data.discussions, marks.marked('topic', prefix));
  data.markedPosts = marks.marked('post', prefix);
  hideUnapproved(data);
  return { prefix, data };
}

/** Upload files per post, as attachments (relative urls need the site). */
function uploadsByPost(data           , base                    )                            {
  const links = [
    ...[...data.files.values()].filter((f) => f.postId !== '' && f.postId !== '0').map((f) => ({ fileId: f.id, postId: f.postId })),
    ...data.filePosts,
  ];
  const out = new Map                      ();
  const seen = new Set        ();
  for (const { fileId, postId } of links) {
    const f = data.files.get(fileId);
    if (!f || seen.has(`${fileId}:${postId}`)) continue;
    seen.add(`${fileId}:${postId}`);
    const absolute = /^https?:\/\//i.test(f.url);
    const url = absolute ? f.url : base !== undefined && f.url !== '' ? `${base}/${f.url.replace(/^\/+/, '')}` : undefined;
    out.set(postId, [...(out.get(postId) ?? []), { id: f.id, filename: f.filename, size: f.size, mime: f.mime, url }]);
  }
  return out;
}

class Places {
                   sent = new Map                     ();
                   tags                          ;
                   guest             ;
                   shut              ;
  constructor(tags                          , guest             ) {
    this.tags = tags;
    this.guest = guest;
    this.shut = new ClosedBoards(tags, (id) => guest.canReadTag(id, tags.get(id)?.restricted ?? true));
  }

  closed(t     )          {
    return this.shut.has(t.id);
  }

  /** Open tags up front (empty ones still show); restricted ones listed. */
  all(out         )       {
    for (const t of this.tags.values()) {
      if (this.closed(t)) out.missing({ kind: 'place', reason: 'private_place', sourceId: `tag:${t.id}`, place: t.name, detail: RESTRICTED_TAG_DETAIL });
      else this.use(t.id, out);
    }
  }

  use(id        , out         )              {
    const known = this.sent.get(id);
    if (known) return known;
    const t = this.tags.get(id);
    const name = id === UNTAGGED ? 'General' : t?.name || `Tag ${id}`;
    const parent = t ? this.tags.get(t.parentId) : undefined;
    const p              = {
      sourceId: id === UNTAGGED ? UNTAGGED : `tag:${id}`, name, kind: NEWS_NAME.test(name) ? 'announcements' : 'forum',
      ...(parent ? { category: parent.name } : {}),
    };
    this.sent.set(id, p);
    out.place(p);
    return p;
  }

  /** The discussion's place, or null when a guest couldn't read it. Flarum
   *  asks for every tag, so one restricted tag hides the discussion. */
  forDiscussion(tagIds                   , out         )                     {
    if (tagIds.length === 0) return this.guest.canReadUntagged ? this.use(UNTAGGED, out) : null;
    if (tagIds.some((id) => this.shut.has(id))) return null;
    const tags = tagIds.map((id) => this.tags.get(id)).filter((t)           => t !== undefined);
    const pick = tags.find((t) => t.parentId !== '' && t.parentId !== '0') ?? tags.find((t) => t.primary) ?? tags[0];
    return pick ? this.use(pick.id, out) : null;
  }
}

function startExtras(d            )                      {
  return {
    ...(d.pinned ? { pinned: true } : {}),
    oldPaths: [...(d.slug !== '' ? [`/d/${d.id}-${d.slug}`] : []), `/d/${d.id}`],
  };
}

                   
                  
                       
                                             
                      
                 
                        
               
 

function emitPolls(ctx         )       {
  for (const poll of ctx.data.polls) {
    const d = ctx.data.discussions.get(poll.discussionId);
    const postId = poll.postId !== '' && poll.postId !== '0' ? poll.postId : d?.firstPostId || `poll:${poll.id}`;
    ctx.out.missing({ kind: 'other', reason: 'poll', sourceId: postId, detail: poll.question.slice(0, 200) });
  }
}

function addMembers(data           , members            )       {
  for (const [id, u] of data.users) {
    members.add({
      sourceId: id, displayName: u.name, sourceUsername: u.username,
      ...(u.joinedAt ? { joinedAt: u.joinedAt } : {}),
      ...(u.password !== '' ? { passwordHash: { scheme: 'flarum-bcrypt'         , hash: u.password } } : {}),
    });
  }
}

/** Stream a Flarum export as bundle batches. */
export async function* readFlarum(reopen                             , options                     = {})                             {
  const { prefix, data } = await firstPass(reopen, options);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const members = new MemberBook();
  addMembers(data, members);
  const places = new Places(data.tags, data.guest);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  const ctx          = {
    data, hiding: flarumHiding(data.settings), uploads: uploadsByPost(data, siteBase(options.oldSiteUrl)), members, places, orderer: new TopicOrderer(), out,
  };
  emitPolls(ctx);
  const emit = (posts              ) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}posts`]))) {
    const id = str(row.id);
    const d = data.discussions.get(str(row.discussion_id));
    if (!d) out.missing({ kind: 'post', reason: 'unsupported', sourceId: id, detail: TOPIC_GONE_DETAIL });
    else emit(convertPost(row, d, ctx));
    const full = out.take();
    if (full) yield full;
  }
  emit(ctx.orderer.finish((discussionId) => {
    const d = data.discussions.get(discussionId);
    return { title: d?.title ?? '', extras: d ? startExtras(d) : {} };
  }));
  const last = out.take(true);
  if (last) yield last;
}

/** Why this post can't come, before its text is read; null if it can. */
function skipReason(row     , d            , place                    , marked                     )                                                                                         {
  if (d.isPrivate) return { reason: 'private_place', detail: PRIVATE_DISCUSSION_DETAIL };
  if (place === null) return { reason: 'private_place', detail: RESTRICTED_TAG_DETAIL };
  if (d.hidden) return { reason: 'unsupported', detail: TOPIC_HIDDEN_DETAIL };
  if (isSet(row.hidden_at) || flagOff(row.is_approved) || marked.has(str(row.id)) || saysHidden(row, OWN_COLUMNS)) return { reason: 'unsupported', detail: HIDDEN_DETAIL };
  if (flagOn(row.is_private)) return { reason: 'private_place', detail: PRIVATE_DISCUSSION_DETAIL };
  const type = str(row.type) || 'comment';
  if (type !== 'comment') return { reason: 'system_message', detail: type.slice(0, 60) };
  return null;
}

function authorOf(row     , ctx         )         {
  const uid = str(row.user_id);
  if (uid === '' || uid === '0' || !ctx.members.has(uid)) return ctx.members.use(DELETED_USER, 'former member', ctx.out);
  return ctx.members.use(uid, '', ctx.out);
}

function convertPost(row     , d            , ctx         )               {
  const id = str(row.id);
  const isFirst = id === d.firstPostId;
  const place = ctx.places.forDiscussion(ctx.data.discussionTags.get(d.id) ?? [], ctx.out);
  const extras = startExtras(d);
  const skip = skipReason(row, d, place, ctx.data.markedPosts);
  if (skip !== null || place === null) {
    const s = skip ?? { reason: 'private_place'          };
    ctx.out.missing({ kind: 'post', reason: s.reason, sourceId: id, ...(place ? { place: place.name } : {}), ...(s.detail ? { detail: s.detail } : {}) });
    return isFirst ? ctx.orderer.firstGone(d.id, d.title, extras) : [];
  }
  const atts = ctx.uploads.get(id) ?? [];
  const rendered = convertFlarumText(str(row.content), {
    discussionId: d.id, hiding: ctx.hiding, isFirst, uploadedUrls: new Set(atts.map((a) => a.url).filter((u)              => u !== undefined)),
  });
  const { images, missing } = attachmentParts(atts, id, place.name, rendered.hiddenFiles);
  [...missing, ...markupMissing(rendered, id, place.name)].forEach((m) => ctx.out.missing(m));
  if (rendered.text === '' && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: 'post', reason: 'empty_message', sourceId: id, place: place.name });
    return [];
  }
  const createdAt = flarumTime(str(row.created_at)) ?? 0;
  const editedAt = flarumTime(str(row.edited_at));
  const replyToId = !isFirst && rendered.replyToId !== id ? rendered.replyToId : undefined;
  const number = str(row.number);
  const post             = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt,
    body: rendered.text,
    topicId: null,
    images,
    ...(number !== '' ? { oldPaths: [`/d/${d.id}/${number}`] } : {}),
    ...(editedAt ? { editedAt } : {}),
    ...(replyToId !== undefined ? { replyToId } : {}),
  };
  return ctx.orderer.add(d.id, d.firstPostId, post, d.title, extras);
}
