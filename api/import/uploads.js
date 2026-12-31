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

// An old forum's backup coming in. The owner's browser (or `pnpm import:run`)
// reads the file and sends what it found in gzipped pieces; the file itself
// never gets here. The timer writes them later (staged.js), so the page can be
// closed once everything is up.
//
//   POST /api/admin/import/upload/start   { source, communityName, oldSiteUrl?, fileBytes?, command?,
//                                           consent: { ownerOfForum, membersTold } }
//   PUT  /api/admin/import/upload/chunk?seq=&kind=records|image    a piece
//   POST /api/admin/import/upload/done    { summary, pieces: { records, images } }
//
// With `command`, start answers with a one-time key (upload-key.js). chunk and
// done take that key instead of a sign-in, and these take nothing else:
//   POST /api/admin/import/upload/attach  { fileBytes }
//   POST /api/admin/import/upload/go
import { gunzipCapped, IMAGE_SEQ_BASE, MAX_IMAGE_NUMBER, MAX_RECORDS_TEXT_BYTES, MAX_UPLOAD_PIECE_BYTES } from "../../public/js/import-readers/upload-format.js";
import { db, nowSeconds, wroteRow } from "../core/db.js";
import { json, readJson, readLimitedBody } from "../core/http.js";
import { blobToUint8Array } from "../core/images.js";
import { routesFrom } from "../core/routes.js";
import { databaseBytes, sizeAfter } from "./budget.js";
import { estimateHere } from "./estimate.js";
import { isUploaded, latestJob, newState, startJob } from "./jobs.js";
import { startOwnerWrite } from "./owner.js";
import { NO_UPLOAD, refuse, refuseActive, refuseState, refuseSummary } from "./refusals.js";
import { oldSiteHost } from "./staged.js";
import { hasImportKey, jobForKey, newImportKey } from "./upload-key.js";

const MAX_NAME = 200;
const MAX_ADDRESS = 500;
const MAX_RECORD_PIECES = 100_000;
const MAX_PLACES = 5000;
const MAX_REASONS = 50;
const MAX_COUNT = 100_000_000;
const MAX_SUMMARY_BYTES = 1024 * 1024;
const SMALLEST_GZIP = 18;
/** So an upload can't fill the database before a single post is written. */
export const MAX_DATABASE_WHILE_UPLOADING = 300 * 1024 * 1024;

const trimmed = (value) => (typeof value === "string" ? value.trim() : "");
const sizeOf = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const objectOf = (value) => (value && typeof value === "object" ? value : {});

export function requireForumConsent(consent) {
  if (consent?.ownerOfForum !== true || consent.membersTold !== true) {
    refuse(400, "import_consent_required", "tick both boxes first. they're what makes this ok to do.");
  }
}

export function readStart(body, sources = null) {
  const { source, oldSiteUrl } = body;
  if (!(sources ? sources.includes(source) : isUploaded(source))) refuse(400, "import_source", "that kind of forum can't come over yet. pick one from the list.");
  const communityName = trimmed(body.communityName);
  if (!communityName || communityName.length > MAX_NAME) refuse(400, "import_name", "give your community a name (200 letters at most).");
  const address = trimmed(oldSiteUrl);
  if (![undefined, null, ""].includes(oldSiteUrl) && (address.length > MAX_ADDRESS || !oldSiteHost(address))) {
    refuse(400, "import_old_site", "the old forum's address has to be its real web address, starting with https:// or http://.");
  }
  requireForumConsent(body.consent);
  return { source, communityName, oldSiteUrl: address };
}

async function start(request, env) {
  const { user, tokenHash } = await startOwnerWrite(request, env);
  const body = await readJson(request);
  const { source, communityName, oldSiteUrl } = readStart(body);
  const made = body.command === true ? await newImportKey(tokenHash) : null;
  const settings = {
    staged: true, oldSiteUrl, fileBytes: made ? 0 : sizeOf(body.fileBytes), createdBy: Number(user.id), consentAt: nowSeconds(), ...made?.settings,
  };
  const jobId = await startJob(db(env), { source, communityName, settings, state: newState("") }) ?? refuseActive();
  return json({ ok: true, jobId, ...(made ? { key: made.key } : {}) }, 201);
}

/** The command's hello. The first file it names is the one: another can't be mixed in. */
async function attach(request, env) {
  const job = await jobForKey(request, env);
  const fileBytes = sizeOf((await readJson(request)).fileBytes);
  if (!fileBytes) refuse(400, "import_file", "that file looks empty.");
  const tied = await db(env).prepare(
    "UPDATE import_jobs SET settings_json = json_set(settings_json, '$.fileBytes', ?) " +
      "WHERE id = ? AND COALESCE(json_extract(settings_json, '$.fileBytes'), 0) IN (0, ?)",
  ).bind(fileBytes, job.id, fileBytes).run();
  if (!wroteRow(tied)) refuse(409, "import_other_file", "that's not the file this import started with. use the same one, or cancel on the import page.");
  const { id: jobId, status, source, communityName, settings: { oldSiteUrl } } = job;
  return json({ ok: true, jobId, status, source, communityName, oldSiteUrl });
}

/** The command's go. It uses up the key. */
async function goWithKey(request, env) {
  const job = await jobForKey(request, env);
  const moved = await db(env).prepare(
    "UPDATE import_jobs SET status = 'importing', settings_json = json_remove(settings_json, '$.keyHash', '$.keyUntil', '$.keySession'), updated_at = ? " +
      "WHERE id = ? AND status = 'scanned'",
  ).bind(nowSeconds(), job.id).run();
  if (!wroteRow(moved)) refuseState("the backup isn't all here yet. run the command again.");
  return json({ ok: true });
}

/** The job that is taking pieces: the key's own, or the newest one for a signed-in owner. */
async function uploadingJob(request, env) {
  const withKey = hasImportKey(request);
  if (!withKey) await startOwnerWrite(request, env);
  const job = withKey ? await jobForKey(request, env) : await latestJob(db(env));
  return job?.status === "scanning" && isUploaded(job.source) ? job : refuseState(NO_UPLOAD);
}

function readPiece(url) {
  const kind = url.searchParams.get("kind");
  const typed = url.searchParams.get("seq") ?? "";
  const seq = /^\d{1,10}$/.test(typed) ? Number(typed) : 0;
  const [first, last] = kind === "image" ? [IMAGE_SEQ_BASE + 1, IMAGE_SEQ_BASE + MAX_IMAGE_NUMBER] : [1, MAX_RECORD_PIECES];
  if (!["records", "image"].includes(kind) || seq < first || seq > last) {
    refuse(400, "import_piece", "that piece number doesn't fit. reload the page and pick the file again.");
  }
  return { seq, kind };
}

const isSame = (one, other) => one.length === other.length && one.every((byte, index) => byte === other[index]);

/** Is this piece here already? The same number with something else in it is refused. */
async function lookForPiece(database, jobId, seq, bytes) {
  const found = await database.prepare("SELECT data FROM import_stage WHERE job_id = ? AND seq = ? LIMIT 1").bind(jobId, seq).all();
  const size = sizeAfter([found]);
  const [row] = found.results;
  if (!row) return { isHere: false, size };
  const stored = blobToUint8Array(row.data);
  if (isSame(stored, bytes)) return { isHere: true, size };
  // The page and the command may squeeze the same text differently.
  const [was, is] = await Promise.all([stored, bytes].map((data) => gunzipCapped(data, MAX_RECORDS_TEXT_BYTES)));
  if (was && is && isSame(was, is)) return { isHere: true, size };
  return refuse(409, "import_other_file", "this doesn't match what's already uploaded. use the same file, or cancel and start over.");
}

async function takePiece(request, env) {
  const database = db(env);
  const job = await uploadingJob(request, env);
  const { seq, kind } = readPiece(new URL(request.url));
  const bytes = await readLimitedBody(request, MAX_UPLOAD_PIECE_BYTES);
  if (bytes.length < SMALLEST_GZIP || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    refuse(400, "import_piece_format", "that piece didn't arrive as a gzip file. try again?");
  }
  const { isHere, size } = await lookForPiece(database, job.id, seq, bytes);
  if (isHere) return json({ ok: true, already: true });
  // The database says how big it is. Adding up the pieces would read all of
  // them again for every new one.
  if ((await databaseBytes(database, size) ?? 0) + bytes.length > MAX_DATABASE_WHILE_UPLOADING) {
    refuse(413, "import_too_big", "this backup is too big for the free database. it won't fit, sorry :(");
  }
  // Only while the job still takes them: a slow piece can't slip in after the
  // owner saw the counts, or after a cancel.
  const added = await database.prepare(
    "INSERT INTO import_stage (job_id, seq, kind, data) SELECT ?, ?, ?, ? " +
      "WHERE EXISTS (SELECT 1 FROM import_jobs WHERE id = ? AND status = 'scanning') ON CONFLICT(job_id, seq) DO NOTHING",
  ).bind(job.id, seq, kind, bytes, job.id).run();
  if (!wroteRow(added) && !(await lookForPiece(database, job.id, seq, bytes)).isHere) refuseState(NO_UPLOAD);
  return json({ ok: true }, 201);
}

const countOf = (value) => (Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT ? value : refuseSummary());

/** The counts the browser made, checked field by field. */
export function readSummary(sent, { source, communityName }) {
  if (!Array.isArray(sent?.places) || sent.places.length > MAX_PLACES) refuseSummary();
  const label = (value) => String(value ?? "").slice(0, MAX_NAME);
  const totals = ({ posts, imageBytes, images }) => ({ posts: countOf(posts), imageBytes: countOf(imageBytes), images: countOf(images) });
  return {
    source, communityName, ...totals(sent), members: countOf(sent.members),
    places: sent.places.map(objectOf).map((place) => ({ sourceId: label(place.sourceId), name: label(place.name), ...totals(place) })),
    missing: Object.fromEntries(Object.entries(objectOf(sent.missing)).slice(0, MAX_REASONS).map(([reason, count]) => [reason.slice(0, 40), countOf(count)])),
  };
}

async function finish(request, env) {
  const database = db(env);
  const job = await uploadingJob(request, env);
  const body = await readJson(request, MAX_SUMMARY_BYTES);
  const summary = readSummary(body.summary, job);
  const { records, images } = objectOf(body.pieces);
  const wanted = [countOf(records), countOf(images)];
  const here = await database.prepare(
    "SELECT COALESCE(SUM(kind = 'records'), 0) AS records, COALESCE(SUM(kind = 'image'), 0) AS images FROM import_stage WHERE job_id = ?",
  ).bind(job.id).first();
  if (Number(here.records) !== wanted[0] || Number(here.images) !== wanted[1]) {
    refuse(409, "import_pieces_missing", "some pieces didn't arrive. keep this page open and try again.");
  }
  const moved = await database.prepare("UPDATE import_jobs SET status = 'scanned', runner_json = ?, updated_at = ? WHERE id = ? AND status = 'scanning'")
    .bind(JSON.stringify({ ...job.state, summary }), nowSeconds(), job.id).run();
  if (!wroteRow(moved)) refuseState(NO_UPLOAD);
  return json({ ok: true, jobId: job.id, estimate: await estimateHere(env, database, summary) });
}

export const handleImportUploadRoutes = routesFrom([
  { path: /^\/api\/admin\/import\/upload\/start$/, POST: start },
  { path: /^\/api\/admin\/import\/upload\/chunk$/, PUT: takePiece },
  { path: /^\/api\/admin\/import\/upload\/done$/, POST: finish },
  { path: /^\/api\/admin\/import\/upload\/attach$/, POST: attach },
  { path: /^\/api\/admin\/import\/upload\/go$/, POST: goWithKey },
]);
