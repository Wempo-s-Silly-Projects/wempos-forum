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

// Owner-only routes for an old-forum backup (phpBB, XenForo, Discourse,
// MyBB, Flarum).
// The owner's browser runs the reader on the file and sends the converted
// bundle in gzip pieces (format: api/import/forums/upload-format.ts); the
// raw dump never comes here. The cron drains the pieces later
// (jobs-staged.ts), so the browser can be closed once the upload is done.
//
//   POST /api/admin/import/upload/start  {source, communityName, oldSiteUrl?,
//                                         fileBytes?,
//                                         consent: {ownerOfForum, membersTold}}
//   PUT  /api/admin/import/upload/chunk?seq=N&kind=records|image   gzip bytes
//   POST /api/admin/import/upload/done   {summary, pieces: {records, images}}
//
// While pieces come in the job is 'scanning' (the browser does the scan);
// done moves it to 'scanned' with the plain estimate, and the owner presses
// go on the same page as for Discord.
import { requireAdmin, assertNotBanned } from "../core/auth.ts";
import { forumDb, type ForumDb } from "../core/forum-db.ts";
import { HttpError, json, rateLimit, readJson, readLimitedBody } from "../core/http.ts";
import type { ImportSource, MissingReason, ScanSummary } from "./bundle.ts";
import { searchIndexOn } from "./batch.ts";
import { databaseBytes, sizeAfter } from "./budget.ts";
import {
  IMAGE_SEQ_BASE, MAX_IMAGE_NUMBER, MAX_UPLOAD_PIECE_BYTES,
} from "./forums/upload-format.ts";
import { estimateImport } from "./jobs-estimate.ts";
import { oldSiteHost } from "./jobs-staged.ts";
import { hasActiveJob, isStagedSource, loadLatestJob, newRunnerState, type JobRow } from "./jobs-store.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const NAME_MAX = 200;
const URL_MAX = 500;
const MAX_RECORD_PIECES = 100_000;
const MAX_PLACES = 5000;
const COUNT_MAX = 100_000_000;
/** How big the database may get while pieces come in, so an upload can't
 *  fill it before a single post is written. */
export const MAX_UPLOAD_DATABASE_BYTES = 300 * 1024 * 1024;

const fail = (status: number, code: string, message: string): HttpError =>
  new HttpError(status, message, {}, { error: message, code });

async function owner(request: Request, env: Env): Promise<number> {
  const session = await requireAdmin(request, env, true);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "import:" + session.user.id);
  return Number(session.user.id);
}

function readSource(value: unknown): ImportSource {
  if (typeof value === "string" && isStagedSource(value)) return value as ImportSource;
  throw fail(400, "import_source", "pick where your community is now: phpBB, XenForo, Discourse, MyBB or Flarum.");
}

function readName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > NAME_MAX) throw fail(400, "import_name", "give your community a name (200 letters at most).");
  return name;
}

function readOldSite(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  const url = typeof value === "string" ? value.trim() : "";
  if (url.length > URL_MAX || !oldSiteHost(url)) {
    throw fail(400, "import_old_site", "the old forum's address has to be its real web address, starting with https:// or http://.");
  }
  return url;
}

function readConsent(value: unknown): void {
  const c = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (c.ownerOfForum !== true || c.membersTold !== true) {
    throw fail(400, "consent_required", "tick both boxes first. they're what makes this ok to do.");
  }
}

async function uploadingJob(db: ForumDb): Promise<JobRow> {
  const job = await loadLatestJob(db);
  if (!job || job.status !== "scanning" || !isStagedSource(job.source)) {
    throw fail(409, "import_wrong_state", "there's no upload waiting for pieces. reload the page?");
  }
  return job;
}

async function start(request: Request, env: Env): Promise<Response> {
  const ownerId = await owner(request, env);
  const body = await readJson(request);
  const source = readSource(body.source);
  const communityName = readName(body.communityName);
  const oldSiteUrl = readOldSite(body.oldSiteUrl);
  readConsent(body.consent);
  const db = forumDb(env);
  if (await hasActiveJob(db)) throw fail(409, "import_active", "an import is already going. finish or cancel it first.");
  const now = Math.floor(Date.now() / 1000);
  const fileBytes = Number.isSafeInteger(body.fileBytes) && Number(body.fileBytes) > 0 ? Number(body.fileBytes) : 0;
  const settings = { staged: true, oldSiteUrl, fileBytes, createdBy: ownerId, consentAt: now };
  const inserted = await db.prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, runner_json, created_at, updated_at) " +
      "VALUES (?, 'scanning', ?, ?, ?, ?, ?)",
  ).bind(source, communityName, JSON.stringify(settings), JSON.stringify(newRunnerState("")), now, now).run();
  return json({ ok: true, jobId: Number(inserted.meta.last_row_id) }, 201, NO_STORE);
}

function readSeq(url: URL): { seq: number; kind: "records" | "image" } {
  const kind = url.searchParams.get("kind");
  const seqText = url.searchParams.get("seq") ?? "";
  const seq = /^\d{1,10}$/.test(seqText) ? Number(seqText) : 0;
  if (kind === "records" && seq >= 1 && seq <= MAX_RECORD_PIECES) return { seq, kind };
  if (kind === "image" && seq > IMAGE_SEQ_BASE && seq <= IMAGE_SEQ_BASE + MAX_IMAGE_NUMBER) return { seq, kind };
  throw fail(400, "import_piece", "that piece number doesn't fit. reload the page and pick the file again.");
}

async function chunk(request: Request, env: Env, url: URL): Promise<Response> {
  await owner(request, env);
  const { seq, kind } = readSeq(url);
  const db = forumDb(env);
  const job = await uploadingJob(db);
  const bytes = await readLimitedBody(request, MAX_UPLOAD_PIECE_BYTES);
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw fail(400, "import_piece_format", "that piece didn't arrive as a gzip file. try again?");
  }
  const there = await db.prepare("SELECT 1 AS hit FROM import_stage WHERE job_id = ? AND seq = ? LIMIT 1")
    .bind(job.id, seq).all<{ hit: number }>();
  if (there.results.length > 0) return json({ ok: true, already: true }, 200, NO_STORE);
  // The database's own size, never a SUM over the pieces: that would read
  // every earlier piece's row again for each new one (5M free reads a day).
  const dbBytes = await databaseBytes(db, sizeAfter([there]));
  if ((dbBytes ?? 0) + bytes.length > MAX_UPLOAD_DATABASE_BYTES) {
    throw fail(413, "import_too_big", "this backup is too big for the free database. it won't fit, sorry :(");
  }
  await db.prepare(
    "INSERT INTO import_stage (job_id, seq, kind, data) VALUES (?, ?, ?, ?) ON CONFLICT(job_id, seq) DO NOTHING",
  ).bind(job.id, seq, kind, bytes).run();
  return json({ ok: true }, 201, NO_STORE);
}

const count = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number.NaN;
  if (!Number.isSafeInteger(n) || n < 0 || n > COUNT_MAX) throw fail(400, "import_summary", "the counts from your browser didn't make sense. try again?");
  return n;
};

/** The browser's dry-run counts, reshaped and checked. */
export function readSummary(value: unknown, source: ImportSource, communityName: string): ScanSummary {
  const s = value && typeof value === "object" ? value as Record<string, unknown> : null;
  if (!s || !Array.isArray(s.places) || s.places.length > MAX_PLACES) {
    throw fail(400, "import_summary", "the counts from your browser didn't make sense. try again?");
  }
  const places = s.places.map((raw: unknown) => {
    const p = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return {
      sourceId: String(p.sourceId ?? "").slice(0, NAME_MAX), name: String(p.name ?? "").slice(0, NAME_MAX),
      posts: count(p.posts), imageBytes: count(p.imageBytes), images: count(p.images),
    };
  });
  const missingRaw = s.missing && typeof s.missing === "object" ? s.missing as Record<string, unknown> : {};
  const missing = {} as Record<MissingReason, number>;
  for (const [reason, n] of Object.entries(missingRaw).slice(0, 50)) missing[reason.slice(0, 40) as MissingReason] = count(n);
  return {
    source, communityName, places, members: count(s.members), posts: count(s.posts), images: count(s.images),
    imageBytes: count(s.imageBytes), missing,
  };
}

async function done(request: Request, env: Env): Promise<Response> {
  await owner(request, env);
  const body = await readJson(request, 1024 * 1024);
  const db = forumDb(env);
  const job = await uploadingJob(db);
  const summary = readSummary(body.summary, job.source, job.communityName);
  const pieces = body.pieces && typeof body.pieces === "object" ? body.pieces as Record<string, unknown> : {};
  const want = { records: count(pieces.records), images: count(pieces.images) };
  const got = await db.prepare(
    "SELECT SUM(CASE WHEN kind = 'records' THEN 1 ELSE 0 END) AS records, SUM(CASE WHEN kind = 'image' THEN 1 ELSE 0 END) AS images " +
      "FROM import_stage WHERE job_id = ?",
  ).bind(job.id).first<{ records: unknown; images: unknown }>();
  if (Number(got?.records ?? 0) !== want.records || Number(got?.images ?? 0) !== want.images) {
    throw fail(409, "import_pieces_missing", "some pieces didn't arrive. keep this page open and try again.");
  }
  const state = { ...job.state, summary };
  const now = Math.floor(Date.now() / 1000);
  const moved = await db.prepare(
    "UPDATE import_jobs SET status = 'scanned', runner_json = ?, updated_at = ? WHERE id = ? AND status = 'scanning'",
  ).bind(JSON.stringify(state), now, job.id).run();
  if (Number(moved.meta?.changes) !== 1) throw fail(409, "import_wrong_state", "there's no upload waiting for pieces. reload the page?");
  const estimate = estimateImport(summary, {
    searchOn: await searchIndexOn(env), dbBytes: await databaseBytes(db),
  });
  return json({ ok: true, jobId: job.id, estimate }, 200, NO_STORE);
}

export async function handleUploadRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path === "/api/admin/import/upload/start") return method === "POST" ? start(request, env) : null;
  if (path === "/api/admin/import/upload/chunk") return method === "PUT" ? chunk(request, env, url) : null;
  if (path === "/api/admin/import/upload/done") return method === "POST" ? done(request, env) : null;
  return null;
}
