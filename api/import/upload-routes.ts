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
// For `pnpm import:run` start also takes command: true and answers with a
// one-time key (upload-key.ts). chunk and done accept that key instead of a
// sign-in, and two routes accept nothing else:
//   POST /api/admin/import/upload/attach {fileBytes}   what the job is
//   POST /api/admin/import/upload/go                   start writing
//
// While pieces come in the job is 'scanning' (the browser does the scan);
// done moves it to 'scanned' with the plain estimate, and the owner presses
// go on the same page as for Discord.
import { requireAdmin, assertNotBanned } from "../core/auth.ts";
import { forumDb, type ForumDb } from "../core/forum-db.ts";
import { HttpError, json, rateLimit, readJson, readLimitedBody } from "../core/http.ts";
import { blobToUint8Array } from "../core/images.ts";
import type { ImportSource, MissingReason, ScanSummary } from "./bundle.ts";
import { searchIndexOn } from "./batch.ts";
import { databaseBytes, sizeAfter } from "./budget.ts";
import {
  gunzipCapped, IMAGE_SEQ_BASE, MAX_IMAGE_NUMBER, MAX_RECORDS_TEXT_BYTES, MAX_UPLOAD_PIECE_BYTES,
} from "./forums/upload-format.ts";
import { estimateImport } from "./jobs-estimate.ts";
import { oldSiteHost } from "./jobs-staged.ts";
import { hasActiveJob, isStagedSource, loadLatestJob, newRunnerState, type JobRow } from "./jobs-store.ts";
import { hasImportKey, jobForKey, newImportKey } from "./upload-key.ts";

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

async function owner(request: Request, env: Env): Promise<{ id: number; tokenHash: string }> {
  const session = await requireAdmin(request, env, true);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "import:" + session.user.id);
  return { id: Number(session.user.id), tokenHash: session.tokenHash };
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

export function readForumConsent(value: unknown): void {
  const c = value && typeof value === "object" ? value as Record<string, unknown> : {};
  if (c.ownerOfForum !== true || c.membersTold !== true) {
    throw fail(400, "consent_required", "tick both boxes first. they're what makes this ok to do.");
  }
}

/** The job pieces go to: the key's own, or the newest for a signed-in owner. */
async function uploadingJob(request: Request, env: Env, db: ForumDb): Promise<JobRow> {
  if (!hasImportKey(request)) await owner(request, env);
  const job = hasImportKey(request) ? await jobForKey(request, env) : await loadLatestJob(db);
  if (!job || job.status !== "scanning" || !isStagedSource(job.source)) {
    throw fail(409, "import_wrong_state", "there's no upload waiting for pieces. reload the page?");
  }
  return job;
}

async function start(request: Request, env: Env): Promise<Response> {
  const by = await owner(request, env);
  const body = await readJson(request);
  const source = readSource(body.source);
  const communityName = readName(body.communityName);
  const oldSiteUrl = readOldSite(body.oldSiteUrl);
  readForumConsent(body.consent);
  const db = forumDb(env);
  if (await hasActiveJob(db)) throw fail(409, "import_active", "an import is already going. finish or cancel it first.");
  const now = Math.floor(Date.now() / 1000);
  const fileBytes = sizeOf(body.fileBytes);
  const made = body.command === true ? await newImportKey(now, by.tokenHash) : null;
  const settings = { staged: true, oldSiteUrl, fileBytes: made ? 0 : fileBytes, createdBy: by.id, consentAt: now, ...made?.settings };
  const inserted = await db.prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, runner_json, created_at, updated_at) " +
      "VALUES (?, 'scanning', ?, ?, ?, ?, ?)",
  ).bind(source, communityName, JSON.stringify(settings), JSON.stringify(newRunnerState("")), now, now).run();
  return json({ ok: true, jobId: Number(inserted.meta.last_row_id), ...(made ? { key: made.key } : {}) }, 201, NO_STORE);
}

const sizeOf = (value: unknown): number => (Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : 0);

/** The command's hello: ties the job to the first file, so carrying on with
 *  another one can't mix two backups. */
async function attach(request: Request, env: Env): Promise<Response> {
  const job = await jobForKey(request, env);
  const fileBytes = sizeOf((await readJson(request)).fileBytes);
  if (!fileBytes) throw fail(400, "import_file", "that file looks empty.");
  const db = forumDb(env);
  const tied = await db.prepare(
    "UPDATE import_jobs SET settings_json = json_set(settings_json, '$.fileBytes', ?) " +
      "WHERE id = ? AND COALESCE(json_extract(settings_json, '$.fileBytes'), 0) IN (0, ?)",
  ).bind(fileBytes, job.id, fileBytes).run();
  if (Number(tied.meta?.changes) !== 1) throw fail(409, "import_other_file", "that's not the file this import started with. use the same one, or cancel on the import page.");
  return json({
    ok: true, jobId: job.id, status: job.status, source: job.source, communityName: job.communityName, oldSiteUrl: job.settings.oldSiteUrl,
  }, 200, NO_STORE);
}

/** The command's go. The key is spent here. */
async function keyGo(request: Request, env: Env): Promise<Response> {
  const job = await jobForKey(request, env);
  const moved = await forumDb(env).prepare(
    "UPDATE import_jobs SET status = 'importing', settings_json = json_remove(settings_json, '$.keyHash', '$.keyUntil', '$.keySession'), updated_at = ? " +
      "WHERE id = ? AND status = 'scanned'",
  ).bind(Math.floor(Date.now() / 1000), job.id).run();
  if (Number(moved.meta?.changes) !== 1) throw fail(409, "import_wrong_state", "the backup isn't all here yet. run the command again.");
  return json({ ok: true }, 200, NO_STORE);
}

function readSeq(url: URL): { seq: number; kind: "records" | "image" } {
  const kind = url.searchParams.get("kind");
  const seqText = url.searchParams.get("seq") ?? "";
  const seq = /^\d{1,10}$/.test(seqText) ? Number(seqText) : 0;
  if (kind === "records" && seq >= 1 && seq <= MAX_RECORD_PIECES) return { seq, kind };
  if (kind === "image" && seq > IMAGE_SEQ_BASE && seq <= IMAGE_SEQ_BASE + MAX_IMAGE_NUMBER) return { seq, kind };
  throw fail(400, "import_piece", "that piece number doesn't fit. reload the page and pick the file again.");
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Whether this piece is already stored (and the database's size). The same
 *  number with other content is refused: the file, or the sender, changed. */
async function alreadyStored(db: ForumDb, jobId: number, seq: number, bytes: Uint8Array): Promise<{ there: boolean; size: number | null }> {
  const found = await db.prepare("SELECT data FROM import_stage WHERE job_id = ? AND seq = ? LIMIT 1").bind(jobId, seq).all<{ data: unknown }>();
  const size = sizeAfter([found]);
  const row = found.results[0];
  if (!row) return { there: false, size };
  const stored = blobToUint8Array(row.data);
  if (sameBytes(stored, bytes)) return { there: true, size };
  // The page and the command may squeeze the same text differently.
  const [was, is] = await Promise.all([gunzipCapped(stored, MAX_RECORDS_TEXT_BYTES), gunzipCapped(bytes, MAX_RECORDS_TEXT_BYTES)]);
  if (was && is && sameBytes(was, is)) return { there: true, size };
  throw fail(409, "import_other_file", "this doesn't match what's already uploaded. use the same file, or cancel and start over.");
}

async function chunk(request: Request, env: Env, url: URL): Promise<Response> {
  const db = forumDb(env);
  const job = await uploadingJob(request, env, db);
  const { seq, kind } = readSeq(url);
  const bytes = await readLimitedBody(request, MAX_UPLOAD_PIECE_BYTES);
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw fail(400, "import_piece_format", "that piece didn't arrive as a gzip file. try again?");
  }
  const before = await alreadyStored(db, job.id, seq, bytes);
  if (before.there) return json({ ok: true, already: true }, 200, NO_STORE);
  // The database's own size, never a SUM over the pieces: that would read
  // every earlier piece's row again for each new one (5M free reads a day).
  const dbBytes = await databaseBytes(db, before.size);
  if ((dbBytes ?? 0) + bytes.length > MAX_UPLOAD_DATABASE_BYTES) {
    throw fail(413, "import_too_big", "this backup is too big for the free database. it won't fit, sorry :(");
  }
  // Only while the job still takes pieces: one that was slow to arrive can't
  // slip in after the owner has seen the counts, or after a cancel.
  const added = await db.prepare(
    "INSERT INTO import_stage (job_id, seq, kind, data) SELECT ?, ?, ?, ? " +
      "WHERE EXISTS (SELECT 1 FROM import_jobs WHERE id = ? AND status = 'scanning') ON CONFLICT(job_id, seq) DO NOTHING",
  ).bind(job.id, seq, kind, bytes, job.id).run();
  if (Number(added.meta?.changes) !== 1 && !(await alreadyStored(db, job.id, seq, bytes)).there) {
    throw fail(409, "import_wrong_state", "there's no upload waiting for pieces. reload the page?");
  }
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
  const db = forumDb(env);
  const job = await uploadingJob(request, env, db);
  const body = await readJson(request, 1024 * 1024);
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
  if (path === "/api/admin/import/upload/attach") return method === "POST" ? attach(request, env) : null;
  if (path === "/api/admin/import/upload/go") return method === "POST" ? keyGo(request, env) : null;
  return null;
}
