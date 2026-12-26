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

// phpBB 3.0-3.3 backup (ACP > Maintenance > Backup, or a phpMyAdmin /
// mysqldump export) -> bundle batches.
//
// A dump lists tables in any order (often alphabetical: posts before
// topics before users), so the file is read twice:
//   pass 1: users, forums, topics, attachments (small) into maps
//   pass 2: posts, streamed, each one out as exactly one ImportPost or one
//           MissingItem of kind 'post'
// `reopen` gives the file's text again for each pass.
//
// What maps where:
//   forum_type 1 (or any forum holding topics) -> ImportPlace; its parent
//   category's name goes in `category`. Link forums (type 2) are skipped.
//   Global announcements (forum_id 0) -> a "Global announcements" place.
//   topic_type 1-3 (sticky, announce, global) -> pinned topic start.
//   post_username on an ANONYMOUS (user_id 1) post -> a guest member.
//   Unapproved / soft-deleted posts and topics -> missing, "hidden on old forum".
//   Attachments -> images fetched from <oldSiteUrl>/download/file.php?id=N.
import type { ImportPlace, ImportPost } from '../bundle.ts';
import { isS9e, parseBbcode, parseS9e } from './bbcode.ts';
import { AddonMarks, hideMarked, saysHidden } from './addon-marks.ts';
import {
  type Attachment, attachmentParts, Batcher, DEFAULT_BATCH_SIZE, type ForumBatch, type ForumReaderOptions, guestId,
  HIDDEN_DETAIL, markupMissing, MemberBook, num, pickPrefix, type Row, siteBase, splitTable, str,
  TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from './common.ts';
import { CustomCodes, withoutHidden } from './hidden-text.ts';
import { decodeEntities, renderTree, type RenderResult } from './markup.ts';
import type { Addon } from './addons.ts';
import {
  ClosedBoards, closedBoardItem, closedPostItem, listPrivateMessages, needPermissionTables, PHPBB_PERMISSION_TABLES, PhpbbGuest,
} from './privacy.ts';
import { rows } from './sql-dump.ts';

export const PHPBB_DEFAULT_PREFIX = 'phpbb_';
const ANONYMOUS = '1';
const USER_IGNORE = 2;
const FORUM_POSTS = 1;
const VISIBLE = 1;
const GLOBAL_PLACE = '0';
const PASS1 = [...PHPBB_PERMISSION_TABLES, 'attachments', 'privmsgs', 'bbcode_permissions', 'bbcodes', 'ext', 'forums', 'topics', 'users'] as const;
const CORE = ['posts', 'topics', 'users'] as const;
const ADDONS = { topic: ['topic_id'], post: ['post_id'], known: new Set<string>([...PASS1, ...CORE]) };
/** Columns of the forum's own that the reader judges itself. */
const OWN_COLUMNS: ReadonlySet<string> = new Set(['topic_approved', 'topic_posts_approved', 'topic_posts_unapproved', 'topic_posts_softdeleted', 'post_approved']);
const NEWS_NAME = /announce|news|updates/i;

interface Forum { id: string; name: string; parentId: string; type: number; password: boolean }
interface Topic { id: string; forumId: string; title: string; firstPostId: string; pinned: boolean; hidden: boolean }
interface Collected {
  users: Map<string, { name: string; joinedAt: number; type: number }>;
  forums: Map<string, Forum>;
  topics: Map<string, Topic>;
  attachments: Map<string, Attachment[]>;
  codes: CustomCodes;
  guest: PhpbbGuest;
  /** Switched-on extensions. 3.0 had none, only edited files. */
  addons: Addon[];
  privateMessages: number;
  /** Posts an add-on we don't know keeps from visitors. */
  markedPosts: ReadonlySet<string>;
}

/** Converts one phpBB post_text (3.0 [b:uid] or 3.1+ s9e XML). */
export function convertPhpbbText(text: string, bbcodeUid: string, codes: CustomCodes = new CustomCodes(), cut?: ReadonlySet<string>): RenderResult {
  const { tree, count, files } = withoutHidden(isS9e(text) ? parseS9e(text) : parseBbcode(text, { uid: bbcodeUid, codes }), codes, cut);
  return { ...renderTree(tree), hiddenParts: count, hiddenFiles: files };
}

/** 3.1+ has *_visibility, 3.0 has *_approved. */
function hidden(row: Row, kind: 'post' | 'topic'): boolean {
  const vis = row[`${kind}_visibility`];
  if (vis !== undefined && vis !== null) return num(vis) !== VISIBLE;
  const approved = row[`${kind}_approved`];
  return approved !== undefined && approved !== null && num(approved) === 0;
}

function emptyCollected(): Collected {
  return { users: new Map(), forums: new Map(), topics: new Map(), attachments: new Map(), codes: new CustomCodes(), guest: new PhpbbGuest(), addons: [], privateMessages: 0, markedPosts: new Set() };
}

function collect(c: Collected, suffix: string, row: Row, base: string | undefined): void {
  if (suffix === 'users') {
    c.users.set(str(row.user_id), { name: decodeEntities(str(row.username)), joinedAt: num(row.user_regdate), type: num(row.user_type) });
  } else if (suffix === 'forums') {
    c.forums.set(str(row.forum_id), {
      id: str(row.forum_id), name: decodeEntities(str(row.forum_name)), parentId: str(row.parent_id), type: num(row.forum_type),
      password: str(row.forum_password) !== '',
    });
  } else if (suffix === 'topics') {
    const type = num(row.topic_type);
    c.topics.set(str(row.topic_id), {
      id: str(row.topic_id), forumId: str(row.forum_id), title: decodeEntities(str(row.topic_title)),
      firstPostId: str(row.topic_first_post_id), pinned: type >= 1 && type <= 3, hidden: hidden(row, 'topic') || saysHidden(row, OWN_COLUMNS),
    });
  } else if (suffix === 'attachments') {
    if (num(row.is_orphan) === 1 || num(row.in_message) === 1) return;
    const postId = str(row.post_msg_id);
    const id = str(row.attach_id);
    const list = c.attachments.get(postId) ?? [];
    list.push({
      id, filename: decodeEntities(str(row.real_filename)), size: num(row.filesize), mime: str(row.mimetype),
      url: base === undefined ? undefined : `${base}/download/file.php?id=${id}`,
    });
    c.attachments.set(postId, list);
  } else if (suffix === 'bbcodes') {
    c.codes.addPhpbb(row);
  } else if (suffix === 'privmsgs') {
    c.privateMessages += 1;
  } else {
    if (suffix === 'ext' && num(row.ext_active) === 1) c.addons.push({ id: str(row.ext_name), name: str(row.ext_name) });
    c.guest.add(suffix, row);
  }
}

async function firstPass(reopen: () => AsyncIterable<string>, options: ForumReaderOptions): Promise<{ prefix: string; data: Collected }> {
  const tables = new Set<string>();
  const buckets = new Map<string, Collected>();
  const base = siteBase(options.oldSiteUrl);
  const marks = new AddonMarks(ADDONS);
  const want = (t: string) => splitTable(t, PASS1, options.prefix) !== null || marks.wants(t);
  const onCreateTable = (t: string, columns: readonly string[]) => {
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
    collect(c, where.suffix, row, base);
  }
  const prefix = pickPrefix(tables, CORE, PHPBB_DEFAULT_PREFIX, 'phpBB', options.prefix);
  needPermissionTables(tables, prefix, PHPBB_PERMISSION_TABLES, 'phpBB');
  const data = buckets.get(prefix) ?? emptyCollected();
  options.onAddons?.(tables.has(`${prefix}ext`) ? data.addons : null);
  hideMarked(data.topics, marks.marked('topic', prefix));
  data.markedPosts = marks.marked('post', prefix);
  return { prefix, data };
}

class Places {
  private readonly sent = new Set<string>();
  private readonly forums: ReadonlyMap<string, Forum>;
  private readonly closed: ClosedBoards;
  constructor(forums: ReadonlyMap<string, Forum>, guest: PhpbbGuest) {
    this.forums = forums;
    this.closed = new ClosedBoards(forums, (id, asParent) => asParent || (forums.get(id)?.password !== true && guest.canRead(id)));
  }

  /** 3.0's global announcements show wherever a guest can read at all. */
  isClosed(id: string): boolean {
    if (id !== GLOBAL_PLACE) return this.closed.has(id);
    return ![...this.forums.values()].some((f) => f.type === FORUM_POSTS && !this.closed.has(f.id));
  }

  name(id: string): string {
    return this.make(id).name;
  }

  private make(id: string): ImportPlace {
    if (id === GLOBAL_PLACE) return { sourceId: GLOBAL_PLACE, name: 'Global announcements', kind: 'announcements' };
    const f = this.forums.get(id);
    const name = f?.name || `Forum ${id}`;
    const parent = f ? this.forums.get(f.parentId) : undefined;
    return {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? 'announcements' : 'forum',
      ...(parent && !this.closed.has(f?.parentId ?? '') ? { category: parent.name } : {}),
    };
  }

  /** All real forums up front, so empty and private ones still show in the
   *  report. */
  all(out: Batcher): void {
    for (const f of this.forums.values()) {
      if (f.type !== FORUM_POSTS) continue;
      if (this.isClosed(f.id)) out.missing(closedBoardItem(f.id, this.name(f.id)));
      else this.use(f.id, out);
    }
  }

  use(id: string, out: Batcher): ImportPlace {
    const p = this.make(id);
    if (!this.sent.has(id)) {
      this.sent.add(id);
      out.place(p);
    }
    return p;
  }
}

function topicStartExtras(t: Topic): Partial<ImportPost> {
  return {
    ...(t.pinned ? { pinned: true } : {}),
    oldPaths: [`/viewtopic.php?t=${t.id}`, `/viewtopic.php?f=${t.forumId}&t=${t.id}`],
  };
}

/** Stream a phpBB backup as bundle batches. */
export async function* readPhpbb(reopen: () => AsyncIterable<string>, options: ForumReaderOptions = {}): AsyncGenerator<ForumBatch> {
  const { prefix, data } = await firstPass(reopen, options);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const members = new MemberBook();
  for (const [id, u] of data.users) {
    if (id === ANONYMOUS) continue;
    members.add({
      sourceId: id, displayName: u.name, sourceUsername: u.name,
      ...(u.joinedAt > 0 ? { joinedAt: u.joinedAt } : {}), ...(u.type === USER_IGNORE ? { isBot: true } : {}),
    });
  }
  const places = new Places(data.forums, data.guest);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  const orderer = new TopicOrderer();
  const emit = (posts: ImportPost[]) => posts.forEach((p) => out.post(p));

  for await (const { row } of rows(reopen(), new Set([`${prefix}posts`]))) {
    const id = str(row.post_id);
    const topic = data.topics.get(str(row.topic_id));
    if (!topic) {
      out.missing({ kind: 'post', reason: 'unsupported', sourceId: id, detail: TOPIC_GONE_DETAIL });
    } else {
      emit(convertPost(row, topic, { data, members, places, orderer, out }));
    }
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((topicId) => {
    const t = data.topics.get(topicId);
    return { title: t?.title ?? '', extras: t ? topicStartExtras(t) : {} };
  }));
  const last = out.take(true);
  if (last) yield last;
}

interface PostCtx {
  data: Collected;
  members: MemberBook;
  places: Places;
  orderer: TopicOrderer;
  out: Batcher;
}

function authorOf(row: Row, ctx: PostCtx): string {
  const poster = str(row.poster_id);
  const name = decodeEntities(str(row.post_username));
  if (poster === ANONYMOUS || poster === '' || poster === '0') return ctx.members.use(guestId(name), name || 'Guest', ctx.out);
  return ctx.members.use(poster, name, ctx.out);
}

function convertPost(row: Row, topic: Topic, ctx: PostCtx): ImportPost[] {
  const id = str(row.post_id);
  const isFirst = id === topic.firstPostId;
  const placeId = topic.forumId === '' ? GLOBAL_PLACE : topic.forumId;
  if (ctx.places.isClosed(placeId)) {
    ctx.out.missing(closedPostItem(id, ctx.places.name(placeId)));
    return [];
  }
  const place = ctx.places.use(placeId, ctx.out);
  const extras = topicStartExtras(topic);
  if (topic.hidden || hidden(row, 'post') || ctx.data.markedPosts.has(id) || saysHidden(row, OWN_COLUMNS)) {
    ctx.out.missing({ kind: 'post', reason: 'unsupported', sourceId: id, place: place.name, detail: topic.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    return isFirst ? ctx.orderer.firstGone(topic.id, topic.title, extras) : [];
  }
  const rendered = convertPhpbbText(str(row.post_text), str(row.bbcode_uid), ctx.data.codes, ctx.data.guest.closedCodes(placeId));
  const { images, missing } = attachmentParts(ctx.data.attachments.get(id) ?? [], id, place.name, rendered.hiddenFiles);
  const extra = [...missing, ...markupMissing(rendered, id, place.name)];
  if (rendered.text === '' && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: 'post', reason: 'empty_message', sourceId: id, place: place.name });
    extra.forEach((m) => ctx.out.missing(m));
    return [];
  }
  extra.forEach((m) => ctx.out.missing(m));
  const editedAt = num(row.post_edit_time);
  const post: ImportPost = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt: num(row.post_time),
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/viewtopic.php?p=${id}`],
    ...(editedAt > 0 ? { editedAt } : {}),
  };
  return ctx.orderer.add(topic.id, topic.firstPostId, post, topic.title, extras);
}
