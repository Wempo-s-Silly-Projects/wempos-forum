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

// The picture scanner's background job (docs/image-scanner.md): walks through
// the pictures that were already stored when the scanner was switched on, one
// per minute, oldest row first. A match is copied to the locked evidence
// table and taken off the forum in the same batch. Pictures already checked
// at upload are recognised by their hash and skipped. On the first of the
// month it starts over, for pictures without a verdict and for clear ones last
// checked about three months ago: the provider's list keeps growing.
import { attachmentBytes } from "./attachments.ts";
import { fetchAvatarBytes } from "./avatar-media.ts";
import { gifBytes } from "./gif-media.ts";
import { sha256Hex } from "./core/crypto.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import {
  askScanner, imageScanOn, imageScanReady, matchStatements, tryHoldAlerts, verdictStatement,
  type ImageSource,
} from "./core/image-scan.ts";
import { blobToUint8Array } from "./core/images.ts";

type Row = Readonly<Record<string, unknown>>;
type StoredSource = Exclude<ImageSource, "import">;

interface SourceTable {
  readonly source: StoredSource;
  // Next row after the bound cursor: row_no, ref, hash (null for avatars), mime, uploader_id, post_id (and version, for avatars).
  readonly nextSql: string;
  readonly bytesSql: string;
  // Where the bytes are when the database holds only the zero-length marker
  // (docs/r2-migration.md, step 4).
  readonly bytesInR2?: (env: Env, row: Row) => Promise<Uint8Array | null>;
}

const avatarTable = (source: "avatar" | "pending_avatar"): SourceTable => ({
  source,
  nextSql: `SELECT id AS row_no, id AS ref, NULL AS hash, ${source}_mime AS mime, id AS uploader_id, NULL AS post_id, ${source}_version AS version FROM users ` +
    // Without the hint SQLite walks every account from the cursor on.
    `INDEXED BY idx_users_scan_${source} WHERE id > ? AND ${source}_mime IS NOT NULL ORDER BY id LIMIT 1`,
  bytesSql: `SELECT ${source}_data AS data FROM users WHERE id = ?`,
  bytesInR2: (env, row) => fetchAvatarBytes(env, Number(row.ref), source === "avatar" ? "approved" : "pending", row.version),
});

const SOURCES: readonly SourceTable[] = [
  {
    source: "attachment",
    nextSql: "SELECT rowid AS row_no, id AS ref, hash, mime, created_by AS uploader_id, post_id FROM attachments WHERE rowid > ? ORDER BY rowid LIMIT 1",
    bytesSql: "SELECT data FROM attachment_chunks WHERE attachment_id = ? ORDER BY kind, seq",
    bytesInR2: async (env, row) => await attachmentBytes(env, row.ref, "approved") ?? attachmentBytes(env, row.ref, "pending"),
  },
  {
    source: "gif",
    nextSql: "SELECT rowid AS row_no, id AS ref, hash, mime, uploader_id, NULL AS post_id FROM gifs WHERE rowid > ? ORDER BY rowid LIMIT 1",
    bytesSql: "SELECT data FROM gif_chunks WHERE gif_id = ? ORDER BY seq",
    bytesInR2: (env, row) => gifBytes(env, row.ref),
  },
  {
    source: "emoji",
    nextSql: "SELECT id AS row_no, id AS ref, hash, mime, uploader_id, NULL AS post_id FROM community_emoji WHERE id > ? ORDER BY id LIMIT 1",
    bytesSql: "SELECT data FROM community_emoji WHERE id = ?",
  },
  {
    source: "dm",
    nextSql: "SELECT rowid AS row_no, id AS ref, hash, mime, uploader_id, NULL AS post_id FROM dm_images WHERE rowid > ? ORDER BY rowid LIMIT 1",
    bytesSql: "SELECT data FROM dm_image_chunks WHERE image_id = ? ORDER BY seq",
  },
  // Waiting ones first: approving one moves it to "avatar", which comes later.
  avatarTable("pending_avatar"),
  avatarTable("avatar"),
];

// Rows a tick may step over (checked at upload, or without bytes) before it
// waits for the next minute. Low on purpose: a free Worker run gets 50
// database queries, and the other minute jobs need theirs.
const MAX_SKIPS_PER_TICK = 3;
// A picture that kills the tick this often, or gets no answer for an hour, is
// left as "unsure" so the ones behind it get their turn. The monthly restart
// asks about it again.
const MAX_TRIES = 3;
const NO_ANSWER_TRIES = 60;
// A bit under the shortest three months, so a picture checked right after one
// restart is due again at the third one after it.
const RECHECK_CLEAR_AFTER_SECONDS = 85 * 24 * 60 * 60;

interface Progress {
  readonly lastRow: number;
  readonly tries: number;
  readonly noAnswers: number;
}
const START: Progress = { lastRow: 0, tries: 0, noAnswers: 0 };

function saveProgress(db: ForumDb, source: StoredSource, { lastRow, tries, noAnswers }: Progress): ForumStatement {
  return db.prepare("INSERT OR REPLACE INTO image_scan_progress (source, last_row, tries, no_answers) VALUES (?, ?, ?, ?)")
    .bind(source, lastRow, tries, noAnswers);
}

async function loadProgress(db: ForumDb): Promise<ReadonlyMap<string, Progress>> {
  const { results = [] } = await db.prepare("SELECT source, last_row, tries, no_answers FROM image_scan_progress").all<Row>();
  return new Map(results.map((row) => [
    String(row.source), { lastRow: Number(row.last_row), tries: Number(row.tries), noAnswers: Number(row.no_answers) },
  ]));
}

async function startOver(db: ForumDb, now: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM image_scan_progress"),
    db.prepare("DELETE FROM image_scans WHERE verdict = 'unsure' OR (verdict = 'clear' AND checked_at < ?)")
      .bind(now - RECHECK_CLEAR_AFTER_SECONDS),
  ]);
}

async function hasVerdict(db: ForumDb, hash: unknown): Promise<boolean> {
  if (!hash) return false;
  return Boolean(await db.prepare("SELECT 1 FROM image_scans WHERE hash = ? AND verdict IN ('clear', 'unsure')").bind(hash).first());
}

// Null: no bytes on this row at all. Empty: only the marker.
async function readBytes(db: ForumDb, table: SourceTable, ref: unknown): Promise<Uint8Array | null> {
  const { results = [] } = await db.prepare(table.bytesSql).bind(ref).all<Row>();
  const parts = results.filter((row) => row.data).map((row) => blobToUint8Array(row.data));
  if (parts.length === 0) return null;
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((offset, part) => {
    bytes.set(part, offset);
    return offset + part.length;
  }, 0);
  return bytes;
}

type StepResult = "skipped" | "checked" | "wait";

async function checkRow(env: Env, db: ForumDb, table: SourceTable, row: Row, progress: Progress, now: number): Promise<StepResult> {
  const rowNo = Number(row.row_no);
  const done = saveProgress(db, table.source, { ...START, lastRow: rowNo });
  if (await hasVerdict(db, row.hash)) {
    await done.run();
    return "skipped";
  }
  if (progress.tries >= MAX_TRIES || progress.noAnswers >= NO_ANSWER_TRIES) {
    console.error("image scan: gave up on one stored picture until next month:", table.source);
    await db.batch(row.hash ? [verdictStatement(db, String(row.hash), "unsure", now), done] : [done]);
    return "checked";
  }
  await saveProgress(db, table.source, { ...progress, tries: progress.tries + 1 }).run();
  // No answer this time, from the provider or from R2: the same picture again
  // next minute.
  const waitForNextTick = async (): Promise<StepResult> => {
    await saveProgress(db, table.source, { ...progress, tries: 0, noAnswers: progress.noAnswers + 1 }).run();
    return "wait";
  };
  const stored = await readBytes(db, table, row.ref);
  if (!stored) {
    await done.run();
    return "skipped";
  }
  const bytes = stored.length === 0 && table.bytesInR2 ? await table.bytesInR2(env, row) : stored;
  if (!bytes || bytes.length === 0) return waitForNextTick();
  const hash = await sha256Hex(bytes);
  if (hash !== row.hash && await hasVerdict(db, hash)) {
    await done.run();
    return "skipped";
  }
  const image = { bytes, mime: String(row.mime) };
  const answer = await askScanner(env, image, hash);
  if (answer.verdict === "down") return waitForNextTick();
  if (answer.verdict === "match") {
    const origin = {
      source: table.source, ref: String(row.ref), uploaderId: row.uploader_id === null ? null : Number(row.uploader_id),
      postId: row.post_id === null ? null : Number(row.post_id),
    };
    await db.batch([...matchStatements(env, db, image, hash, origin, answer, now), done]);
    await tryHoldAlerts(env);
    return "checked";
  }
  await db.batch([verdictStatement(db, hash, answer.verdict, now), done]);
  return "checked";
}

export async function runImageScanTick(env: Env, at: Date = new Date()): Promise<{ readonly checked: number }> {
  if (!imageScanOn(env)) return { checked: 0 };
  if (!imageScanReady(env)) {
    if (at.getUTCMinutes() === 0) console.error("image scan: switched on, but not fully set up (docs/image-scanner.md)");
    return { checked: 0 };
  }
  if (at.getUTCMinutes() === 0) await tryHoldAlerts(env);
  const db = forumDb(env);
  const now = Math.floor(at.getTime() / 1000);
  if (at.getUTCDate() === 1 && at.getUTCHours() === 0 && at.getUTCMinutes() === 0) await startOver(db, now);
  const saved = await loadProgress(db);
  let skips = 0;
  for (const table of SOURCES) {
    let progress = saved.get(table.source) ?? START;
    while (skips < MAX_SKIPS_PER_TICK) {
      const row = await db.prepare(table.nextSql).bind(progress.lastRow).first<Row>();
      if (!row) break;
      const result = await checkRow(env, db, table, row, progress, now);
      if (result !== "skipped") return { checked: result === "checked" ? 1 : 0 };
      skips += 1;
      progress = { ...START, lastRow: Number(row.row_no) };
    }
  }
  return { checked: 0 };
}
