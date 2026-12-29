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

// Resumable Discord import: page every unit (channel or thread) of the
// scan's plan oldest -> newest, convert each page, and hand the result to
// the sink (the writer, injected). The cursor moves only after the sink
// took a page, so a failed tick re-sends that page next time (the writer
// skips sourceIds it already has).
//
// The "topic currently open" (chat channels split into topics on quiet
// gaps) lives in the cursor, so grouping survives tick boundaries.
import type { ImportMember, ImportPlace, ImportPost, MissingItem } from '../bundle.ts';
import { BudgetSpent, type DiscordClient, DiscordError } from './client.ts';
import { type ConvertContext, convertPage, type OpenTopic, type OptOutPolicy } from './convert.ts';
import { type ImportPlan, type ImportUnit, maxId, PAGE_SIZE } from './scan.ts';
import type { DiscordMessage } from './types.ts';

export interface ImportCursor {
  /** Places and place-level missing items were handed to the sink. */
  started: boolean;
  unitIndex: number;
  /** Snowflake to page after ('0' = from the start). */
  after: string;
  open: OpenTopic | null;
  done: boolean;
}

export interface ImportBatch {
  places: ImportPlace[];
  posts: ImportPost[];
  members: ImportMember[];
  missing: MissingItem[];
}

export type ImportSink = (batch: ImportBatch) => Promise<void>;

export interface ImportOptions {
  /** Discord user id -> forum handle, for <@id> mentions. */
  userNames?: ReadonlyMap<string, string>;
  optOut?: ReadonlySet<string>;
  optOutPolicy?: OptOutPolicy;
  gapHours?: number;
}

export interface ImportStepResult {
  cursor: ImportCursor;
  done: boolean;
  /** Messages read this tick, and how they came out. */
  messages: number;
  posts: number;
  skipped: number;
  /** Discord refused, or the sink threw. The cursor is the last good one. */
  error?: Error;
}

export function newImportCursor(): ImportCursor {
  return { started: false, unitIndex: 0, after: '0', open: null, done: false };
}

function contextFor(plan: ImportPlan, unit: ImportUnit, options: ImportOptions): ConvertContext {
  const place = plan.places.find((p) => p.sourceId === unit.placeId);
  return {
    guildId: plan.guildId,
    placeId: unit.placeId,
    placeName: unit.isThread ? `${place?.name ?? unit.placeId} / ${unit.name}` : unit.name,
    userNames: options.userNames ?? new Map(),
    roleNames: new Map(Object.entries(plan.roleNames)),
    channelNames: new Map(Object.entries(plan.channelNames)),
    optOut: options.optOut ?? new Set(),
    optOutPolicy: options.optOutPolicy ?? 'anonymise',
  };
}

function nextUnit(c: ImportCursor, unitCount: number): ImportCursor {
  const unitIndex = c.unitIndex + 1;
  return { ...c, unitIndex, after: '0', open: null, done: unitIndex >= unitCount };
}

interface Tally { messages: number; posts: number; skipped: number }

/** One page (one request). Returns the new cursor. */
async function importPage(
  client: DiscordClient, plan: ImportPlan, c: ImportCursor, sink: ImportSink, options: ImportOptions, tally: Tally,
): Promise<ImportCursor> {
  const unit = plan.units[c.unitIndex];
  if (!unit) return { ...c, done: true };
  let page: DiscordMessage[];
  try {
    const body = await client.get(`/channels/${unit.id}/messages`, { limit: String(PAGE_SIZE), after: c.after });
    page = Array.isArray(body) ? (body as DiscordMessage[]) : [];
  } catch (err) {
    if (!(err instanceof DiscordError && err.code === 'not_found')) throw err;
    // Deleted between the scan and now: say so, move on.
    await sink({ places: [], posts: [], members: [], missing: [{ kind: 'place', reason: 'unsupported', sourceId: unit.id, place: unit.name, detail: 'deleted during import' }] });
    return nextUnit(c, plan.units.length);
  }
  const result = convertPage(page, contextFor(plan, unit, options), c.open, {
    mode: unit.isThread ? 'thread' : 'chat',
    ...(options.gapHours !== undefined ? { gapHours: options.gapHours } : {}),
  });
  await sink({ places: [], posts: result.posts, members: result.members, missing: result.missing });
  tally.messages += page.length;
  tally.posts += result.posts.length;
  tally.skipped += result.skipped;
  if (page.length < PAGE_SIZE) return nextUnit(c, plan.units.length);
  return { ...c, after: maxId(page, c.after), open: result.open };
}

/** Import until done or out of budget. Never mutates `cursor`. */
export async function importStep(
  client: DiscordClient, plan: ImportPlan, cursor: ImportCursor, sink: ImportSink, options: ImportOptions = {},
): Promise<ImportStepResult> {
  let c = cursor;
  const tally: Tally = { messages: 0, posts: 0, skipped: 0 };
  let error: Error | undefined;
  try {
    if (!c.started) {
      await sink({ places: plan.places, posts: [], members: [], missing: plan.placeMissing });
      c = { ...c, started: true, done: plan.units.length === 0 };
    }
    while (!c.done) c = await importPage(client, plan, c, sink, options, tally);
  } catch (err) {
    if (err instanceof BudgetSpent) {
      // Out of requests for this tick: the cursor is saved, next tick resumes.
    } else if (err instanceof Error) error = err;
    else error = new Error(String(err));
  }
  const result = { cursor: c, done: c.done, ...tally };
  return error ? { ...result, error } : result;
}
