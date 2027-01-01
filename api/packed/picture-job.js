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

// Brings the pictures of a packed forum in, a few a minute, once it is open.
//
// Every picture goes through readPicture (../import/write-posts.js), the same
// as in an import that writes ordinary posts: its size, its type, the files
// that were taken down, the scanner and the room in the database. Only what
// passed all of that gets an id, and nothing shows without one.
//
// It writes at most DAILY_PICTURE_ROWS rows on a UTC day, its own bookkeeping
// included. A picture that fits no more waits for the next day.
import { openLines } from "../../public/js/shared/thread-pack.js";
import { storeUploadInR2, attachmentKey } from "../attachment-media.js";
import { db } from "../core/db.js";
import { scannerOn } from "../core/image-scan.js";
import { CHUNK_BYTES, createAvatarVersion, imageChunks, imageDimensionsStatement } from "../core/images.js";
import { hexPieces, joinedHexRows, r2Only } from "../core/media-store.js";
import { isModuleOn } from "../core/modules.js";
import { ROLE_OWNER_DB, publicRole } from "../core/roles.js";
import { databaseBytes, mostDatabaseBytes, rowsWritten, sizeAfter } from "../import/budget.js";
import { MAX_FAILURES, runnableJob } from "../import/jobs.js";
import { MISSING_REASONS } from "../import/source.js";
import { oldForumPictures } from "../import/staged.js";
import { readPicture } from "../import/write-posts.js";
import { changeStatements } from "./changes.js";
import { movePicturesStatements } from "./pictures.js";
import { packedPost } from "./read.js";
import { bytesFromHex, forgetPackedForums } from "./store.js";

export const DAILY_PICTURE_ROWS = 20_000;
/** Two a minute use up the day's rows, and leave the minute's 50 queries room for the other jobs. */
const PICTURES_PER_TICK = 2;
/** Staff: hidden from some is no reason to leave a picture out. */
const SEES_ALL = Object.freeze({ role: publicRole(ROLE_OWNER_DB) });
/** What the biggest picture can cost, on a post that is awake, with every index. */
const MOST_ROWS = 80;
const ROWS_PER_PICTURE = 16;
const ROWS_PER_CHUNK = 3;
const ROWS_PER_VERDICT = 2;
const LEASE_SECONDS = 120;
const FILE_SQL = hexPieces("SELECT 0 AS seq, substr(data, ?, ?) AS data FROM packed_picture_files WHERE forum_id = ? AND seq = ?");

/** The forums with pictures still to come. */
export const PACKED_PICTURES_SQL = "FROM packed_picture_jobs j JOIN packed_forums f ON f.id = j.forum_id AND f.status = 'open' WHERE j.is_done = 0";

const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

async function nextJob(database, day) {
  const row = await database.prepare(
    "SELECT j.*, f.old_site, f.first_post, f.last_post, f.first_member, f.last_member, " +
      `(SELECT COALESCE(SUM(used), 0) FROM packed_picture_jobs WHERE day = ?) AS used_today ${PACKED_PICTURES_SQL} ORDER BY j.forum_id LIMIT 1`,
  ).bind(day).first();
  return row && {
    forumId: Number(row.forum_id), total: Number(row.total), next: Number(row.next_n), tries: Number(row.tries), leaseUntil: Number(row.lease_until),
    own: row.day === day ? Number(row.used) : 0, usedToday: Number(row.used_today), brought: Number(row.brought), missing: JSON.parse(row.missing_json),
    oldSiteUrl: row.old_site, posts: [Number(row.first_post), Number(row.last_post)], members: [Number(row.first_member), Number(row.last_member)],
  };
}

const isWithin = (id, [first, last]) => Number.isSafeInteger(id) && first <= id && id <= last;

/** One run of the job. */
class PictureRun {
  constructor(env, job, { nowMs, fetch }) {
    this.env = env;
    this.db = db(env);
    this.job = job;
    this.day = utcDay(nowMs);
    this.now = Math.floor(nowMs / 1000);
    this.written = 0;
    this.pack = null;
    this.firstOne = job.next;
    this.fromOldForum = oldForumPictures({ requests: { used: 0 }, job: { settings: { oldSiteUrl: job.oldSiteUrl } }, fetch });
  }

  hasRoom(rows) {
    return this.job.usedToday + this.written + rows <= DAILY_PICTURE_ROWS;
  }

  charge(results, estimate) {
    this.written += rowsWritten(results, estimate);
  }

  /** The job's row, moved past `next` - 1. It costs one row, counted here. */
  saveStatement(next, estimate) {
    const { forumId, own, brought, missing } = this.job;
    return this.db.prepare("UPDATE packed_picture_jobs SET next_n = ?, day = ?, used = ?, tries = 0, brought = ?, missing_json = ? WHERE forum_id = ?")
      .bind(next, this.day, own + this.written + estimate, brought, JSON.stringify(missing), forumId);
  }

  async lineOf(n) {
    if (!this.pack?.line(n)) {
      const row = await this.db.prepare("SELECT hex(data) AS data FROM packed_picture_sources WHERE forum_id = ? AND first_n <= ? ORDER BY first_n DESC LIMIT 1")
        .bind(this.job.forumId, n).first();
      this.pack = row && await openLines(bytesFromHex(row.data));
    }
    return this.pack?.line(n)?.value ?? null;
  }

  fromBackup([seq, start, length]) {
    return joinedHexRows(this.db, FILE_SQL, [start + 1, length, this.job.forumId, seq]);
  }

  /** Is the post or its author gone, so nobody wants the picture any more? Is the post awake? */
  async stateOf({ post, root, by }) {
    const state = await this.db.prepare(
      "SELECT EXISTS (SELECT 1 FROM packed_gone WHERE post_id IN (?1, ?2)) OR EXISTS (SELECT 1 FROM packed_erased WHERE member_id = ?3) AS gone, " +
        "EXISTS (SELECT 1 FROM posts WHERE id = ?1) AS awake, EXISTS (SELECT 1 FROM packed_gone) OR EXISTS (SELECT 1 FROM packed_erased) AS any",
    ).bind(post, root, by).first();
    const isAwake = Number(state.awake) === 1;
    // It may hang under something that went. Only its pack knows.
    const isUnder = Number(state.gone) !== 1 && !isAwake && Number(state.any) === 1 && !(await packedPost(this.env, post, SEES_ALL));
    return { isGone: Number(state.gone) === 1 || isUnder, isAwake };
  }

  /** { bytes, mime, hash, ... } of a picture that passed, { reason }, { isWaiting }, or {} when nobody wants it any more. */
  async check(line) {
    if (!line || !isWithin(line.post, this.job.posts) || !isWithin(line.by, this.job.members)) return { reason: "unsupported", isLost: true };
    const { isGone, isAwake } = await this.stateOf(line);
    if (isGone) return {};
    // It ended the run too often (too much CPU, say).
    if (this.job.tries >= MAX_FAILURES) return { reason: "unsupported" };
    if (line.left) return { reason: MISSING_REASONS.includes(line.left) ? line.left : "unsupported" };
    const context = {
      dbBytes: this.dbBytes, run: { env: this.env, batch: { bytes: 0 }, budget: { maxBytes: mostDatabaseBytes(this.env) } },
      // Only a web address may go to the network; staged pieces belong to another import.
      fetchImage: async (address) => (line.file ? this.fromBackup(line.file) : /^https?:\/\//i.test(address) ? this.fromOldForum(address) : null),
    };
    const result = await readPicture(context, { sourceId: line.source, url: String(line.url ?? ""), filename: line.name, size: line.size, contentType: line.type }, 0);
    if (result.missing) return { reason: result.missing[1] };
    // Staff took this file down. Here is no queue where it could wait for them.
    if (!result.isWaiting && await this.db.prepare("SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?").bind(result.hash).first()) return { reason: "unsupported" };
    return { ...result, isAwake };
  }

  /** Pictures of one post are shown in the order they came in, so each of a run gets a second of its own. */
  rowStatement(n, { post, root, by }, { id = null, mime = null, version = null, hash = null, reason = null }) {
    return this.db.prepare(
      "INSERT OR IGNORE INTO packed_pictures (post_id, n, member_id, id, mime, version, hash, created_at, reason) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 " +
        "WHERE NOT EXISTS (SELECT 1 FROM packed_gone WHERE post_id IN (?1, ?10)) AND NOT EXISTS (SELECT 1 FROM packed_erased WHERE member_id = ?3) " +
        // Shut out since it was checked.
        "AND NOT EXISTS (SELECT 1 FROM ncii_hashes WHERE hash = ?7) AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?7)",
    ).bind(post, n, by, id, mime, version, hash, this.now + n - this.firstOne, reason, root);
  }

  /** The statements that store a picture: the same places as an upload's (attachment-intake.js). */
  async storeStatements(n, line, picture) {
    const id = crypto.randomUUID();
    const inR2 = await storeUploadInR2(this.env, id, picture.bytes, picture.hash);
    if (inR2) this.written += 1; // the queue entry it makes first
    const chunks = inR2 && r2Only(this.env) ? [new Uint8Array(0)] : imageChunks(picture.bytes);
    return [
      this.rowStatement(n, line, { id, mime: picture.mime, version: createAvatarVersion(), hash: picture.hash }),
      ...chunks.map((bytes, seq) => this.db.prepare("INSERT INTO packed_picture_chunks (picture_id, seq, data) SELECT id, ?, ? FROM packed_pictures WHERE id = ?").bind(seq, bytes, id)),
      imageDimensionsStatement(this.db, picture.hash, picture),
      ...(inR2 ? [
        this.db.prepare("INSERT INTO r2_attachment_objects (attachment_id, size, sha256, stored_at) SELECT id, ?, ?, ? FROM packed_pictures WHERE id = ?")
          .bind(picture.bytes.length, picture.hash, this.now, id),
        // Its row is here, so the clean-up has nothing left to look after. It would only look in attachments.
        this.db.prepare("DELETE FROM r2_deletions WHERE key = ? AND EXISTS (SELECT 1 FROM r2_attachment_objects WHERE attachment_id = ?)").bind(attachmentKey(id), id),
      ] : []),
      // One that wakes this very moment keeps it here, which shows it just as well.
      ...(picture.isAwake ? movePicturesStatements(this.db, [line.post]) : []),
    ].filter(Boolean);
  }

  /** Deals with picture `job.next`. False when it has to wait. */
  async one() {
    const { job } = this;
    const n = job.next;
    const line = await this.lineOf(n);
    const picture = await this.check(line);
    if (picture.isWaiting) return false;
    const { reason, isLost } = picture;
    if (scannerOn(this.env)) this.written += ROWS_PER_VERDICT;
    const statements = picture.bytes ? await this.storeStatements(n, line, picture) : reason && !isLost ? [this.rowStatement(n, line, { reason })] : [];
    const estimate = picture.bytes ? ROWS_PER_PICTURE + Math.ceil(picture.bytes.length / CHUNK_BYTES) * ROWS_PER_CHUNK : statements.length * 3 + 1;
    this.job = {
      ...job, next: n + 1, tries: 0, brought: job.brought + (picture.bytes ? 1 : 0),
      missing: reason ? { ...job.missing, [reason]: (job.missing[reason] ?? 0) + 1 } : job.missing,
    };
    // Whoever keeps the finished page makes it again, with the picture on it.
    const fresh = statements.length ? await changeStatements(this.env, [{ kind: "fresh", ref: line.post, root: line.root }]) : [];
    const results = await this.db.batch([...statements, ...fresh, this.saveStatement(n + 1, estimate)]);
    this.charge(results, estimate);
    this.dbBytes = sizeAfter(results) || this.dbBytes;
    return true;
  }

  /** Every picture was tried: forgets where they came from, then the job is done. */
  async finish() {
    const { forumId } = this.job;
    const pieces = await this.db.prepare(
      "SELECT (SELECT COUNT(*) FROM packed_picture_sources WHERE forum_id = ?1) + (SELECT COUNT(*) FROM packed_picture_files WHERE forum_id = ?1) AS n",
    ).bind(forumId).first();
    if (!this.hasRoom(Number(pieces.n) + 2)) return; // tomorrow
    const forget = ["packed_picture_sources", "packed_picture_files"].map((table) => this.db.prepare(`DELETE FROM ${table} WHERE forum_id = ?`).bind(forumId));
    this.charge(await this.db.batch([...forget, this.db.prepare("UPDATE packed_picture_jobs SET is_done = 1 WHERE forum_id = ?").bind(forumId)]), Number(pieces.n) + 1);
  }
}

/** One step of the forum whose pictures are still coming, if there is one. `deps` is for tests: { fetch }. Answers { ran }. */
export async function runPackedPictureTick(env, nowMs = Date.now(), deps = {}) {
  const database = db(env);
  const now = Math.floor(nowMs / 1000);
  const job = await nextJob(database, utcDay(nowMs));
  if (!job || job.leaseUntil >= now) return { ran: false };
  // Switched off, or an ordinary import needs this minute's requests.
  if (!(await isModuleOn(env, "community-import")) || await runnableJob(database)) return { ran: false };
  // What this copy of the Worker remembers may be from before this forum opened.
  forgetPackedForums(env);
  const run = new PictureRun(env, job, { nowMs, fetch: deps.fetch ?? ((url, init) => fetch(url, init)) });
  if (!run.hasRoom(MOST_ROWS)) return { ran: false };
  const lease = await database.prepare("UPDATE packed_picture_jobs SET lease_until = ?, tries = tries + 1 WHERE forum_id = ? AND lease_until < ?")
    .bind(now + LEASE_SECONDS, job.forumId, now).run();
  if (!Number(lease.meta?.changes)) return { ran: false };
  run.charge([lease], 1);
  run.dbBytes = await databaseBytes(database, sizeAfter([lease]));
  let isWaiting = false;
  for (let n = 0; n < PICTURES_PER_TICK && !isWaiting && run.job.next <= run.job.total && run.hasRoom(MOST_ROWS); n += 1) isWaiting = !(await run.one());
  if (run.job.next > run.job.total) await run.finish();
  await database.prepare("UPDATE packed_picture_jobs SET lease_until = 0, tries = 0, is_waiting = ?, day = ?, used = ? WHERE forum_id = ?")
    .bind(isWaiting ? 1 : 0, run.day, run.job.own + run.written + 1, job.forumId).run();
  return { ran: true };
}
