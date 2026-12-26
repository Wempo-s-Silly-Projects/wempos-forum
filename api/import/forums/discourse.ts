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

// Discourse backup (Admin > Backups > Download) -> bundle batches.
//
// The backup is a .tar.gz holding dump.sql.gz (a plain pg_dump) and, when
// "include uploads" was on, the uploads/ folder; without uploads it can be
// a bare .sql.gz. Either way it's read in the owner's browser, streaming,
// twice (`reopen` gives the file's bytes again for each pass):
//   pass 1: users, categories, topics, uploads into maps; post ids by
//           (topic, post_number) for replies; the names of the files in
//           the tar, to know which images came along
//   pass 2: posts, streamed, each row out as exactly one ImportPost or one
//           MissingItem of kind 'post'
//
// What maps where:
//   category -> ImportPlace (its parent's name in `category`). A category
//     that's read_restricted, or under one, is never read: the place and
//     every post in it are listed as private_place. The same goes for the
//     whole site when it was set to login_required.
//   private messages (archetype private_message) and whispers (post_type 4)
//     -> private_place. Small actions (post_type 3: "closed
//     this") -> system_message; type 2 is a written post in staff colours. The "system" user's own posts (the "About" topic
//     of a category) are posts like any other.
//   deleted or hidden topics and posts -> unsupported, "hidden on old forum".
//   pinned_at -> pinned topic start. reply_to_post_number -> replyToId.
//   upload://<base62> images -> ImportImage with url `backup-file:<path in
//     the tar>`; the browser importer reads those bytes from the same file
//     on a later pass. Images that aren't in the tar -> image_fetch_failed.
import type { ImportImage, ImportMember, ImportPlace, ImportPost, MissingItem } from '../bundle.ts';
import {
  Batcher, DEFAULT_BATCH_SIZE, type ForumBatch, type ForumReaderOptions, HIDDEN_DETAIL, hiddenPartItems, imageType, MemberBook, TOPIC_GONE_DETAIL,
  TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from './common.ts';
import { AddonMarks, hideMarked } from './addon-marks.ts';
import { convertDiscourseRaw, type DiscourseRender, type UploadRef } from './discourse-markup.ts';
import { type CopyFilter, type CopyRow, copyRows } from './pg-copy.ts';
import { ClosedBoards, needPermissionTables } from './privacy.ts';
import { bytesToText } from './sql-dump.ts';
import { gunzipIfNeeded, looksLikeTar, peek, prepend, readTar } from './tar.ts';

export interface DiscourseReaderOptions {
  /** Always hears null: a Discourse backup has no list of its plugins and
   *  theme components. It can throw to stop before the first batch. */
  onAddons?: ForumReaderOptions['onAddons'];
  /** Posts per batch. Default 500. */
  batchSize?: number;
}

/** ImportImage.url prefix: the rest is the file's path inside the backup. */
export const BACKUP_FILE_PREFIX = 'backup-file:';
export const NO_UPLOADS_DETAIL = 'uploads not in backup';
export const FILE_GONE_DETAIL = 'file missing from backup';
export const PRIVATE_MESSAGES = 'private messages';

const TAR_HEADER = 512;
const DUMP_NAME = /(^|\/)dump\.sql(\.gz)?$/i;
const POST_REGULAR = 1;
const POST_SMALL_ACTION = 3;
const POST_WHISPER = 4;
const UNCATEGORIZED = 'uncategorized';
const NEWS_NAME = /announce|news|updates/i;
const SHA_FILE = /([0-9a-f]{40})\.[A-Za-z0-9]+$/i;
const CORE = ['posts', 'topics', 'users'] as const;

const REVIEW_PENDING = '0';
/** queued_posts.state in Discourse before 2.3, which had no reviewables. */
const QUEUE_NEW = '1';
/** posts.cook_method: the text is raw HTML, not markdown. */
const COOK_RAW_HTML = 2;
const WAITING_DETAIL = 'waiting for approval on old forum';

const PASS1: CopyFilter = new Map([
  ['users', new Set(['id', 'username', 'name', 'created_at'])],
  ['categories', new Set(['id', 'name', 'parent_category_id', 'read_restricted'])],
  ['topics', new Set(['id', 'title', 'slug', 'category_id', 'archetype', 'visible', 'deleted_at', 'pinned_at', 'external_id'])],
  ['uploads', new Set(['id', 'url', 'original_filename', 'filesize', 'extension', 'sha1'])],
  ['posts', new Set(['id', 'topic_id', 'post_number'])],
  ['permalinks', new Set(['url', 'topic_id', 'post_id'])],
  ['reviewables', new Set(['id', 'type', 'status'])],
  ['queued_posts', new Set(['id', 'state'])],
  ['site_settings', new Set(['name', 'value'])],
  ['post_custom_fields', new Set(['post_id', 'name', 'value'])],
]);
/** Discourse's own tables where such a column is about something else. */
const ADDONS = {
  topic: ['topic_id'], post: ['post_id'],
  known: new Set([...PASS1.keys()].filter((t) => t !== 'post_custom_fields').concat('post_revisions', 'post_actions', 'topic_users', 'topic_links', 'user_histories', 'drafts')),
};
const PASS2: CopyFilter = new Map([
  ['posts', new Set([
    'id', 'user_id', 'topic_id', 'post_number', 'raw', 'created_at', 'updated_at', 'deleted_at', 'hidden',
    'post_type', 'reply_to_post_number', 'cook_method',
  ])],
]);

interface Category { id: string; name: string; parentId: string; restricted: boolean }
interface Topic {
  id: string; title: string; slug: string; categoryId: string; pm: boolean; hidden: boolean; pinned: boolean; externalId: string;
}
interface Upload { id: string; url: string; filename: string; size: number; sha1: string }
interface Collected {
  users: Map<string, ImportMember>;
  categories: Map<string, Category>;
  topics: Map<string, Topic>;
  uploadsBySha1: Map<string, Upload>;
  uploadsByPath: Map<string, Upload>;
  /** topic id -> post ids indexed by post_number. */
  postIds: Map<string, number[]>;
  /** Files in the tar, or null for a bare .sql(.gz). */
  files: Set<string> | null;
  filesBySha1: Map<string, string>;
  /** Addresses Discourse sent on to a topic or a post. */
  permalinks: { url: string; topicId: string; postId: string }[];
  /** "reviewable:7" / "queued:7": posts still waiting for a moderator. */
  waiting: string[];
  /** The whole site was for members only. */
  loginRequired: boolean;
  /** discourse-hide: post id -> how many [hide] boxes it cut out. */
  hideBoxes: Map<string, number>;
  /** Is that add-on on this forum at all? */
  hidesBoxes: boolean;
  footnotes: boolean;
  /** Posts a plugin we don't know keeps from visitors. */
  markedPosts: ReadonlySet<string>;
}

function emptyCollected(): Collected {
  return {
    users: new Map(), categories: new Map(), topics: new Map(), uploadsBySha1: new Map(), uploadsByPath: new Map(),
    postIds: new Map(), files: null, filesBySha1: new Map(), permalinks: [], waiting: [], loginRequired: false, hideBoxes: new Map(), hidesBoxes: false, footnotes: true, markedPosts: new Set(),
  };
}

function s(v: string | null | undefined): string {
  return v ?? '';
}

function n(v: string | null | undefined): number {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
}

function bool(v: string | null | undefined): boolean {
  return v === 't' || v === 'true';
}

const PG_TIME = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(\.\d+)?(Z|[+-]\d\d(?::?\d\d)?)?$/;

/** A Postgres timestamp (UTC when it has no zone) -> unix seconds, or 0. */
export function pgTime(v: string | null | undefined): number {
  const m = PG_TIME.exec((v ?? '').trim());
  if (!m) return 0;
  let zone = m[4] ?? 'Z';
  if (zone !== 'Z') zone = zone.length === 3 ? `${zone}:00` : zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone;
  const ms = Date.parse(`${m[1]}T${m[2]}${(m[3] ?? '').slice(0, 4)}${zone}`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

/** "uploads/default/original/1X/ab.png" from any stored url form. */
function uploadPath(url: string): string {
  const at = url.indexOf('/uploads/');
  const p = at === -1 ? url : url.slice(at);
  return (p.split(/[?#]/)[0] ?? '').replace(/^\/+/, '');
}

function basename(path: string): string {
  return path.split('/').pop() ?? path;
}

// ---------------------------------------------------------------- opening

async function* tarDump(entries: AsyncGenerator<{ name: string; body: AsyncIterable<Uint8Array> }>, onFile: ((name: string) => void) | null): AsyncGenerator<string> {
  let found = false;
  for await (const e of entries) {
    onFile?.(e.name);
    if (!found && DUMP_NAME.test(e.name)) {
      found = true;
      yield* bytesToText(e.body);
      if (!onFile) return;
    }
  }
  if (!found) throw new Error("This backup has no dump.sql.gz inside. Is it a Discourse backup?");
}

/** The dump's text from a backup (.tar.gz, .tar, .sql.gz or .sql). With
 *  `onFile`, the rest of the tar is walked so every file name is seen. */
async function* dumpText(bytes: AsyncIterable<Uint8Array>, onFile: ((name: string) => void) | null, onTar: () => void): AsyncGenerator<string> {
  const it = gunzipIfNeeded(bytes)[Symbol.asyncIterator]();
  const { head, first } = await peek(it, TAR_HEADER);
  const all = prepend(head, it);
  if (looksLikeTar(first)) {
    onTar();
    yield* tarDump(readTar(all), onFile);
  } else {
    yield* bytesToText(all);
  }
}

// ---------------------------------------------------------------- pass 1

function collect(c: Collected, table: string, row: CopyRow): void {
  if (table === 'users') {
    const id = s(row.id);
    const username = s(row.username);
    const joinedAt = pgTime(row.created_at);
    c.users.set(id, {
      sourceId: id, displayName: s(row.name).trim() || username, sourceUsername: username,
      ...(joinedAt > 0 ? { joinedAt } : {}), ...(n(id) <= 0 ? { isBot: true } : {}),
    });
  } else if (table === 'categories') {
    c.categories.set(s(row.id), {
      id: s(row.id), name: s(row.name), parentId: s(row.parent_category_id), restricted: bool(row.read_restricted),
    });
  } else if (table === 'topics') {
    c.topics.set(s(row.id), {
      id: s(row.id), title: s(row.title), slug: s(row.slug), categoryId: s(row.category_id),
      pm: row.archetype === 'private_message', hidden: row.deleted_at !== null || row.visible === 'f',
      pinned: s(row.pinned_at) !== '', externalId: s(row.external_id),
    });
  } else if (table === 'uploads') {
    const url = s(row.url);
    const ext = s(row.extension).replace(/^\./, '');
    let filename = s(row.original_filename) || basename(url);
    if (ext !== '' && !filename.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) filename = `${filename}.${ext}`;
    const u: Upload = { id: s(row.id), url, filename, size: n(row.filesize), sha1: s(row.sha1).toLowerCase() };
    if (u.sha1 !== '') c.uploadsBySha1.set(u.sha1, u);
    if (url !== '') c.uploadsByPath.set(uploadPath(url), u);
  } else if (table === 'posts') {
    const topic = s(row.topic_id);
    const num = n(row.post_number);
    if (num <= 0) return;
    let list = c.postIds.get(topic);
    if (!list) {
      list = [];
      c.postIds.set(topic, list);
    }
    list[num] = n(row.id);
  } else if (table === 'permalinks') {
    const url = s(row.url).replace(/^\/+|\/+$/g, '');
    if (url !== '') c.permalinks.push({ url, topicId: s(row.topic_id), postId: s(row.post_id) });
  } else if (table === 'reviewables') {
    if (row.type === 'ReviewableQueuedPost' && s(row.status) === REVIEW_PENDING) c.waiting.push(`reviewable:${s(row.id)}`);
  } else if (table === 'queued_posts') {
    if (s(row.state) === QUEUE_NEW) c.waiting.push(`queued:${s(row.id)}`);
  } else if (table === 'site_settings') {
    if (row.name === 'login_required') c.loginRequired = bool(row.value);
    if (row.name === 'discourse_hide_enabled') c.hidesBoxes = bool(row.value) || c.hidesBoxes;
    if (row.name === 'enable_markdown_footnotes') c.footnotes = bool(row.value);
  } else if (table === 'post_custom_fields') {
    if (row.name !== 'hide_blocks') return;
    c.hidesBoxes = true;
    c.hideBoxes.set(s(row.post_id), boxCount(s(row.value)));
  }
}

/** hide_blocks is a JSON list of the cut texts; a broken one is one box. */
function boxCount(json: string): number {
  try {
    const list: unknown = JSON.parse(json);
    return Array.isArray(list) ? list.length : 1;
  } catch {
    return 1;
  }
}

function addFile(c: Collected, name: string): void {
  c.files ??= new Set();
  c.files.add(name);
  const m = name.includes('original/') ? SHA_FILE.exec(name) : null;
  if (m) c.filesBySha1.set((m[1] ?? '').toLowerCase(), name);
}

async function firstPass(reopen: () => AsyncIterable<Uint8Array>): Promise<Collected> {
  const c = emptyCollected();
  const seen = new Set<string>();
  const marks = new AddonMarks(ADDONS);
  const text = dumpText(reopen(), (name) => addFile(c, name), () => { c.files ??= new Set(); });
  for await (const { table, row } of copyRows(text, PASS1, (t, columns) => {
    seen.add(t);
    marks.create(t, columns);
    return marks.wants(t);
  })) {
    marks.add(table, row);
    collect(c, table, row);
  }
  hideMarked(c.topics, marks.marked('topic', ''));
  c.markedPosts = marks.marked('post', '');
  const lost = CORE.filter((t) => !seen.has(t));
  if (lost.length > 0) {
    throw new Error(`This backup doesn't have the Discourse tables (${lost.join(', ')}). Is it the right file?`);
  }
  // Nothing else says which categories, or the whole site, were closed.
  needPermissionTables(seen, '', ['categories', 'site_settings'], 'Discourse');
  return c;
}

// ---------------------------------------------------------------- places

class Places {
  private readonly sent = new Set<string>();
  private readonly cats: ReadonlyMap<string, Category>;
  private readonly loginRequired: boolean;
  private readonly closed: ClosedBoards;
  constructor(cats: ReadonlyMap<string, Category>, loginRequired: boolean) {
    this.cats = cats;
    this.loginRequired = loginRequired;
    this.closed = new ClosedBoards(cats, (id) => !loginRequired && cats.get(id)?.restricted === false);
  }

  /** A topic with no category is uncategorized, which is open. */
  restricted(id: string): boolean {
    return id === '' ? this.loginRequired : this.closed.has(id);
  }

  name(id: string): string {
    return this.cats.get(id)?.name || (id === UNCATEGORIZED || id === '' ? 'Uncategorized' : `Category ${id}`);
  }

  private make(id: string): ImportPlace {
    const key = id === '' || !this.cats.has(id) ? UNCATEGORIZED : id;
    const c = this.cats.get(key);
    const name = this.name(key);
    const parent = c ? this.cats.get(c.parentId) : undefined;
    return {
      sourceId: key, name, kind: NEWS_NAME.test(name) ? 'announcements' : 'forum',
      ...(parent ? { category: parent.name } : {}),
    };
  }

  /** Every open category up front (so empty ones show in the report);
   *  closed ones go in the report as private places. */
  all(out: Batcher): void {
    for (const c of this.cats.values()) {
      if (this.restricted(c.id)) out.missing({ kind: 'place', reason: 'private_place', sourceId: c.id, place: c.name });
      else this.use(c.id, out);
    }
  }

  use(id: string, out: Batcher): ImportPlace {
    const p = this.make(id);
    if (!this.sent.has(p.sourceId)) {
      this.sent.add(p.sourceId);
      out.place(p);
    }
    return p;
  }
}

// ---------------------------------------------------------------- pass 2

interface PostCtx {
  data: Collected;
  members: MemberBook;
  places: Places;
  orderer: TopicOrderer;
  out: Batcher;
  /** topic id -> "path:..." names (redirects.ts). */
  aliases: ReadonlyMap<string, string[]>;
}

function slugOf(t: Topic): string {
  return t.slug.trim() === '' ? 'topic' : t.slug.trim();
}

function topicStartExtras(t: Topic, aliases: ReadonlyMap<string, string[]>): Partial<ImportPost> {
  const names = aliases.get(t.id);
  return {
    ...(names ? { sourceTopicAliases: names } : {}),
    ...(t.pinned ? { pinned: true } : {}),
    oldPaths: [`/t/${slugOf(t)}/${t.id}`, `/t/${t.id}`],
  };
}

/** Permalinks by topic; one that names a post opens the post's topic. Also
 *  the address made from another system's id (/t/external_id/x). */
function topicAliases(data: Collected): Map<string, string[]> {
  const wanted = new Set(data.permalinks.map((p) => p.postId).filter((id) => id !== ''));
  const topicOf = new Map<string, string>();
  if (wanted.size > 0) {
    for (const [topicId, ids] of data.postIds) {
      for (const id of ids) if (id !== undefined && wanted.has(String(id))) topicOf.set(String(id), topicId);
    }
  }
  const out = new Map<string, string[]>();
  for (const t of data.topics.values()) if (t.externalId !== '') out.set(t.id, [`path:t/external_id/${t.externalId}`]);
  for (const p of data.permalinks) {
    const topicId = p.topicId || topicOf.get(p.postId);
    if (topicId) out.set(topicId, [...(out.get(topicId) ?? []), `path:${p.url}`]);
  }
  return out;
}

function firstPostOf(data: Collected, topicId: string): string {
  const id = data.postIds.get(topicId)?.[1];
  return id === undefined ? '' : String(id);
}

function findUpload(ref: UploadRef, data: Collected): Upload | undefined {
  return (ref.sha1 !== null ? data.uploadsBySha1.get(ref.sha1) : undefined)
    ?? (ref.url !== null ? data.uploadsByPath.get(uploadPath(ref.url)) : undefined);
}

function fileFor(ref: UploadRef, up: Upload | undefined, data: Collected): string | undefined {
  const files = data.files;
  if (files === null) return undefined;
  const paths = [up?.url, ref.url].filter((p): p is string => p !== undefined && p !== null).map(uploadPath);
  for (const p of paths) if (files.has(p)) return p;
  const shas = [up?.sha1, ref.sha1, ...paths.map((p) => SHA_FILE.exec(p)?.[1]?.toLowerCase())];
  for (const sha of shas) {
    const f = sha ? data.filesBySha1.get(sha) : undefined;
    if (f !== undefined) return f;
  }
  return undefined;
}

/** Upload refs of one post -> images to copy, or report lines. */
function uploadParts(refs: readonly UploadRef[], data: Collected, postId: string, place: string): { images: ImportImage[]; missing: MissingItem[] } {
  const images: ImportImage[] = [];
  const missing: MissingItem[] = [];
  const done = new Set<string>();
  for (const ref of refs) {
    const up = findUpload(ref, data);
    const file = fileFor(ref, up, data);
    const key = up?.id ?? file ?? ref.sha1 ?? ref.url ?? '';
    if (done.has(key)) continue;
    done.add(key);
    const filename = up?.filename ?? (basename(file ?? ref.url ?? '') || ref.label);
    const type = imageType('', filename);
    if (type === null) {
      missing.push({ kind: 'file', reason: 'file_not_image', sourceId: postId, place, detail: (filename || ref.label).slice(0, 200) });
    } else if (file === undefined) {
      const detail = data.files === null ? NO_UPLOADS_DETAIL : FILE_GONE_DETAIL;
      missing.push({ kind: 'image', reason: 'image_fetch_failed', sourceId: postId, place, detail: `${detail}: ${filename}`.slice(0, 200) });
    } else {
      images.push({
        sourceId: up?.id ?? key, url: `${BACKUP_FILE_PREFIX}${file}`, filename, size: up?.size ?? 0, contentType: type,
      });
    }
  }
  return { images, missing };
}

function renderMissing(r: DiscourseRender, postId: string, place: string): MissingItem[] {
  const out = hiddenPartItems(r.hiddenParts, postId, place);
  for (const url of r.remoteImages) out.push({ kind: 'image', reason: 'unsupported', sourceId: postId, place, detail: url.slice(0, 300) });
  for (let i = 0; i < r.polls; i++) out.push({ kind: 'other', reason: 'poll', sourceId: postId, place });
  return out;
}

function authorOf(row: CopyRow, ctx: PostCtx): string {
  const id = s(row.user_id);
  if (id === '') return ctx.members.use('deleted', 'former member', ctx.out);
  return ctx.members.use(id, ctx.data.users.get(id)?.displayName ?? '', ctx.out);
}

/** Why a post row can't come, or null when it can. */
function skipReason(row: CopyRow, topic: Topic, ctx: PostCtx): Omit<MissingItem, 'sourceId' | 'kind'> | null {
  if (topic.pm) return { reason: 'private_place', place: PRIVATE_MESSAGES };
  const place = ctx.places.name(topic.categoryId);
  if (ctx.places.restricted(topic.categoryId)) return { reason: 'private_place', place };
  if (topic.hidden) return { reason: 'unsupported', place, detail: TOPIC_HIDDEN_DETAIL };
  if (row.deleted_at !== null || bool(row.hidden) || ctx.data.markedPosts.has(s(row.id))) return { reason: 'unsupported', place, detail: HIDDEN_DETAIL };
  const type = n(row.post_type) || POST_REGULAR;
  if (type === POST_WHISPER) return { reason: 'private_place', place };
  if (type === POST_SMALL_ACTION) return { reason: 'system_message', place };
  return null;
}

function convertPost(row: CopyRow, topic: Topic, ctx: PostCtx): ImportPost[] {
  const id = s(row.id);
  const firstId = firstPostOf(ctx.data, topic.id);
  const isFirst = id === firstId;
  const extras = topicStartExtras(topic, ctx.aliases);
  const skip = skipReason(row, topic, ctx);
  if (skip) {
    ctx.out.missing({ kind: 'post', sourceId: id, ...skip });
    return isFirst ? ctx.orderer.firstGone(topic.id, topic.title, extras) : [];
  }
  const place = ctx.places.use(topic.categoryId, ctx.out);
  const rendered = convertDiscourseRaw(s(row.raw), n(row.cook_method) === COOK_RAW_HTML, {
    hideBoxes: ctx.data.hidesBoxes ? ctx.data.hideBoxes.get(id) ?? 0 : null, footnotes: ctx.data.footnotes,
  });
  const { images, missing } = uploadParts(rendered.uploads, ctx.data, id, place.name);
  const extra = [...missing, ...renderMissing(rendered, id, place.name)];
  if (rendered.text === '' && images.length === 0 && !isFirst) {
    ctx.out.missing({ kind: 'post', reason: 'empty_message', sourceId: id, place: place.name });
    extra.forEach((m) => ctx.out.missing(m));
    return [];
  }
  extra.forEach((m) => ctx.out.missing(m));
  const createdAt = pgTime(row.created_at);
  const updatedAt = pgTime(row.updated_at);
  const replyNum = n(row.reply_to_post_number);
  const replyTo = replyNum > 0 ? ctx.data.postIds.get(topic.id)?.[replyNum] : undefined;
  const postNumber = n(row.post_number);
  const post: ImportPost = {
    sourceId: id,
    placeId: place.sourceId,
    authorId: authorOf(row, ctx),
    createdAt,
    body: rendered.text,
    topicId: null,
    images,
    oldPaths: [`/t/${slugOf(topic)}/${topic.id}/${postNumber}`],
    ...(updatedAt > createdAt ? { editedAt: updatedAt } : {}),
    ...(replyTo !== undefined && String(replyTo) !== id ? { replyToId: String(replyTo) } : {}),
  };
  return ctx.orderer.add(topic.id, firstId, post, topic.title, extras);
}

/** Stream a Discourse backup as bundle batches. */
export async function* readDiscourse(reopen: () => AsyncIterable<Uint8Array>, options: DiscourseReaderOptions = {}): AsyncGenerator<ForumBatch> {
  const data = await firstPass(reopen);
  options.onAddons?.(null);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  const members = new MemberBook();
  for (const m of data.users.values()) members.add(m);
  const places = new Places(data.categories, data.loginRequired);
  places.all(out);
  for (const id of data.waiting) out.missing({ kind: 'other', reason: 'unsupported', sourceId: id, detail: WAITING_DETAIL });
  const orderer = new TopicOrderer();
  const ctx: PostCtx = { data, members, places, orderer, out, aliases: topicAliases(data) };
  const emit = (posts: ImportPost[]) => posts.forEach((p) => out.post(p));

  for await (const { row } of copyRows(dumpText(reopen(), null, () => undefined), PASS2)) {
    const topic = data.topics.get(s(row.topic_id));
    if (!topic) {
      out.missing({ kind: 'post', reason: 'unsupported', sourceId: s(row.id), detail: TOPIC_GONE_DETAIL });
    } else {
      emit(convertPost(row, topic, ctx));
    }
    const full = out.take();
    if (full) yield full;
  }
  emit(orderer.finish((topicId) => {
    const t = data.topics.get(topicId);
    return { title: t?.title ?? '', extras: t ? topicStartExtras(t, ctx.aliases) : {} };
  }));
  const last = out.take(true);
  if (last) yield last;
}
