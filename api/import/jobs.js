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

// The import_jobs row (0140, 0141): reading it, taking it for one tick, and
// saving what the tick did.
//
//   scanning  -> scanned    reading the source (or: the owner's upload is
//                           coming in); then it waits for the owner's go
//   importing -> done       writing, inside the daily row budget
//   paused                  the source refused us, or the owner pressed pause
//   failed                  five broken ticks in a row
//   cancelled               the owner stopped it
//
// runner_json is where the work is: { scan, summary, importCursor, nodebb,
// pending, phase, stage, linksAfter, counts, waitingForBudget, waitingForScanner,
// failures }.
// Running imports carry over from older versions, so its shape stays.
import { nowSeconds, parsedRow, wroteRow } from "../core/db.js";
import { newImportCursor } from "./discord/posts.js";
import { newScanCursor } from "./discord/scan.js";

const LEASE_SECONDS = 120;
export const MAX_FAILURES = 5;
/** The owner's browser reads these and uploads what it found (upload.js). */
const UPLOADED_SOURCES = ["phpbb", "xenforo", "discourse", "mybb", "flarum"];
export const isUploaded = (source) => UPLOADED_SOURCES.includes(source);

const COLUMNS = "id, source, status, community_name, settings_json, runner_json, bot_token_sealed, last_error, created_at, updated_at, lease_until";

const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
const string = (value) => (typeof value === "string" ? value : "");

function settingsOf(json) {
  const raw = parsedRow(json);
  return {
    guildId: string(raw.guildId),
    gapHours: typeof raw.gapHours === "number" ? raw.gapHours : 6,
    optOutIds: strings(raw.optOutIds),
    optOutNames: strings(raw.optOutNames), // lower case
    optOutPolicy: raw.optOutPolicy === "skip" ? "skip" : "anonymise",
    createdBy: Number(raw.createdBy) || 0,
    consentAt: Number(raw.consentAt) || 0,
    oldSiteUrl: string(raw.oldSiteUrl), // pictures come from this host only
    fileBytes: Number(raw.fileBytes) || 0, // so an upload can't go on with another file
    keyHash: string(raw.keyHash), // the one-time key of `pnpm import:run` (upload-key.js)
    keyUntil: Number(raw.keyUntil) || 0,
    keySession: string(raw.keySession),
  };
}

export const newState = (guildId) => ({
  scan: newScanCursor(guildId), summary: null, importCursor: newImportCursor(), pending: null, phase: "read", stage: { seq: 0, offset: 0 },
  linksAfter: 0, counts: { messages: 0, linksRewritten: 0, linksOriginal: 0 }, waitingForBudget: false, waitingForScanner: false, failures: 0,
});

function stateOf(json, guildId) {
  const fresh = newState(guildId);
  const saved = parsedRow(json);
  if (!saved.scan || !saved.importCursor) return fresh;
  return { ...fresh, ...saved, counts: { ...fresh.counts, ...saved.counts }, stage: { ...fresh.stage, ...saved.stage } };
}

function jobOf(row) {
  if (!row) return null;
  const settings = settingsOf(row.settings_json);
  return {
    id: Number(row.id), source: row.source, status: row.status, communityName: row.community_name ?? "", settings,
    state: stateOf(row.runner_json, settings.guildId), tokenSealed: row.bot_token_sealed ?? null, lastError: row.last_error ?? null,
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), leaseUntil: Number(row.lease_until) || 0,
  };
}

/** The jobs with work for the timer. An upload still coming in has none. */
export const RUNNABLE_JOBS_SQL =
  "FROM import_jobs WHERE status IN ('scanning', 'importing') AND NOT (status = 'scanning' AND source NOT IN ('discord', 'nodebb'))";

/** The oldest job with work for the timer. */
export const runnableJob = async (database) => jobOf(await database.prepare(
  `SELECT ${COLUMNS} ${RUNNABLE_JOBS_SQL} ORDER BY id LIMIT 1`,
).first());

/** The newest job: the one the owner's page is about. */
export const latestJob = async (database) => jobOf(await database.prepare(`SELECT ${COLUMNS} FROM import_jobs ORDER BY id DESC LIMIT 1`).first());

const ACTIVE = "SELECT 1 FROM import_jobs WHERE status IN ('scanning', 'scanned', 'importing', 'paused')";

/** Is one going? Then no other may start. */
export const hasActiveJob = async (database) => Boolean(await database.prepare(`${ACTIVE} LIMIT 1`).first());

/** Starts a job, or answers null while another one is going. One statement, so two starts at once can't both get in. */
export async function startJob(database, { source, communityName = "", settings, state }, now = nowSeconds()) {
  const row = await database.prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, runner_json, created_at, updated_at) " +
      `SELECT ?, 'scanning', ?, ?, ?, ?, ? WHERE NOT EXISTS (${ACTIVE}) RETURNING id`,
  ).bind(source, communityName, JSON.stringify(settings), JSON.stringify(state), now, now).first();
  return row ? Number(row.id) : null;
}

/** Takes the job for this tick. False while another tick has it. */
export const takeLease = async (database, jobId, now) => wroteRow(await database.prepare(
  "UPDATE import_jobs SET lease_until = ? WHERE id = ? AND lease_until < ?",
).bind(now + LEASE_SECONDS, jobId, now).run());

/**
 * A lease that was never given back: that tick was killed before it could save
 * (too much CPU, say). It counts as a failure, or it would be tried forever.
 */
export async function countKilledTick(database, job) {
  if (!job.leaseUntil) return job;
  const failures = job.state.failures + 1;
  await database.prepare("UPDATE import_jobs SET runner_json = json_set(runner_json, '$.failures', ?) WHERE id = ?").bind(failures, job.id).run();
  return { ...job, state: { ...job.state, failures } };
}

/**
 * Saves a tick and gives the job back. A new `status` only lands while the job
 * still has the one it started with: the owner may have paused it meanwhile.
 * `error` left out keeps the last one, null clears it. A job that ends, well or
 * badly, forgets its bot token.
 */
export async function saveJob(database, job, { state, status = job.status, error, communityName }, now = nowSeconds()) {
  await database.prepare(
    "UPDATE import_jobs SET runner_json = ?, status = CASE WHEN status = ? THEN ? ELSE status END, " +
      "last_error = CASE WHEN ? THEN last_error ELSE ? END, community_name = COALESCE(?, community_name), " +
      "bot_token_sealed = CASE WHEN ? AND status = ? THEN NULL ELSE bot_token_sealed END, lease_until = 0, updated_at = ? WHERE id = ?",
  ).bind(
    JSON.stringify(state), job.status, status, error === undefined ? 1 : 0, error ?? null,
    communityName?.slice(0, 200) ?? null, ["done", "failed"].includes(status) ? 1 : 0, job.status, now, job.id,
  ).run();
}

/** A broken tick: tried again next minute, given up after a few in a row. */
export function broken(state, error) {
  const failures = state.failures + 1;
  return { state: { ...state, failures }, error, ...(failures >= MAX_FAILURES ? { status: "failed" } : {}) };
}
