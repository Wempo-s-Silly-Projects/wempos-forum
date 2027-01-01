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

// The picture scanner's minute job (docs/image-scanner.md): goes through the
// pictures that were stored before the scanner was switched on, oldest first,
// one a minute. Pictures checked at upload are known by their hash and skipped.
//
// On the first of the month it starts over, for pictures without a clear answer
// and for clear ones last checked about three months ago: the provider's list
// keeps growing.
import { attachmentBytes } from "./attachment-media.js";
import { fetchAvatarBytes } from "./avatar-media.js";
import { sha256Hex } from "./core/crypto.js";
import { db, rows } from "./core/db.js";
import { askProvider, logNotReady, matchStatements, scannerOn, scannerReady, sendAlerts, verdictStatement } from "./core/image-scan.js";
import { hexPieces, joinedHexRows } from "./core/media-store.js";
import { worldSql } from "./core/poly-world.js";
import { packedPictureBytes } from "./packed/pictures.js";
import { hasPackedForums } from "./packed/store.js";
import { gifBytes } from "./gif-media.js";

// Without the index hint SQLite would walk every member.
const profilePictures = (source) => ({
  source,
  next: `SELECT id AS row_no, id AS ref, NULL AS hash, ${source}_mime AS mime, id AS uploader_id, NULL AS post_id, ${source}_version AS version FROM users ` +
    `INDEXED BY idx_users_scan_${source} WHERE id > ? AND ${source}_mime IS NOT NULL ORDER BY id LIMIT 1`,
  read: (env, row) => fetchAvatarBytes(env, Number(row.ref), source === "avatar" ? "approved" : "pending", row.version),
  kept: `SELECT 1 FROM users WHERE id = ? AND ${source}_data IS NOT NULL`,
});

const readD1 = (stored) => (env, { ref }) => joinedHexRows(db(env), hexPieces(stored), [ref]);

// Where pictures are kept: `next` finds the first row after a row number and
// `read` gets its bytes. `kept` says whether a picture without bytes should
// have some: then they are in R2 (docs/r2-migration.md), which can be away.
const PLACES = Object.freeze([
  {
    source: "attachment",
    next: `SELECT rowid AS row_no, id AS ref, hash, mime, created_by AS uploader_id, post_id FROM attachments WHERE rowid > ? AND ${worldSql("attachments")} = 0 ORDER BY rowid LIMIT 1`,
    read: async (env, { ref }) => await attachmentBytes(env, ref, "approved") ?? attachmentBytes(env, ref, "pending"),
    kept: "SELECT 1 FROM attachment_chunks WHERE attachment_id = ? LIMIT 1",
  },
  // Pictures of old posts that are still in a pack.
  {
    source: "packed",
    next: "SELECT rowid AS row_no, id AS ref, hash, mime, member_id AS uploader_id, post_id FROM packed_pictures WHERE rowid > ? AND id IS NOT NULL ORDER BY rowid LIMIT 1",
    read: (env, { ref }) => packedPictureBytes(env, ref),
    kept: "SELECT 1 FROM packed_picture_chunks WHERE picture_id = ? LIMIT 1",
  },
  {
    source: "gif",
    next: "SELECT rowid AS row_no, id AS ref, hash, mime, uploader_id, NULL AS post_id FROM gifs WHERE rowid > ? ORDER BY rowid LIMIT 1",
    read: (env, { ref }) => gifBytes(env, ref),
    kept: "SELECT 1 FROM gif_chunks WHERE gif_id = ? LIMIT 1",
  },
  {
    source: "emoji",
    next: "SELECT id AS row_no, id AS ref, hash, mime, uploader_id, NULL AS post_id FROM community_emoji WHERE id > ? ORDER BY id LIMIT 1",
    read: readD1("SELECT 0 AS seq, data FROM community_emoji WHERE id = ?"),
  },
  // Private messages are gone from the forum, but their pictures are still stored.
  {
    source: "dm",
    next: "SELECT rowid AS row_no, id AS ref, hash, mime, uploader_id, NULL AS post_id FROM dm_images WHERE rowid > ? ORDER BY rowid LIMIT 1",
    read: readD1("SELECT seq, data FROM dm_image_chunks WHERE image_id = ?"),
  },
  // Waiting ones first: an approved one moves to "avatar", which comes later.
  profilePictures("pending_avatar"),
  profilePictures("avatar"),
]);

// How many pictures one run may step over. Low on purpose: a run gets 50
// database queries on the free plan, and the other minute jobs need theirs.
const MAX_SKIPS = 3;
// A picture that stops the run this often, or gets no answer for an hour, is
// left as "unsure" so the ones behind it get their turn.
const MAX_TRIES = 3;
const MAX_NO_ANSWERS = 60;
// A bit under the shortest three months, so a picture checked right after one
// restart is due at the third one after it.
const CLEAR_FOR_SECONDS = 85 * 24 * 60 * 60;

const AT_THE_START = Object.freeze({ lastRow: 0, tries: 0, noAnswers: 0 });

const saveProgress = (database, source, { lastRow, tries, noAnswers }) =>
  database.prepare("INSERT OR REPLACE INTO image_scan_progress (source, last_row, tries, no_answers) VALUES (?, ?, ?, ?)")
    .bind(source, lastRow, tries, noAnswers);

async function loadProgress(database) {
  const saved = await rows(database.prepare("SELECT source, last_row, tries, no_answers FROM image_scan_progress"));
  return new Map(saved.map((row) => [row.source, { lastRow: Number(row.last_row), tries: Number(row.tries), noAnswers: Number(row.no_answers) }]));
}

const startOver = (database, now) => database.batch([
  database.prepare("DELETE FROM image_scan_progress"),
  database.prepare("DELETE FROM image_scans WHERE verdict = 'unsure' OR (verdict = 'clear' AND checked_at < ?)").bind(now - CLEAR_FOR_SECONDS),
]);

const isChecked = async (database, hash) => Boolean(hash) &&
  Boolean(await database.prepare("SELECT 1 FROM image_scans WHERE hash = ? AND verdict IN ('clear', 'unsure')").bind(hash).first());

/** Checks one stored picture: "skipped" (nothing to ask), "checked", or "wait" (no answer now, same picture next time). */
async function checkPicture(env, { source, read, kept }, row, progress, now) {
  const database = db(env);
  const done = saveProgress(database, source, { ...AT_THE_START, lastRow: Number(row.row_no) });
  const skip = async () => {
    await done.run();
    return "skipped";
  };
  if (await isChecked(database, row.hash)) return skip();
  if (progress.tries >= MAX_TRIES || progress.noAnswers >= MAX_NO_ANSWERS) {
    console.error("image scan: gave up on one stored picture until next month:", source);
    await database.batch([...(row.hash ? [verdictStatement(database, row.hash, "unsure", now)] : []), done]);
    return "checked";
  }
  // Counted before the work, so a picture that kills the run is noticed.
  await saveProgress(database, source, { ...progress, tries: progress.tries + 1 }).run();
  const waitForNextTime = async () => {
    await saveProgress(database, source, { ...progress, tries: 0, noAnswers: progress.noAnswers + 1 }).run();
    return "wait";
  };
  const bytes = await read(env, row);
  if (!bytes) return kept && await database.prepare(kept).bind(row.ref).first() ? waitForNextTime() : skip();
  const hash = await sha256Hex(bytes);
  if (hash !== row.hash && await isChecked(database, hash)) return skip();

  const picture = { bytes, mime: row.mime };
  const answer = await askProvider(env, picture, hash);
  if (answer.verdict === "down") return waitForNextTime();
  if (answer.verdict !== "match") {
    await database.batch([verdictStatement(database, hash, answer.verdict, now), done]);
    return "checked";
  }
  const origin = { source, ref: String(row.ref), uploaderId: row.uploader_id, postId: row.post_id };
  await database.batch([...matchStatements(env, picture, hash, origin, answer, now), done]);
  await sendAlerts(env);
  return "checked";
}

async function checkNextPicture(env, now) {
  const saved = await loadProgress(db(env));
  let skips = 0;
  for (const place of PLACES) {
    if (place.source === "packed" && !(await hasPackedForums(env))) continue;
    let progress = saved.get(place.source) ?? AT_THE_START;
    while (skips < MAX_SKIPS) {
      const row = await db(env).prepare(place.next).bind(progress.lastRow).first();
      if (!row) break;
      if (await checkPicture(env, place, row, progress, now) !== "skipped") return;
      skips += 1;
      progress = { ...AT_THE_START, lastRow: Number(row.row_no) };
    }
  }
}

/** Every minute. Does nothing, and asks the database nothing, while the scanner is off. */
export async function scanStoredPictures(env, at) {
  if (!scannerOn(env)) return;
  const onTheHour = at.getUTCMinutes() === 0;
  if (!scannerReady(env)) {
    if (onTheHour) logNotReady();
    return;
  }
  if (onTheHour) await sendAlerts(env);
  const now = Math.floor(at.getTime() / 1000);
  if (onTheHour && at.getUTCHours() === 0 && at.getUTCDate() === 1) await startOver(db(env), now);
  await checkNextPicture(env, now);
}
