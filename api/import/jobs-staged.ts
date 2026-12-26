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

// The cron side of an uploaded old-forum backup (migration 0161). Once the
// owner presses go, each tick:
//   1. finishes a batch the last tick couldn't (budget or request cap),
//   2. else reads the next lines of the current records piece (unzipped
//      per tick, never kept), turns them into one writer batch and drains
//      it through the same writer as Discord, inside the daily row budget;
//      a piece that's fully handed over is deleted (one row, budgeted),
//   3. when no records are left, deletes the rest (pictures) in budgeted
//      pages, then the job is done.
// The upload is the owner's own data, but it's still read defensively:
// every record is reshaped to the bundle types, and a line that can't be
// read becomes a missing item, so posts + missing still add up.
import { MAX_ATTACHMENT_BYTES } from "../attachments.ts";
import type { ForumDb } from "../core/forum-db.ts";
import { blobToUint8Array } from "../core/images.ts";
import type { ImportImage, ImportMember, ImportPlace, ImportPost, MissingItem, MissingReason } from "./bundle.ts";
import { canSpend, loadBudget, saveBudget, spend } from "./budget.ts";
import type { ImportBatch } from "./discord/import.ts";
import type { FetchImpl } from "./discord/client.ts";
import {
  decodeImageFrame, gunzipCapped, IMAGE_SEQ_BASE, imageSeq, MAX_RECORDS_TEXT_BYTES, stageImageNumber,
} from "./forums/upload-format.ts";
import { drain, readCapped, type DrainContext, type Subrequests } from "./jobs-drain.ts";
import type { JobRow, JobSave, RunnerState, StageCursor } from "./jobs-store.ts";
import type { FetchImage } from "./writer.ts";

/** Lines handed to the writer per tick (one batch kept in runner_json). */
export const RECORDS_PER_TICK = 200;
/** Stage rows deleted per cleanup page. */
export const CLEANUP_ROWS = 200;
export const MIN_TICK_ROWS = 500;
const MAX_TEXT = 2000;
/** Read this many; past MAX_IMAGES_PER_POST (jobs-drain.ts) they're listed. */
const MAX_IMAGE_RECORDS = 2000;
const MAX_LIST = 200;
const UNREADABLE = "unreadable line in upload";
const FRAME_SLACK = 1024;
const BLOCKED_HOST = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

const REASONS: ReadonlySet<string> = new Set<MissingReason>([
  "file_not_image", "image_too_big", "image_fetch_failed", "over_size_budget", "sticker", "custom_emoji_reaction",
  "embed", "poll", "voice_or_call", "system_message", "empty_message", "opted_out", "private_place",
  "reply_target_missing", "unsupported",
]);
const KINDS: ReadonlySet<string> = new Set(["post", "image", "file", "reaction", "embed", "sticker", "place", "member", "other"]);

// ------------------------------------------------------------ records

const text = (value: unknown, max = MAX_TEXT): string => (typeof value === "string" || typeof value === "number" ? String(value).slice(0, max) : "");
const time = (value: unknown): number | undefined => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined);
/** A post's date. 0 is a real answer (1970); -1 means there is none. */
const NO_DATE = -1;
const postTime = (value: unknown): number => (value === 0 ? 0 : time(value) ?? NO_DATE);
const obj = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null);
const list = (value: unknown, max = MAX_LIST): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);

function member(v: Record<string, unknown>): ImportMember | null {
  const sourceId = text(v.sourceId, 200);
  if (!sourceId) return null;
  const joinedAt = time(v.joinedAt);
  return {
    sourceId, displayName: text(v.displayName, 200), sourceUsername: text(v.sourceUsername, 200),
    ...(joinedAt ? { joinedAt } : {}), ...(v.isBot === true ? { isBot: true } : {}), ...(v.anonymise === true ? { anonymise: true } : {}),
  };
}

function place(v: Record<string, unknown>): ImportPlace | null {
  const sourceId = text(v.sourceId, 200);
  if (!sourceId) return null;
  const kind = v.kind === "announcements" || v.kind === "chat" ? v.kind : "forum";
  return { sourceId, name: text(v.name, 200), kind, ...(typeof v.category === "string" ? { category: text(v.category, 200) } : {}) };
}

function image(raw: unknown): ImportImage | null {
  const v = obj(raw);
  const url = v ? text(v.url, 2000) : "";
  if (!v || !url) return null;
  return {
    sourceId: text(v.sourceId, 200), url, filename: text(v.filename, 200), size: Number(v.size) > 0 ? Math.floor(Number(v.size)) : 0,
    ...(typeof v.contentType === "string" ? { contentType: text(v.contentType, 100) } : {}),
  };
}

/** Each one is a written row, so a topic can't carry a pile of them. */
const MAX_TOPIC_ALIASES = 20;

function post(v: Record<string, unknown>): ImportPost | null {
  const sourceId = text(v.sourceId, 200);
  if (!sourceId || typeof v.body !== "string") return null;
  const editedAt = time(v.editedAt);
  const topicId = v.topicId === null || v.topicId === undefined ? null : text(v.topicId, 200) || null;
  const reactions = list(v.reactions, 50).map(obj).filter((r): r is Record<string, unknown> => r !== null)
    .map((r) => ({ emoji: text(r.emoji, 64), count: Math.max(0, Math.floor(Number(r.count) || 0)) }));
  return {
    sourceId, placeId: text(v.placeId, 200), authorId: text(v.authorId, 200), createdAt: postTime(v.createdAt),
    body: v.body, topicId,
    images: list(v.images, MAX_IMAGE_RECORDS).map(image).filter((i): i is ImportImage => i !== null),
    ...(editedAt ? { editedAt } : {}),
    ...(typeof v.replyToId === "string" && v.replyToId ? { replyToId: text(v.replyToId, 200) } : {}),
    ...(v.pinned === true ? { pinned: true } : {}),
    ...(reactions.length ? { reactions } : {}),
    ...(topicId === null && text(v.sourceTopicId, 200) ? { sourceTopicId: text(v.sourceTopicId, 200) } : {}),
    ...(topicId === null && Array.isArray(v.sourceTopicAliases)
      ? { sourceTopicAliases: list(v.sourceTopicAliases, MAX_TOPIC_ALIASES).map((a) => text(a, 200)).filter(Boolean) } : {}),
    ...(Array.isArray(v.oldPaths) ? { oldPaths: list(v.oldPaths, 10).map((p) => text(p, 500)).filter(Boolean) } : {}),
  };
}

function missing(v: Record<string, unknown>): MissingItem | null {
  const reason = text(v.reason, 40);
  const kind = text(v.kind, 20);
  if (!REASONS.has(reason) || !KINDS.has(kind)) return null;
  return {
    kind: kind as MissingItem["kind"], reason: reason as MissingReason, sourceId: text(v.sourceId, 200),
    ...(typeof v.place === "string" ? { place: text(v.place, 200) } : {}),
    ...(typeof v.detail === "string" ? { detail: text(v.detail, 200) } : {}),
  };
}

function parseLine(line: string): unknown {
  try { return JSON.parse(line); } catch { return null; }
}

/** JSONL lines -> one writer batch. A line that can't be read is listed. */
export function linesToBatch(lines: readonly string[], seq: number, offset: number): ImportBatch {
  const batch: ImportBatch = { places: [], members: [], posts: [], missing: [] };
  lines.forEach((line, index) => {
    const record = obj(parseLine(line));
    const v = record ? obj(record.v) : null;
    const t = record?.t;
    const done = !v ? false
      : t === "member" ? push(batch.members, member(v))
      : t === "place" ? push(batch.places, place(v))
      : t === "post" ? push(batch.posts, post(v))
      : t === "missing" ? push(batch.missing, missing(v))
      : false;
    if (!done) {
      const sourceId = v ? text(v.sourceId, 200) : "";
      batch.missing.push({
        kind: t === "post" ? "post" : "other", reason: "unsupported", sourceId: sourceId || "line:" + seq + ":" + (offset + index),
        detail: UNREADABLE,
      });
    }
  });
  return batch;
}

function push<T>(into: T[], item: T | null): boolean {
  if (item === null) return false;
  into.push(item);
  return true;
}

// ------------------------------------------------------------- pieces

async function nextRecordsSeq(db: ForumDb, jobId: number, after: number): Promise<number | null> {
  const row = await db.prepare(
    "SELECT seq FROM import_stage WHERE job_id = ? AND kind = 'records' AND seq > ? AND seq < ? ORDER BY seq LIMIT 1",
  ).bind(jobId, after, IMAGE_SEQ_BASE).first<{ seq: unknown }>();
  return row ? Number(row.seq) : null;
}

/** A records piece's lines, or null when the row is gone. A piece that
 *  won't unzip reads as one unreadable line, so it's listed, not lost. */
async function pieceLines(db: ForumDb, jobId: number, seq: number): Promise<string[] | null> {
  const row = await db.prepare("SELECT data FROM import_stage WHERE job_id = ? AND seq = ? AND kind = 'records' LIMIT 1")
    .bind(jobId, seq).first<{ data: unknown }>();
  if (!row) return null;
  const bytes = await gunzipCapped(blobToUint8Array(row.data), MAX_RECORDS_TEXT_BYTES);
  if (!bytes) return [""];
  return new TextDecoder().decode(bytes).split("\n").filter((line) => line.trim() !== "");
}

interface Taken {
  readonly cursor: StageCursor;
  readonly lines: string[];
  readonly seq: number;
  readonly offset: number;
}

/** The next lines to write, moving past (and deleting) finished pieces.
 *  null = no records left. */
async function takeLines(db: ForumDb, job: JobRow, start: StageCursor, nowMs: number): Promise<Taken | null | "budget"> {
  let cursor = start;
  for (;;) {
    if (cursor.seq === 0) {
      const first = await nextRecordsSeq(db, job.id, 0);
      if (first === null) return null;
      cursor = { seq: first, offset: 0 };
    }
    const lines = await pieceLines(db, job.id, cursor.seq);
    if (lines && cursor.offset < lines.length) {
      const taken = lines.slice(cursor.offset, cursor.offset + RECORDS_PER_TICK);
      return { cursor: { seq: cursor.seq, offset: cursor.offset + taken.length }, lines: taken, seq: cursor.seq, offset: cursor.offset };
    }
    if (lines) {
      const budget = await loadBudget(db, job.id, nowMs);
      if (!canSpend(budget, 1)) return "budget";
      const out = await db.prepare("DELETE FROM import_stage WHERE job_id = ? AND seq = ?").bind(job.id, cursor.seq).run();
      const rows = Number(out.meta?.changes) || 0;
      await saveBudget(db, spend(budget, rows), rows, { phase: "stage", seq: cursor.seq }, Math.floor(nowMs / 1000));
    }
    const next = await nextRecordsSeq(db, job.id, cursor.seq);
    if (next === null) return null;
    cursor = { seq: next, offset: 0 };
  }
}

// ------------------------------------------------------------- images

function hostIsFine(host: string): boolean {
  if (!host || BLOCKED_HOST.test(host) || host.startsWith("[") || host.includes(":")) return false;
  if (IPV4.test(host)) return false;
  return host.includes(".");
}

const WEB: ReadonlySet<string> = new Set(["https:", "http:"]);

/** The old forum's host, when the address is one we'd ever fetch from:
 *  http(s), no login or port, a real domain name (no IP literal, no
 *  localhost or .local/.internal names). Plenty of old forums never got
 *  https, so plain http is fine here. */
export function oldSiteHost(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!WEB.has(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  return hostIsFine(host) ? host : null;
}

/** Fetches a picture for an uploaded backup: "stage-image:n" from the
 *  upload itself, a web address only from the old forum's own host (http
 *  only when the owner gave an http address), never
 *  following redirects (SSRF guard). Everything else is refused (null =
 *  image_fetch_failed). Each read counts as one subrequest. */
export function stagedImageFetcher(
  db: ForumDb, jobId: number, oldSiteUrl: string, fetchImpl: FetchImpl, subrequests: Subrequests,
): FetchImage {
  const allowedHost = oldSiteUrl ? oldSiteHost(oldSiteUrl) : null;
  const plainHttp = allowedHost !== null && new URL(oldSiteUrl).protocol === "http:";
  return async (url) => {
    const n = stageImageNumber(url);
    if (n !== null) {
      subrequests.used += 1;
      const row = await db.prepare("SELECT data FROM import_stage WHERE job_id = ? AND seq = ? AND kind = 'image' LIMIT 1")
        .bind(jobId, imageSeq(n)).first<{ data: unknown }>();
      if (!row) return null;
      const frame = await gunzipCapped(blobToUint8Array(row.data), MAX_ATTACHMENT_BYTES + FRAME_SLACK);
      const decoded = frame ? decodeImageFrame(frame) : null;
      if (!decoded || decoded.header.n !== n) return null;
      // Too big to upload: one byte over the cap tells the writer image_too_big.
      return decoded.header.big ? new Uint8Array(MAX_ATTACHMENT_BYTES + 1) : decoded.bytes;
    }
    if (!allowedHost) return null;
    let parsed: URL;
    try { parsed = new URL(url); } catch { return null; }
    if (parsed.protocol !== "https:" && !(plainHttp && parsed.protocol === "http:")) return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    if (parsed.hostname.toLowerCase() !== allowedHost) return null;
    subrequests.used += 1;
    let res: Response;
    try {
      res = await fetchImpl(parsed.toString(), { method: "GET", redirect: "manual" });
    } catch {
      return null;
    }
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); return null; }
    const declared = Number(res.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_ATTACHMENT_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      return new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    }
    return readCapped(res, MAX_ATTACHMENT_BYTES);
  };
}

// --------------------------------------------------------------- ticks

export async function cleanupTick(db: ForumDb, job: JobRow, nowMs: number): Promise<JobSave> {
  const budget = await loadBudget(db, job.id, nowMs);
  if (!canSpend(budget, Math.min(CLEANUP_ROWS, Math.floor(budget.limit / 10)))) {
    return { fromStatus: job.status, state: { ...job.state, waitingForBudget: true } };
  }
  const out = await db.prepare(
    "DELETE FROM import_stage WHERE job_id = ? AND seq IN (SELECT seq FROM import_stage WHERE job_id = ? ORDER BY seq LIMIT " + CLEANUP_ROWS + ")",
  ).bind(job.id, job.id).run();
  const rows = Number(out.meta?.changes) || 0;
  await saveBudget(db, spend(budget, rows), rows, { phase: "cleanup" }, Math.floor(nowMs / 1000));
  const state = { ...job.state, waitingForBudget: false };
  if (rows < CLEANUP_ROWS) return { fromStatus: job.status, state, status: "done", lastError: null };
  return { fromStatus: job.status, state };
}

/** One tick of an uploaded backup's import. */
export async function stagedTick(db: ForumDb, job: JobRow, ctx: DrainContext, nowMs: number): Promise<JobSave> {
  if (job.state.phase === "cleanup") return cleanupTick(db, job, nowMs);
  const budget = await loadBudget(db, job.id, nowMs);
  if (!canSpend(budget, Math.min(MIN_TICK_ROWS, Math.floor(budget.limit / 10)))) {
    return { fromStatus: job.status, state: { ...job.state, waitingForBudget: true } };
  }
  let state: RunnerState = { ...job.state, waitingForBudget: false };
  if (state.pending) {
    const left = await drain(ctx, state.pending);
    state = { ...state, pending: left, waitingForBudget: ctx.budgetHit };
    if (left) return { fromStatus: job.status, state, lastError: null };
  }
  const taken = await takeLines(db, job, state.stage, nowMs);
  if (taken === "budget") return { fromStatus: job.status, state: { ...state, waitingForBudget: true } };
  if (taken === null) return { fromStatus: job.status, state: { ...state, phase: "cleanup", failures: 0 }, lastError: null };
  const batch = linesToBatch(taken.lines, taken.seq, taken.offset);
  const left = await drain(ctx, { batch, stage: "places", index: 0 });
  state = {
    ...state, stage: taken.cursor, pending: left, waitingForBudget: ctx.budgetHit, failures: 0,
    counts: { ...state.counts, messages: state.counts.messages + batch.posts.length },
  };
  return { fromStatus: job.status, state, lastError: null };
}
