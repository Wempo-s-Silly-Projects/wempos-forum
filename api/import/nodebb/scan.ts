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

// Resumable scan of a NodeBB forum, as a logged-out guest: which
// categories guests can read, which topics they hold and how many posts.
// Nothing is written; the owner sees the summary and says yes or no.
//
// Each call does as much as this tick's request budget allows and hands
// back a JSON cursor; feed it to the next call. When `done` is true,
// `plan` is what importStep needs.
//
// Private means: /api/categories lists the category (guests may "find"
// it) but its page answers 401/403, or its privileges say guests can't
// read topics. Categories guests can't even find never show up at all.
// Link categories (they only point elsewhere) hold no posts: skipped.
//
// Counts come from each topic's postcount, so the scan never pages posts.
// Image counts and the member total are only known after the import: the
// summary's members is the number of distinct topic starters (a floor).
import type { ImportPlace, MissingItem, MissingReason, ScanSummary } from '../bundle.ts';
import { TOPIC_HIDDEN_DETAIL } from '../forums/common.ts';
import { BudgetSpent, type NodebbClient, NodebbError } from './client.ts';
import { isOn, type NbCategory, type NbCategoryPage, type NbConfig, type NbTopic } from './types.ts';

export const DEFAULT_POSTS_PER_PAGE = 20;
/** Newest topic first by when it was made (NodeBB 4), so a reply made during
 *  the scan can't push a topic past a page we already read. Older versions
 *  don't know the name and keep their own order. */
const TOPIC_ORDER = 'recently_created';
/** Topic ids kept to spot one that shows up again on a later tick's page. */
const SEEN_TOPICS = 200;
/** Topic starters kept for the member estimate, so the cursor stays small. */
const MAX_AUTHORS = 20_000;
/** The cursor sits in one database value, so boards and names are capped. */
const MAX_CATEGORIES = 2000;
const MAX_NAME = 200;
const ANNOUNCEMENT_NAME = /announce|news|updates/i;

/** One topic to page through in the import. */
export interface TopicUnit {
  tid: number;
  /** "12/my-topic" ('' when NodeBB sent none). */
  slug: string;
  placeId: string;
  title: string;
  pinned: boolean;
  /** postcount at scan time. */
  posts: number;
}

export interface ImportPlan {
  baseUrl: string;
  communityName: string;
  places: ImportPlace[];
  units: TopicUnit[];
  /** Places and topics that won't come, emitted once by the importer. */
  placeMissing: MissingItem[];
}

interface CategoryRef { cid: number; slug: string; name: string; parent?: string }

type Phase = 'config' | 'categories' | 'topics' | 'done';

interface PlaceStats { posts: number; imageBytes: number; images: number }

export interface ScanCursor {
  phase: Phase;
  plan: ImportPlan;
  queue: CategoryRef[];
  catIndex: number;
  /** 1-based page of the current category. */
  catPage: number;
  stats: Record<string, PlaceStats>;
  authors: number[];
  /** Pinned and latest topic ids already handed over by takeFound. */
  seen: number[];
  missing: Partial<Record<MissingReason, number>>;
}

export interface ScanResult {
  cursor: ScanCursor;
  done: boolean;
  summary: ScanSummary;
  /** Set when the forum refused or broke (rate limit, down, not NodeBB). */
  error?: NodebbError;
}

export function newScanCursor(baseUrl: string): ScanCursor {
  return {
    phase: 'config',
    plan: { baseUrl, communityName: '', places: [], units: [], placeMissing: [] },
    queue: [],
    catIndex: 0,
    catPage: 1,
    stats: {},
    authors: [],
    seen: [],
    missing: {},
  };
}

function bump(missing: ScanCursor['missing'], reason: MissingReason, by = 1): void {
  missing[reason] = (missing[reason] ?? 0) + by;
}

function addPlaceMissing(c: ScanCursor, item: MissingItem): void {
  c.plan.placeMissing.push(item);
  bump(c.missing, item.reason);
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** '' = asked for by number instead. */
const shortSlug = (slug: unknown): string => (typeof slug === 'string' && slug.length <= MAX_NAME * 2 ? slug : '');

/** Flatten the category tree (subcategories under `children`). */
export function flattenCategories(list: readonly NbCategory[], parent?: string, depth = 0): CategoryRef[] {
  const out: CategoryRef[] = [];
  for (const cat of list) {
    if (typeof cat?.cid !== 'number') continue;
    const name = String(cat.name ?? cat.cid).slice(0, MAX_NAME);
    const isLink = typeof cat.link === 'string' && cat.link.trim() !== '';
    if (!isLink && !isOn(cat.disabled)) {
      out.push({ cid: cat.cid, slug: shortSlug(cat.slug), name, ...(parent !== undefined ? { parent } : {}) });
    }
    if (depth < 20) out.push(...flattenCategories(asArray<NbCategory>(cat.children), name, depth + 1));
  }
  return out;
}

export function categoryPath(ref: { cid: number; slug: string }): string {
  return ref.slug.startsWith(`${ref.cid}/`) ? `/api/category/${ref.slug}` : `/api/category/${ref.cid}`;
}

function guestsCanRead(page: NbCategoryPage): boolean {
  const p = page.privileges;
  if (!p || typeof p !== 'object') return true;
  return p['topics:read'] !== false && p.read !== false;
}

function addPlace(c: ScanCursor, ref: CategoryRef): void {
  const placeId = String(ref.cid);
  c.plan.places.push({
    sourceId: placeId,
    name: ref.name,
    kind: ANNOUNCEMENT_NAME.test(ref.name) ? 'announcements' : 'forum',
    ...(ref.parent !== undefined ? { category: ref.parent } : {}),
  });
  c.stats[placeId] = { posts: 0, imageBytes: 0, images: 0 };
}

function readTopics(c: ScanCursor, ref: CategoryRef, topics: readonly NbTopic[], authors: Set<number>): void {
  const placeId = String(ref.cid);
  const known = new Set([...c.seen, ...c.plan.units.map((u) => u.tid)]);
  const stats = c.stats[placeId] ?? { posts: 0, imageBytes: 0, images: 0 };
  for (const t of topics) {
    if (typeof t?.tid !== 'number' || known.has(t.tid) || isOn(t.scheduled)) continue;
    // Crossposts: a topic belongs to its own cid only.
    if (typeof t.cid === 'number' && t.cid !== ref.cid) continue;
    known.add(t.tid);
    if (isOn(t.deleted)) {
      addPlaceMissing(c, { kind: 'post', reason: 'unsupported', sourceId: `topic:${t.tid}`, place: ref.name, detail: TOPIC_HIDDEN_DETAIL });
      continue;
    }
    const posts = Math.max(0, Number(t.postcount) || 0);
    c.plan.units.push({ tid: t.tid, slug: shortSlug(t.slug), placeId, title: String(t.title ?? '').slice(0, MAX_NAME * 2), pinned: isOn(t.pinned), posts });
    stats.posts += posts;
    if (typeof t.uid === 'number' && t.uid > 0) authors.add(t.uid);
  }
  c.stats[placeId] = stats;
}

/** One request's worth of work. Returns false when the scan is done.
 *  The cursor changes only after the request succeeded. */
async function advance(client: NodebbClient, c: ScanCursor, authors: Set<number>): Promise<boolean> {
  switch (c.phase) {
    case 'config': {
      const config = (await client.get('/api/config')) as NbConfig;
      c.plan.communityName = typeof config?.siteTitle === 'string' ? config.siteTitle.slice(0, MAX_NAME) : '';
      c.phase = 'categories';
      return true;
    }
    case 'categories': {
      const body = (await client.get('/api/categories')) as { categories?: unknown };
      const all = flattenCategories(asArray<NbCategory>(body?.categories));
      c.queue = all.slice(0, MAX_CATEGORIES);
      for (const ref of all.slice(MAX_CATEGORIES)) {
        addPlaceMissing(c, { kind: 'place', reason: 'unsupported', sourceId: String(ref.cid), place: ref.name, detail: 'too many boards' });
      }
      c.phase = 'topics';
      return true;
    }
    case 'topics':
      return advanceTopics(client, c, authors);
    case 'done':
      return false;
  }
}

function nextCategory(c: ScanCursor): void {
  c.catIndex += 1;
  c.catPage = 1;
}

async function advanceTopics(client: NodebbClient, c: ScanCursor, authors: Set<number>): Promise<boolean> {
  const ref = c.queue[c.catIndex];
  if (!ref) {
    c.phase = 'done';
    return false;
  }
  let page: NbCategoryPage;
  try {
    page = (await client.get(categoryPath(ref), { page: String(c.catPage), sort: TOPIC_ORDER })) as NbCategoryPage;
    // A bare string is NodeBB's "that moved".
    if (page === null || typeof page !== 'object') throw new NodebbError('not_found', 200, categoryPath(ref));
  } catch (err) {
    if (!(err instanceof NodebbError) || (err.code !== 'not_allowed' && err.code !== 'not_found' && err.code !== 'too_big')) throw err;
    const reason: MissingReason = err.code === 'not_allowed' ? 'private_place' : 'unsupported';
    const detail = c.catPage > 1 ? `the rest of it, from page ${c.catPage}` : reason === 'unsupported' ? 'category gone' : undefined;
    addPlaceMissing(c, { kind: 'place', reason, sourceId: String(ref.cid), place: ref.name, ...(detail ? { detail } : {}) });
    nextCategory(c);
    return true;
  }
  if (c.catPage === 1) {
    if (!guestsCanRead(page)) {
      addPlaceMissing(c, { kind: 'place', reason: 'private_place', sourceId: String(ref.cid), place: ref.name });
      nextCategory(c);
      return true;
    }
    addPlace(c, ref);
  }
  const topics = asArray<NbTopic>(page.topics);
  readTopics(c, ref, topics, authors);
  const pageCount = Math.max(1, Number(page.pagination?.pageCount) || 1);
  if (topics.length === 0 && c.catPage < pageCount) {
    addPlaceMissing(c, { kind: 'place', reason: 'unsupported', sourceId: String(ref.cid), place: ref.name, detail: `the rest of it, from page ${c.catPage}` });
  }
  if (topics.length === 0 || c.catPage >= pageCount) nextCategory(c);
  else c.catPage += 1;
  return true;
}

function emptyMissing(): Record<MissingReason, number> {
  const reasons: MissingReason[] = [
    'file_not_image', 'image_too_big', 'image_fetch_failed', 'over_size_budget', 'sticker',
    'custom_emoji_reaction', 'embed', 'poll', 'voice_or_call', 'system_message', 'empty_message',
    'opted_out', 'private_place', 'reply_target_missing', 'unsupported',
  ];
  return Object.fromEntries(reasons.map((r) => [r, 0])) as Record<MissingReason, number>;
}

export function summarise(c: ScanCursor): ScanSummary {
  const places = c.plan.places.map((p) => ({ sourceId: p.sourceId, name: p.name, ...(c.stats[p.sourceId] ?? { posts: 0, imageBytes: 0, images: 0 }) }));
  return {
    source: 'nodebb',
    communityName: c.plan.communityName,
    places,
    members: c.authors.length,
    posts: places.reduce((n, p) => n + p.posts, 0),
    images: 0,
    imageBytes: 0,
    missing: { ...emptyMissing(), ...c.missing },
  };
}

/** What this tick's scan found. Kept outside the cursor (a big forum's topic
 *  list doesn't fit in one database value). */
export interface FoundTopics { units: TopicUnit[]; missing: MissingItem[] }

/** Splits the found topics off the cursor. Never mutates it. */
export function takeFound(cursor: ScanCursor): { cursor: ScanCursor; found: FoundTopics } {
  const { units, placeMissing } = cursor.plan;
  const pinned = units.filter((u) => u.pinned).map((u) => u.tid);
  const latest = units.filter((u) => !u.pinned).map((u) => u.tid).reverse();
  return {
    cursor: {
      ...cursor,
      plan: { ...cursor.plan, units: [], placeMissing: [] },
      seen: [...new Set([...pinned, ...latest, ...cursor.seen])].slice(0, SEEN_TOPICS),
      authors: cursor.authors.slice(0, MAX_AUTHORS),
    },
    found: { units, missing: placeMissing },
  };
}

/** Run the scan until done or out of budget. Never mutates `cursor`. */
export async function scanStep(client: NodebbClient, cursor: ScanCursor): Promise<ScanResult> {
  const c = structuredClone(cursor);
  const authors = new Set(c.authors);
  let error: NodebbError | undefined;
  try {
    while (await advance(client, c, authors)) {
      // next step
    }
  } catch (err) {
    if (err instanceof NodebbError) error = err;
    else if (!(err instanceof BudgetSpent)) throw err;
  }
  c.authors = [...authors];
  const result = { cursor: c, done: c.phase === 'done', summary: summarise(c) };
  return error ? { ...result, error } : result;
}
