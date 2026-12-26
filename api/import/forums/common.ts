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
import type { ImportImage, ImportMember, ImportPlace, ImportPost, MissingItem } from '../bundle.ts';
import type { Addon } from './addons.ts';
import type { RenderResult } from './markup.ts';
import type { SqlRow, SqlValue } from './sql-dump.ts';

/** One slice of bundle records. Members and places come before (or with)
 *  the first post that uses them. */
export interface ForumBatch {
  members: ImportMember[];
  places: ImportPlace[];
  posts: ImportPost[];
  missing: MissingItem[];
}

export interface ForumReaderOptions {
  /** Table prefix (phpbb_, xf_...). Found from the table names when left out. */
  prefix?: string;
  /** The old forum's address (https://example.com/forum), used to fetch
   *  attachments. Without it attachments are listed as missing. */
  oldSiteUrl?: string;
  /** Hears which add-ons were switched on (null: the backup has no list)
   *  before the first batch comes out. It can throw to stop there. */
  onAddons?: (on: readonly Addon[] | null) => void;
  /** Posts per batch. Default 500. */
  batchSize?: number;
}

export const DEFAULT_BATCH_SIZE = 500;
export const NO_SITE_ADDRESS = 'old site address not given';
export const HIDDEN_DETAIL = 'hidden on old forum';
export const HIDDEN_PART_DETAIL = 'part of the post was hidden from visitors on old forum';
export const TOPIC_HIDDEN_DETAIL = 'topic hidden on old forum';
export const TOPIC_GONE_DETAIL = 'topic missing from backup';

const IMAGE_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
};
const IMAGE_TYPES = new Set(Object.values(IMAGE_MIME));

export function str(v: SqlValue | undefined): string {
  return v === null || v === undefined ? '' : String(v);
}

export function num(v: SqlValue | undefined): number {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** image/jpeg etc. for a copyable picture, else null. */
export function imageType(mime: string, filename: string): string | null {
  const m = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (IMAGE_TYPES.has(m)) return m;
  if (m !== '' && m !== 'application/octet-stream') return null;
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  return IMAGE_MIME[ext] ?? null;
}

export function siteBase(url: string | undefined): string | undefined {
  const t = (url ?? '').trim().replace(/\/+$/, '');
  return t === '' ? undefined : t;
}

function noTables(core: readonly string[], label: string): Error {
  return new Error(`This backup doesn't have the ${label} tables (${core.join(', ')}). Is it the right file?`);
}

/** Pick the prefix whose core tables are all in the dump. `given` (the
 *  owner's choice) must fit, or it's an error rather than an empty import. */
export function pickPrefix(tables: ReadonlySet<string>, core: readonly string[], preferred: string, label: string, given?: string): string {
  if (given !== undefined) {
    if (!core.every((c) => tables.has(given + c))) throw noTables(core.map((c) => given + c), label);
    return given;
  }
  const [anchor = ''] = core;
  const found: string[] = [];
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
export function splitTable(table: string, suffixes: readonly string[], prefix: string | undefined): { prefix: string; suffix: string } | null {
  for (const s of suffixes) {
    if (prefix !== undefined ? table === prefix + s : table.endsWith(s)) {
      return { prefix: table.slice(0, table.length - s.length), suffix: s };
    }
  }
  return null;
}

export type Row = SqlRow;

/** Collects records and hands out full batches. */
export class Batcher {
  private batch: ForumBatch = { members: [], places: [], posts: [], missing: [] };
  private readonly size: number;
  constructor(size = DEFAULT_BATCH_SIZE) {
    this.size = Math.max(1, size);
  }
  member(m: ImportMember): void { this.batch.members.push(m); }
  place(p: ImportPlace): void { this.batch.places.push(p); }
  post(p: ImportPost): void { this.batch.posts.push(p); }
  missing(m: MissingItem): void { this.batch.missing.push(m); }
  /** A batch if it's full (or `all` and not empty), else null. */
  take(all = false): ForumBatch | null {
    const b = this.batch;
    const empty = b.members.length + b.places.length + b.posts.length + b.missing.length === 0;
    if (empty || (!all && b.posts.length < this.size)) return null;
    this.batch = { members: [], places: [], posts: [], missing: [] };
    return b;
  }
}

/** Members, sent the first time one of their posts comes. */
export class MemberBook {
  private readonly known = new Map<string, ImportMember>();
  private readonly sent = new Set<string>();
  add(m: ImportMember): void { this.known.set(m.sourceId, m); }
  has(id: string): boolean { return this.known.has(id); }
  /** The author id to use; pushes the member into the batch once. */
  use(id: string, fallbackName: string, out: Batcher): string {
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
export function guestId(name: string): string {
  const n = name.trim();
  return n === '' ? 'guest' : `guest:${n}`;
}

/** Bold topic title above the first post (the forum has no title column). */
export function withTitle(body: string, title: string): string {
  const t = title.trim().replace(/\s+/g, ' ');
  if (t === '') return body;
  return body.trim() === '' ? `**${t}**` : `**${t}**\n\n${body}`;
}

interface TopicState {
  started: string | null;
  firstGone: boolean;
  waiting: ImportPost[];
}

/** Topic starts before replies. Posts come in with topicId null; out they
 *  go with topicId set. The start gets the bold title and `extras`
 *  (pinned; extras.oldPaths go in front of the post's own), and keeps the
 *  old topic id so old topic links can redirect. */
export class TopicOrderer {
  private readonly topics = new Map<string, TopicState>();

  private state(topic: string): TopicState {
    let s = this.topics.get(topic);
    if (!s) {
      s = { started: null, firstGone: false, waiting: [] };
      this.topics.set(topic, s);
    }
    return s;
  }

  private start(topic: string, s: TopicState, first: ImportPost, title: string, extras: Partial<ImportPost>): ImportPost[] {
    s.started = first.sourceId;
    const oldPaths = [...(extras.oldPaths ?? []), ...(first.oldPaths ?? [])];
    const head: ImportPost = {
      ...first, ...extras, body: withTitle(first.body, title), topicId: null, sourceTopicId: topic,
      ...(oldPaths.length > 0 ? { oldPaths } : {}),
    };
    const rest = s.waiting
      .filter((p) => p.sourceId !== first.sourceId)
      .map((p) => ({ ...p, topicId: first.sourceId }));
    s.waiting = [];
    return [head, ...rest];
  }

  add(topic: string, firstPostId: string, post: ImportPost, title: string, extras: Partial<ImportPost>): ImportPost[] {
    const s = this.state(topic);
    if (s.started !== null) return [{ ...post, topicId: s.started }];
    if (post.sourceId === firstPostId || s.firstGone) return this.start(topic, s, post, title, extras);
    s.waiting.push(post);
    return [];
  }

  /** The topic's first post won't come (hidden, empty): start with the
   *  earliest reply instead. */
  firstGone(topic: string, title: string, extras: Partial<ImportPost>): ImportPost[] {
    const s = this.state(topic);
    s.firstGone = true;
    if (s.started !== null || s.waiting.length === 0) return [];
    const [first] = sortPosts(s.waiting);
    return first ? this.start(topic, s, first, title, extras) : [];
  }

  /** End of file: topics whose first post never came start with their
   *  earliest post. `info` gives each topic's title and extras. */
  finish(info: (topic: string) => { title: string; extras: Partial<ImportPost> }): ImportPost[] {
    const out: ImportPost[] = [];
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

function sortPosts(posts: ImportPost[]): ImportPost[] {
  return [...posts].sort((a, b) => a.createdAt - b.createdAt || Number(a.sourceId) - Number(b.sourceId));
}

/** Hidden parts, remote [img] pictures and embeds, for the report. */
export function markupMissing(r: RenderResult, postId: string, place: string): MissingItem[] {
  return [
    ...hiddenPartItems(r.hiddenParts, postId, place),
    ...r.remoteImages.map((url): MissingItem => ({ kind: 'image', reason: 'unsupported', sourceId: postId, place, detail: url.slice(0, 300) })),
    ...r.embeds.map((e): MissingItem => ({ kind: 'embed', reason: 'embed', sourceId: postId, place, detail: e.slice(0, 300) })),
  ];
}

/** One line per post, however many parts it hid. */
export function hiddenPartItems(parts: number | undefined, postId: string, place: string): MissingItem[] {
  return parts ? [{ kind: 'other', reason: 'unsupported', sourceId: postId, place, detail: HIDDEN_PART_DETAIL }] : [];
}

/** Attachments of one post: copyable images, or report lines. */
export interface Attachment {
  id: string;
  filename: string;
  size: number;
  mime: string;
  url: string | undefined;
}

/** `hidden` names the ones that sat in a part visitors never saw. */
export function attachmentParts(atts: readonly Attachment[], postId: string, place: string, hidden?: ReadonlySet<string>): { images: ImportImage[]; missing: MissingItem[] } {
  const images: ImportImage[] = [];
  const missing: MissingItem[] = [];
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
