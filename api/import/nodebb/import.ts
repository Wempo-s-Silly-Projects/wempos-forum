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

// Resumable NodeBB import: page every topic of the scan's plan, oldest post
// first, convert each page and hand it to the sink (the writer, injected).
// The cursor moves only after the sink took a page, so a failed tick
// re-sends that page next time (the writer skips sourceIds it already has).
//
// The topic's first post is the first one that converts: if the original
// first post was deleted, the next post starts the topic. NodeBB may repeat
// the main post at the top of later pages; it's dropped there.
import type { ImportBatch, ImportSink } from '../discord/import.ts';
import { BudgetSpent, type NodebbClient, NodebbError } from './client.ts';
import { convertPost } from './convert.ts';
import type { ImportPlan, TopicUnit } from './scan.ts';
import type { NbPost, NbTopicPage } from './types.ts';

export type { ImportBatch, ImportSink };

/** Answers that lose one topic, not the whole import. */
const GONE: ReadonlySet<string> = new Set(['not_found', 'not_allowed', 'too_big']);

export interface ImportCursor {
  /** Places and place-level missing items were handed to the sink. */
  started: boolean;
  unitIndex: number;
  /** 1-based page of the current topic. */
  page: number;
  /** The topic's main pid as NodeBB reported it (for de-duplication). */
  mainPid: string | null;
  /** Source id of the post that started the topic here. */
  topicStart: string | null;
  done: boolean;
}

export interface ImportStepResult {
  cursor: ImportCursor;
  done: boolean;
  /** Posts read this tick, and how many became posts. */
  read: number;
  posts: number;
  /** The forum refused, or the sink threw. The cursor is the last good one. */
  error?: Error;
}

export function newImportCursor(): ImportCursor {
  return { started: false, unitIndex: 0, page: 1, mainPid: null, topicStart: null, done: false };
}

export function topicPath(unit: TopicUnit): string {
  return unit.slug.startsWith(`${unit.tid}/`) ? `/api/topic/${unit.slug}` : `/api/topic/${unit.tid}`;
}

function nextUnit(c: ImportCursor, unitCount: number): ImportCursor {
  const unitIndex = c.unitIndex + 1;
  return { ...c, unitIndex, page: 1, mainPid: null, topicStart: null, done: unitIndex >= unitCount };
}

function oldestFirst(posts: readonly NbPost[]): NbPost[] {
  return [...posts].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0) || Number(a.pid) - Number(b.pid));
}

function placeName(plan: ImportPlan, unit: TopicUnit): string {
  return plan.places.find((p) => p.sourceId === unit.placeId)?.name ?? unit.placeId;
}

function topicGone(plan: ImportPlan, unit: TopicUnit, reason: 'private_place' | 'unsupported'): ImportBatch['missing'][number] {
  return { kind: 'post', reason, sourceId: `topic:${unit.tid}`, place: placeName(plan, unit), detail: 'topic gone during import' };
}

interface Tally { read: number; posts: number }

function convertTopicPage(plan: ImportPlan, unit: TopicUnit, c: ImportCursor, body: NbTopicPage, tally: Tally): { batch: ImportBatch; mainPid: string | null; topicStart: string | null } {
  const raw = Array.isArray(body.posts) ? body.posts.filter((p) => p && (typeof p.pid === 'number' || typeof p.pid === 'string')) : [];
  const mainPid = c.mainPid ?? (body.mainPid !== undefined ? String(body.mainPid) : (raw[0] ? String(raw[0].pid) : null));
  const page = c.page > 1 ? raw.filter((p) => String(p.pid) !== mainPid) : raw;
  const name = placeName(plan, unit);
  const title = typeof body.title === 'string' && body.title !== '' ? body.title : unit.title;
  const batch: ImportBatch = { places: [], posts: [], members: [], missing: [] };
  const members = new Map<string, ImportBatch['members'][number]>();
  let topicStart = c.topicStart;
  for (const post of oldestFirst(page)) {
    const r = convertPost(post, { baseUrl: plan.baseUrl, unit, placeName: name, title, topicStart });
    batch.missing.push(...r.missing);
    if (r.member) members.set(r.member.sourceId, r.member);
    if (r.post) {
      batch.posts.push(r.post);
      if (topicStart === null) topicStart = r.post.sourceId;
    }
  }
  batch.members = [...members.values()];
  tally.read += page.length;
  tally.posts += batch.posts.length;
  return { batch, mainPid, topicStart };
}

/** One topic page (one request). Returns the new cursor. */
async function importPage(client: NodebbClient, plan: ImportPlan, c: ImportCursor, sink: ImportSink, tally: Tally): Promise<ImportCursor> {
  const unit = plan.units[c.unitIndex];
  if (!unit) return { ...c, done: true };
  let body: NbTopicPage;
  try {
    body = (await client.get(topicPath(unit), { page: String(c.page), sort: 'oldest_to_newest' })) as NbTopicPage;
  } catch (err) {
    if (!(err instanceof NodebbError) || !GONE.has(err.code)) throw err;
    // Too long to read, gone or locked away between the scan and now: say so, move on.
    const reason = err.code === 'not_allowed' ? 'private_place' : 'unsupported';
    await sink({ places: [], posts: [], members: [], missing: [topicGone(plan, unit, reason)] });
    return nextUnit(c, plan.units.length);
  }
  // NodeBB answers "that moved" with a bare string, and an empty topic with
  // no posts. Either way the scan counted them, so say they didn't come.
  if (!Array.isArray(body?.posts) || body.posts.length === 0) {
    await sink({ places: [], posts: [], members: [], missing: [topicGone(plan, unit, 'unsupported')] });
    return nextUnit(c, plan.units.length);
  }
  const { batch, mainPid, topicStart } = convertTopicPage(plan, unit, c, body ?? {}, tally);
  await sink(batch);
  const pageCount = Math.max(1, Number(body?.pagination?.pageCount) || 1);
  if (c.page >= pageCount) return nextUnit(c, plan.units.length);
  return { ...c, page: c.page + 1, mainPid, topicStart };
}

/** Import until done or out of budget. Never mutates `cursor`. */
export async function importStep(client: NodebbClient, plan: ImportPlan, cursor: ImportCursor, sink: ImportSink): Promise<ImportStepResult> {
  let c = cursor;
  const tally: Tally = { read: 0, posts: 0 };
  let error: Error | undefined;
  try {
    if (!c.started) {
      await sink({ places: plan.places, posts: [], members: [], missing: plan.placeMissing });
      c = { ...c, started: true, done: plan.units.length === 0 };
    }
    while (!c.done) c = await importPage(client, plan, c, sink, tally);
  } catch (err) {
    if (err instanceof BudgetSpent) {
      // Out of requests for this tick: the cursor is saved, next tick resumes.
    } else if (err instanceof Error) error = err;
    else error = new Error(String(err));
  }
  const result = { cursor: c, done: c.done, ...tally };
  return error ? { ...result, error } : result;
}
