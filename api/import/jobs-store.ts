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

// The import job row (0140 + 0141): reading it, saving it, and the owner's
// Discord bot token sealed at rest. The token is sealed with the same
// AES-GCM box as 2FA seeds and parent emails (key from PASSWORD_PEPPER),
// bound to the job id so a sealed value can't be moved to another row.
// It never leaves this module except to talk to Discord, and it is wiped
// when the job is done or cancelled.
import type { ForumDb } from "../core/forum-db.ts";
import { openParentEmail, sealParentEmail } from "../core/parent-email-box.ts";
import type { ImportSource, ScanSummary } from "./bundle.ts";
import { readSettings } from "./budget.ts";
import type { ImportBatch, ImportCursor } from "./discord/import.ts";
import { newImportCursor } from "./discord/import.ts";
import type { OptOutPolicy } from "./discord/convert.ts";
import { newScanCursor, type ScanCursor } from "./discord/scan.ts";
import type { ImportCursor as NodebbImportCursor } from "./nodebb/import.ts";
import type { ScanCursor as NodebbScanCursor } from "./nodebb/scan.ts";

export type JobStatus = "scanning" | "scanned" | "importing" | "paused" | "done" | "failed" | "cancelled";
/** A job in one of these blocks a new one. */
export const ACTIVE_STATUSES: readonly JobStatus[] = ["scanning", "scanned", "importing", "paused"];
/** The runner only works on these. */
export const RUNNABLE_STATUSES: readonly JobStatus[] = ["scanning", "importing"];
export const LEASE_SECONDS = 120;
/** Sources whose bundle the owner's browser uploads (migration 0161). A job
 *  of one of these in 'scanning' is still uploading: the runner skips it. */
export const STAGED_SOURCES: readonly ImportSource[] = ["phpbb", "xenforo", "discourse", "mybb", "flarum"];
export const isStagedSource = (source: string): boolean => (STAGED_SOURCES as readonly string[]).includes(source);
/** Sources the cron reads by itself; the rest wait for the owner's upload. */
export const FETCHED_SOURCES: readonly ImportSource[] = ["discord", "nodebb"];
/** This many broken ticks in a row and the job fails. */
export const MAX_FAILURES = 5;
const TOKEN_BINDING = "import-bot-token:";

export interface JobSettings {
  readonly guildId: string;
  readonly gapHours: number;
  readonly optOutIds: readonly string[];
  /** Lower-cased Discord usernames / display names. */
  readonly optOutNames: readonly string[];
  readonly optOutPolicy: OptOutPolicy;
  /** The owner who started it (tags are made in their name). */
  readonly createdBy: number;
  readonly consentAt: number;
  /** Old forum address (uploaded backups): pictures are fetched from this
   *  host only. "" when not given. */
  readonly oldSiteUrl: string;
  /** Size of the backup file being uploaded, so carrying on with another
   *  file is refused instead of mixing two backups. 0 = not known. */
  readonly fileBytes: number;
  /** SHA-256 of the one-time key for `pnpm import:run` (upload-key.ts) and
   *  when it stops working. "" and 0 when the page does the upload. */
  readonly keyHash: string;
  readonly keyUntil: number;
  /** The sign-in (sessions.token_hash) the key was made with. */
  readonly keySession: string;
}

export type PendingStage = "places" | "members" | "posts" | "missing";

/** One reader batch not fully written yet (budget or request cap hit). */
export interface Pending {
  readonly batch: ImportBatch;
  readonly stage: PendingStage;
  readonly index: number;
}

/** Where the staged drain is: the records piece being read (0 = none yet)
 *  and how many of its lines are already handed to the writer. */
export interface StageCursor {
  readonly seq: number;
  readonly offset: number;
}

export interface RunnerCounts {
  readonly messages: number;
  readonly linksRewritten: number;
  readonly linksOriginal: number;
}

/** Where a NodeBB import is (jobs-nodebb.ts). Its topic list lives in
 *  import_stage, one piece per scan tick, numbered from 1. */
export interface NodebbState {
  readonly scan: NodebbScanCursor;
  readonly importCursor: NodebbImportCursor;
  /** Pieces written by the scan. */
  readonly pieces: number;
  /** The piece being imported. */
  readonly piece: number;
}

export interface RunnerState {
  readonly scan: ScanCursor;
  readonly summary: ScanSummary | null;
  readonly importCursor: ImportCursor;
  /** Only on a NodeBB import. */
  readonly nodebb?: NodebbState;
  readonly pending: Pending | null;
  readonly phase: "read" | "links" | "cleanup";
  readonly stage: StageCursor;
  readonly linksAfter: number;
  readonly counts: RunnerCounts;
  readonly waitingForBudget: boolean;
  readonly failures: number;
}

export interface JobRow {
  readonly id: number;
  readonly source: ImportSource;
  readonly status: JobStatus;
  readonly communityName: string;
  readonly settings: JobSettings;
  readonly state: RunnerState;
  readonly tokenSealed: string | null;
  readonly lastError: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly leaseUntil: number;
}

export function newRunnerState(guildId: string): RunnerState {
  return {
    scan: newScanCursor(guildId), summary: null, importCursor: newImportCursor(), pending: null, phase: "read", stage: { seq: 0, offset: 0 },
    linksAfter: 0, counts: { messages: 0, linksRewritten: 0, linksOriginal: 0 }, waitingForBudget: false, failures: 0,
  };
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

export function parseJobSettings(raw: unknown): JobSettings {
  const s = readSettings(raw);
  return {
    guildId: typeof s.guildId === "string" ? s.guildId : "",
    gapHours: typeof s.gapHours === "number" ? s.gapHours : 6,
    optOutIds: strings(s.optOutIds),
    optOutNames: strings(s.optOutNames),
    optOutPolicy: s.optOutPolicy === "skip" ? "skip" : "anonymise",
    createdBy: Number(s.createdBy) || 0,
    consentAt: Number(s.consentAt) || 0,
    oldSiteUrl: typeof s.oldSiteUrl === "string" ? s.oldSiteUrl : "",
    fileBytes: Number(s.fileBytes) || 0,
    keyHash: typeof s.keyHash === "string" ? s.keyHash : "",
    keyUntil: Number(s.keyUntil) || 0,
    keySession: typeof s.keySession === "string" ? s.keySession : "",
  };
}

function parseState(raw: unknown, guildId: string): RunnerState {
  const fresh = newRunnerState(guildId);
  if (typeof raw !== "string" || raw === "") return fresh;
  try {
    const parsed = JSON.parse(raw) as Partial<RunnerState> | null;
    if (!parsed || typeof parsed !== "object" || !parsed.scan || !parsed.importCursor) return fresh;
    return { ...fresh, ...parsed, counts: { ...fresh.counts, ...(parsed.counts ?? {}) }, stage: { ...fresh.stage, ...(parsed.stage ?? {}) } };
  } catch {
    return fresh;
  }
}

interface RawJob {
  id: number; source: string; status: string; community_name: string; settings_json: string; runner_json: string | null;
  bot_token_sealed: string | null; last_error: string | null; created_at: number; updated_at: number; lease_until: number;
}

const JOB_COLUMNS = "id, source, status, community_name, settings_json, runner_json, bot_token_sealed, last_error, created_at, updated_at, lease_until";

function toJob(row: RawJob | null): JobRow | null {
  if (!row) return null;
  const settings = parseJobSettings(row.settings_json);
  return {
    id: Number(row.id), source: String(row.source ?? "discord") as ImportSource, status: row.status as JobStatus, communityName: String(row.community_name ?? ""), settings,
    state: parseState(row.runner_json, settings.guildId), tokenSealed: row.bot_token_sealed ?? null,
    lastError: row.last_error ?? null, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    leaseUntil: Number(row.lease_until) || 0,
  };
}

const inList = (statuses: readonly JobStatus[]): string => statuses.map((s) => "'" + s + "'").join(", ");

/** The oldest job the runner should work on (not an upload still coming in). */
export async function loadRunnableJob(db: ForumDb): Promise<JobRow | null> {
  return toJob(await db.prepare(
    "SELECT " + JOB_COLUMNS + " FROM import_jobs WHERE status IN (" + inList(RUNNABLE_STATUSES) + ") " +
      "AND NOT (status = 'scanning' AND source NOT IN (" + FETCHED_SOURCES.map((s) => "'" + s + "'").join(", ") + ")) ORDER BY id LIMIT 1",
  ).first<RawJob>());
}

/** The newest job (what the owner's page shows). */
export async function loadLatestJob(db: ForumDb): Promise<JobRow | null> {
  return toJob(await db.prepare("SELECT " + JOB_COLUMNS + " FROM import_jobs ORDER BY id DESC LIMIT 1").first<RawJob>());
}

export async function hasActiveJob(db: ForumDb): Promise<boolean> {
  return Boolean(await db.prepare(
    "SELECT 1 AS hit FROM import_jobs WHERE status IN (" + inList(ACTIVE_STATUSES) + ") LIMIT 1",
  ).first());
}

export interface JobStart {
  readonly source: ImportSource;
  readonly communityName?: string;
  readonly settings: Readonly<Record<string, unknown>>;
  readonly state: RunnerState;
}

/** Starts a job, or answers null when another one is going. One statement, so
 *  two starts at the same moment can't both get in. */
export async function startJob(db: ForumDb, { source, communityName = "", settings, state }: JobStart): Promise<number | null> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, runner_json, created_at, updated_at) " +
      "SELECT ?, 'scanning', ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM import_jobs WHERE status IN (" + inList(ACTIVE_STATUSES) + ")) RETURNING id",
  ).bind(source, communityName, JSON.stringify(settings), JSON.stringify(state), now, now).first<{ id: number }>();
  return row ? Number(row.id) : null;
}

/** A lease that ran out without being let go: that tick was killed (too much
 *  CPU, say) before it could save. Counted, or it would be tried forever. */
export async function countKilledTick(db: ForumDb, job: JobRow): Promise<JobRow> {
  if (job.leaseUntil === 0) return job;
  const state = { ...job.state, failures: job.state.failures + 1 };
  await db.prepare("UPDATE import_jobs SET runner_json = json_set(runner_json, '$.failures', ?) WHERE id = ?").bind(state.failures, job.id).run();
  return { ...job, state };
}

/** Takes the job for one tick. False when another tick holds it. */
export async function takeLease(db: ForumDb, jobId: number, nowS: number): Promise<boolean> {
  const result = await db.prepare(
    "UPDATE import_jobs SET lease_until = ? WHERE id = ? AND lease_until < ?",
  ).bind(nowS + LEASE_SECONDS, jobId, nowS).run();
  return Number(result.meta?.changes) === 1;
}

export interface JobSave {
  readonly state: RunnerState;
  /** Only applied while the row still has `fromStatus` (the owner may
   *  have paused or cancelled during the tick). */
  readonly fromStatus: JobStatus;
  readonly status?: JobStatus;
  readonly lastError?: string | null;
  readonly communityName?: string;
}

/** Saves a tick's work and lets the lease go. A job that ends here, well or
 *  badly, has no use for its bot token any more, so that goes too. */
export async function saveJob(db: ForumDb, jobId: number, save: JobSave, nowS: number): Promise<void> {
  const status = save.status ?? save.fromStatus;
  const keepError = save.lastError === undefined ? 1 : 0;
  const ends = status === "done" || status === "failed" ? 1 : 0;
  await db.prepare(
    "UPDATE import_jobs SET runner_json = ?, status = CASE WHEN status = ? THEN ? ELSE status END, " +
      "last_error = CASE WHEN ? = 1 THEN last_error ELSE ? END, community_name = COALESCE(?, community_name), " +
      "bot_token_sealed = CASE WHEN ? = 1 AND status = ? THEN NULL ELSE bot_token_sealed END, lease_until = 0, updated_at = ? WHERE id = ?",
  ).bind(
    JSON.stringify(save.state), save.fromStatus, status, keepError, save.lastError ?? null,
    save.communityName === undefined ? null : save.communityName.slice(0, 200), ends, save.fromStatus, nowS, jobId,
  ).run();
}

/** A broken tick: try again next time, give up after a few in a row. */
export function failure(state: RunnerState, fromStatus: JobStatus, code: string): JobSave {
  const failures = state.failures + 1;
  return { fromStatus, state: { ...state, failures }, lastError: code, ...(failures >= MAX_FAILURES ? { status: "failed" as const } : {}) };
}

type PepperEnv = Pick<Env, "PASSWORD_PEPPER">;

export function sealBotToken(env: PepperEnv, jobId: number, token: string): Promise<string> {
  return sealParentEmail(env, TOKEN_BINDING + jobId, token);
}

export function openBotToken(env: PepperEnv, jobId: number, sealed: unknown): Promise<string | null> {
  return openParentEmail(env, TOKEN_BINDING + jobId, sealed);
}
