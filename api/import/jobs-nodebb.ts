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

// The cron side of a NodeBB import. The forum is read over its public API
// as a logged-out guest (nodebb/client.ts), so there is no token and no
// backup file. Each tick:
//   scanning  -> reads some category pages and puts the topics it found in
//                import_stage as one gzip JSON piece {units, missing}: a big
//                forum's topic list is too long for one value in the job row
//   importing -> finishes a stashed batch, then pages the topics of the
//                current piece through the same budgeted writer
//   cleanup   -> deletes the pieces, then done (jobs-staged.ts)
// A slow or broken old forum just waits for the next tick. One that refuses
// us pauses the job, and the owner can carry on once it's fixed.
import type { ForumDb } from "../core/forum-db.ts";
import { blobToUint8Array } from "../core/images.ts";
import { canSpend, loadBudget, saveBudget, spend } from "./budget.ts";
import type { ImportBatch } from "./discord/import.ts";
import { gunzipCapped, gzipBytes } from "./forums/upload-format.ts";
import { drain, type DrainContext, type Subrequests } from "./jobs-drain.ts";
import { cleanupTick, MIN_TICK_ROWS } from "./jobs-staged.ts";
import { failure, type JobRow, type JobSave, type NodebbState, type Pending } from "./jobs-store.ts";
import { BudgetSpent, type FetchImpl, NodebbClient, type NodebbClientOptions, NodebbError } from "./nodebb/client.ts";
import { importStep, newImportCursor } from "./nodebb/import.ts";
import { type FoundTopics, newScanCursor, scanStep, takeFound } from "./nodebb/scan.ts";

/** Category pages per tick (about 20 topics each). */
export const SCAN_PAGES_PER_TICK = 20;
/** Topic pages per tick: turning post HTML into markdown is the slow part,
 *  and this already reads more in a day than the row budget can write. */
export const TOPIC_PAGES_PER_TICK = 10;
const MAX_PIECE_TEXT_BYTES = 8 * 1024 * 1024;

export interface NodebbTick {
  readonly db: ForumDb;
  readonly job: JobRow;
  readonly nowMs: number;
  readonly ctx: DrainContext;
  readonly control: { stop: boolean; subrequests: Subrequests };
  readonly fetchImpl: FetchImpl;
  readonly forumUrl: string;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Stops when the tick's subrequests or a stashed batch say so. */
class TickClient extends NodebbClient {
  private readonly control: NodebbTick["control"];

  constructor(options: NodebbClientOptions, control: NodebbTick["control"]) {
    super(options);
    this.control = control;
  }

  override async get(path: string, query: Record<string, string> = {}): Promise<unknown> {
    if (this.control.stop || this.control.subrequests.used >= this.control.subrequests.cap) throw new BudgetSpent();
    return super.get(path, query);
  }
}

function clientFor(tick: NodebbTick, pages: number): TickClient {
  const { control, fetchImpl } = tick;
  const counted: FetchImpl = (url, init) => { control.subrequests.used += 1; return fetchImpl(url, init); };
  return new TickClient({
    baseUrl: tick.job.settings.oldSiteUrl, fetchImpl: counted, forumUrl: tick.forumUrl,
    requestCap: Math.min(pages, control.subrequests.cap), ...(tick.sleep ? { sleep: tick.sleep } : {}),
  }, control);
}

export function newNodebbState(baseUrl: string): NodebbState {
  return { scan: newScanCursor(baseUrl), importCursor: newImportCursor(), pieces: 0, piece: 1 };
}

const stateOf = (job: JobRow): NodebbState => job.state.nodebb ?? newNodebbState(job.settings.oldSiteUrl);

/** What the old forum's refusal does to the job. */
function errorEffect(error: NodebbError): Pick<JobSave, "status" | "lastError"> {
  if (error.code === "rate_limited" || error.code === "forum_down") return { lastError: "forum_slow" };
  return { status: "paused", lastError: "forum_refused" };
}

/** Writes one piece. The same number again replaces it (a tick that died
 *  before saving the job), and a cancelled job gets nothing. A pause
 *  during the tick still saves its cursor, so the piece has to go in too. */
async function savePiece(db: ForumDb, jobId: number, seq: number, found: FoundTopics): Promise<void> {
  const data = await gzipBytes(new TextEncoder().encode(JSON.stringify(found)));
  await db.prepare(
    "INSERT OR REPLACE INTO import_stage (job_id, seq, kind, data) SELECT id, ?, 'records', ? FROM import_jobs WHERE id = ? AND status IN ('scanning', 'paused')",
  ).bind(seq, data, jobId).run();
}

async function loadPiece(db: ForumDb, jobId: number, seq: number): Promise<FoundTopics> {
  const row = await db.prepare("SELECT data FROM import_stage WHERE job_id = ? AND seq = ? LIMIT 1").bind(jobId, seq).first<{ data: unknown }>();
  const text = row ? await gunzipCapped(blobToUint8Array(row.data), MAX_PIECE_TEXT_BYTES) : null;
  // Never skip one quietly: its topics would be neither here nor listed.
  if (!text) throw new Error("topic piece " + seq + " is missing");
  return JSON.parse(new TextDecoder().decode(text)) as FoundTopics;
}

async function scanTick(tick: NodebbTick): Promise<JobSave> {
  const { db, job } = tick;
  const budget = await loadBudget(db, job.id, tick.nowMs);
  if (!canSpend(budget, 1)) return { fromStatus: job.status, state: { ...job.state, waitingForBudget: true } };
  const before = stateOf(job);
  const result = await scanStep(clientFor(tick, SCAN_PAGES_PER_TICK), before.scan);
  const { cursor, found } = takeFound(result.cursor);
  let pieces = before.pieces;
  if (found.units.length > 0 || found.missing.length > 0) {
    pieces += 1;
    await savePiece(db, job.id, pieces, found);
    await saveBudget(db, spend(budget, 1), 1, { phase: "scan", seq: pieces }, Math.floor(tick.nowMs / 1000));
  }
  const nodebb: NodebbState = { ...before, scan: result.done ? { ...cursor, authors: [], seen: [], queue: [] } : cursor, pieces };
  const base = { fromStatus: job.status, state: { ...job.state, nodebb, summary: result.summary, waitingForBudget: false, failures: 0 } };
  if (result.error) return { ...base, ...errorEffect(result.error) };
  if (!result.done) return { ...base, lastError: null };
  return { ...base, status: "scanned", lastError: null, communityName: result.summary.communityName };
}

async function readTick(tick: NodebbTick): Promise<JobSave> {
  const { db, job, ctx, control } = tick;
  const budget = await loadBudget(db, job.id, tick.nowMs);
  if (!canSpend(budget, Math.min(MIN_TICK_ROWS, Math.floor(budget.limit / 10)))) {
    return { fromStatus: job.status, state: { ...job.state, waitingForBudget: true } };
  }
  let state = { ...job.state, waitingForBudget: false };
  if (state.pending) {
    const left = await drain(ctx, state.pending);
    state = { ...state, pending: left, waitingForBudget: ctx.budgetHit };
    if (left) return { fromStatus: job.status, state, lastError: null };
  }
  let nodebb = stateOf(job);
  let stash: Pending | null = null;
  const client = clientFor(tick, TOPIC_PAGES_PER_TICK);
  while (nodebb.piece <= nodebb.pieces && !control.stop) {
    const first = nodebb.piece === 1;
    const { units, missing } = await loadPiece(db, job.id, nodebb.piece);
    const sink = async (batch: ImportBatch): Promise<void> => {
      // The boards go in once, with the first piece.
      const left = await drain(ctx, { batch: first ? batch : { ...batch, places: [] }, stage: "places", index: 0 });
      if (left) { stash = left; control.stop = true; }
    };
    const result = await importStep(client, { ...nodebb.scan.plan, units, placeMissing: missing }, nodebb.importCursor, sink);
    nodebb = result.done ? { ...nodebb, piece: nodebb.piece + 1, importCursor: newImportCursor() } : { ...nodebb, importCursor: result.cursor };
    state = {
      ...state, nodebb, pending: stash, waitingForBudget: ctx.budgetHit,
      counts: { ...state.counts, messages: state.counts.messages + result.read },
    };
    if (result.error instanceof NodebbError) return { fromStatus: job.status, state, ...errorEffect(result.error) };
    if (result.error) {
      console.error("nodebb import write failed:", result.error.name);
      return failure(state, job.status, "write_failed");
    }
    if (!result.done) break;
  }
  if (nodebb.piece > nodebb.pieces && !stash) state = { ...state, phase: "cleanup" };
  return { fromStatus: job.status, state: { ...state, failures: 0 }, lastError: null };
}

/** One tick of a NodeBB import. */
export async function nodebbTick(tick: NodebbTick): Promise<JobSave> {
  if (tick.job.status === "scanning") return scanTick(tick);
  if (tick.job.state.phase === "cleanup") return cleanupTick(tick.db, tick.job, tick.nowMs);
  return readTick(tick);
}
