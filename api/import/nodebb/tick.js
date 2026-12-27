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

// The timer's side of a NodeBB import. There is no backup file and no token:
// the forum is read as a visitor sees it.
//   scanning   reads boards, and keeps the topics found as a piece in
//              import_stage: gzipped JSON, { units, missing }
//   importing  reads the topics of one piece after another
//   cleanup    deletes the pieces (staged.js), then it is done
import { gunzipCapped, gzipBytes } from "../../../public/js/import-readers/upload-format.js";
import { chargeBudget, loadBudget, worthStarting } from "../budget.js";
import { waitForTomorrow, writeTick } from "../drain.js";
import { handOver, readResult } from "../hand-over.js";
import { cleanUpTick, pieceData } from "../staged.js";
import { effectOfRefusal, nodebbClient } from "./client.js";
import { newImportCursor, readTopics } from "./posts.js";
import { newScanCursor, scanNodebb } from "./scan.js";

const SCAN_PAGES = 20; // about 20 topics each
/** Turning posts into markup is the slow part. This still reads more in a day than may be written. */
const TOPIC_PAGES = 10;
const MAX_PIECE_BYTES = 8 * 1024 * 1024;

export const newNodebbState = (address) => ({ scan: newScanCursor(address), importCursor: newImportCursor(), pieces: 0, piece: 1 });
const nodebbOf = ({ state, settings }) => state.nodebb ?? newNodebbState(settings.oldSiteUrl);

/** The same number again replaces it: that tick died before it could save. A cancelled job gets nothing. */
async function savePiece({ db, job }, seq, found) {
  const data = await gzipBytes(new TextEncoder().encode(JSON.stringify(found)));
  await db.prepare(
    "INSERT OR REPLACE INTO import_stage (job_id, seq, kind, data) SELECT id, ?, 'records', ? FROM import_jobs WHERE id = ? AND status IN ('scanning', 'paused')",
  ).bind(seq, data, job.id).run();
}

async function loadPiece({ db, job }, seq) {
  const data = await pieceData(db, job.id, seq, "records");
  const bytes = data && await gunzipCapped(data, MAX_PIECE_BYTES);
  // Never skipped quietly: its topics would be neither here nor listed.
  if (!bytes) throw new Error(`topic piece ${seq} is missing`);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function scanTick(tick) {
  const { db, job, nowMs } = tick;
  const budget = await loadBudget(db, job.id, nowMs);
  if (!worthStarting(budget, 1)) return waitForTomorrow(job.state);
  const before = nodebbOf(job);
  const { cursor, found, summary, error } = await scanNodebb(nodebbClient(tick, SCAN_PAGES), before.scan);
  let { pieces } = before;
  if (found.units.length || found.missing.length) {
    pieces += 1;
    await savePiece(tick, pieces, found);
    await chargeBudget(db, budget, 1, { phase: "scan", seq: pieces }, Math.floor(nowMs / 1000));
  }
  const state = { ...job.state, nodebb: { ...before, scan: cursor, pieces }, summary, waitingForBudget: false, failures: 0 };
  if (error) return { state, ...effectOfRefusal(error) };
  return cursor.phase === "done" ? { state, status: "scanned", error: null, communityName: summary.communityName } : { state, error: null };
}

const readTick = (tick) => writeTick(tick, async (before) => {
  const client = nodebbClient(tick, TOPIC_PAGES);
  const hand = handOver(tick);
  let nodebb = nodebbOf(tick.job);
  let { messages } = before.counts;
  let error;
  let isWaiting = false;
  while (nodebb.piece <= nodebb.pieces && !isWaiting && !tick.stopped) {
    const { units, missing } = await loadPiece(tick, nodebb.piece);
    // The boards go in once, with the first piece.
    const places = nodebb.piece === 1 ? (batch) => batch : (batch) => ({ ...batch, places: [] });
    const result = await readTopics(client, { ...nodebb.scan.plan, units, placeMissing: missing }, nodebb.importCursor, (batch) => hand.over(places(batch)));
    messages += result.read;
    error = result.error;
    isWaiting = !result.cursor.done;
    nodebb = isWaiting ? { ...nodebb, importCursor: result.cursor } : { ...nodebb, piece: nodebb.piece + 1, importCursor: newImportCursor() };
  }
  const state = { ...before, nodebb, pending: hand.left, waitingForBudget: tick.budgetHit, counts: { ...before.counts, messages } };
  return readResult(state, error, effectOfRefusal, nodebb.piece > nodebb.pieces && !hand.left ? "cleanup" : before.phase);
});

/** One tick of a NodeBB import. */
export function nodebbTick(tick) {
  if (tick.job.status === "scanning") return scanTick(tick);
  return tick.job.state.phase === "cleanup" ? cleanUpTick(tick) : readTick(tick);
}
