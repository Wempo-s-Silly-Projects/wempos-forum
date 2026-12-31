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

// The timer's side of an uploaded backup (0161). The owner's browser sends the
// records as gzipped lines of JSON, one piece per import_stage row, and the
// pictures as pieces of their own. Each tick unzips the current piece, writes
// its next lines, and deletes a piece that is done. When no records are left,
// the pictures go too, and the import is done.
//
// It is the owner's own upload, but it is still read as if it weren't: every
// record is rebuilt field by field, and a line that makes no sense is listed.
import { blobToUint8Array } from "../core/images.js";
import {
  decodeImageFrame, gunzipCapped, IMAGE_SEQ_BASE, imageSeq, MAX_RECORDS_TEXT_BYTES, stageImageNumber,
} from "../../public/js/import-readers/upload-format.js";
import { chargeBudget, loadBudget, worthStarting } from "./budget.js";
import { drain, fetchPicture, MAX_IMAGE_BYTES, tooBig, waitForTomorrow, writeTick } from "./drain.js";
import { emptyBatch, listOf, MISSING_REASONS } from "./source.js";

const LINES_PER_TICK = 200;
const ROWS_PER_CLEANUP = 200;
const MAX_IMAGES = 2000; // past what one post may bring they are listed (drain.js)
const MAX_TOPIC_ALIASES = 20; // each one is a written row
const FRAME_SLACK = 1024;
const KINDS = ["post", "image", "file", "reaction", "embed", "sticker", "place", "member", "other"];

// ---- one line -> one record ----

const text = (value, max = 200) => (typeof value === "string" || typeof value === "number" ? String(value).slice(0, max) : "");
const time = (value) => (Number.isSafeInteger(value) && value > 0 ? value : undefined);
const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
const objects = (value, max) => listOf(value).slice(0, max).filter((item) => item && typeof item === "object" && !Array.isArray(item));
const texts = (value, maxItems, max) => listOf(value).slice(0, maxItems).map((item) => text(item, max)).filter(Boolean);
/** Only the fields that hold something, so old and new pieces read the same. */
const filled = (record) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined && value !== false));

const memberFrom = (raw) => filled({
  sourceId: text(raw.sourceId), displayName: text(raw.displayName), sourceUsername: text(raw.sourceUsername),
  joinedAt: time(raw.joinedAt), isBot: raw.isBot === true, anonymise: raw.anonymise === true,
});

const placeFrom = (raw) => filled({
  sourceId: text(raw.sourceId), name: text(raw.name), kind: ["announcements", "chat"].includes(raw.kind) ? raw.kind : "forum",
  category: typeof raw.category === "string" ? text(raw.category) : undefined,
});

const imageFrom = (raw) => filled({
  sourceId: text(raw.sourceId), url: text(raw.url, 2000), filename: text(raw.filename), size: count(raw.size),
  contentType: typeof raw.contentType === "string" ? text(raw.contentType, 100) : undefined,
});

function postFrom(raw) {
  if (typeof raw.body !== "string") return null;
  const topicId = text(raw.topicId) || null;
  const reactions = objects(raw.reactions, 50).map((reaction) => ({ emoji: text(reaction.emoji, 64), count: count(reaction.count) }));
  return filled({
    sourceId: text(raw.sourceId), placeId: text(raw.placeId), authorId: text(raw.authorId),
    // 0 is a real date (1970). -1 says there is none.
    createdAt: raw.createdAt === 0 ? 0 : time(raw.createdAt) ?? -1,
    editedAt: time(raw.editedAt), body: raw.body, topicId,
    images: objects(raw.images, MAX_IMAGES).map(imageFrom).filter((image) => image.url),
    replyToId: typeof raw.replyToId === "string" && raw.replyToId ? text(raw.replyToId) : undefined,
    pinned: raw.pinned === true,
    locked: topicId === null && raw.locked === true ? true : undefined,
    reactions: reactions.length ? reactions : undefined,
    sourceTopicId: topicId === null ? text(raw.sourceTopicId) || undefined : undefined,
    sourceTopicAliases: topicId === null && Array.isArray(raw.sourceTopicAliases) ? texts(raw.sourceTopicAliases, MAX_TOPIC_ALIASES, 200) : undefined,
  });
}

function missingFrom(raw) {
  if (!MISSING_REASONS.includes(raw.reason) || !KINDS.includes(raw.kind)) return null;
  return filled({
    kind: raw.kind, reason: raw.reason, sourceId: text(raw.sourceId),
    place: typeof raw.place === "string" ? text(raw.place) : undefined, detail: typeof raw.detail === "string" ? text(raw.detail) : undefined,
  });
}

const RECORDS = {
  member: { into: "members", from: memberFrom, needsId: true },
  place: { into: "places", from: placeFrom, needsId: true },
  post: { into: "posts", from: postFrom, needsId: true },
  missing: { into: "missing", from: missingFrom, needsId: false },
};

function lineOf(line) {
  try {
    const { t, v } = JSON.parse(line);
    return v && typeof v === "object" && !Array.isArray(v) ? { t, v } : { t };
  } catch {
    return {};
  }
}

/** Lines of a piece -> one batch. */
export function linesToBatch(lines, seq, offset) {
  const batch = emptyBatch();
  for (const [index, line] of lines.entries()) {
    const { t, v } = lineOf(line);
    const type = v && Object.hasOwn(RECORDS, t) ? RECORDS[t] : null;
    const record = type?.from(v);
    if (record && (record.sourceId || !type.needsId)) {
      batch[type.into].push(record);
    } else {
      batch.missing.push({
        kind: t === "post" ? "post" : "other", reason: "unsupported",
        sourceId: text(v?.sourceId) || `line:${seq}:${offset + index}`, detail: "unreadable line in upload",
      });
    }
  }
  return batch;
}

// ---- pieces ----

async function pieceAfter(database, jobId, seq) {
  const row = await database.prepare(
    "SELECT seq FROM import_stage WHERE job_id = ? AND kind = 'records' AND seq > ? AND seq < ? ORDER BY seq LIMIT 1",
  ).bind(jobId, seq, IMAGE_SEQ_BASE).first();
  return row ? Number(row.seq) : 0;
}

/** A staged piece, still gzipped, or null when it is gone. */
export async function pieceData(database, jobId, seq, kind) {
  const row = await database.prepare("SELECT data FROM import_stage WHERE job_id = ? AND seq = ? AND kind = ? LIMIT 1").bind(jobId, seq, kind).first();
  return row && blobToUint8Array(row.data);
}

/** The piece's lines, or null when it is gone. One that won't unzip is one unreadable line, so it gets listed. */
async function pieceLines(database, jobId, seq) {
  const data = await pieceData(database, jobId, seq, "records");
  if (!data) return null;
  const bytes = await gunzipCapped(data, MAX_RECORDS_TEXT_BYTES);
  return bytes ? new TextDecoder().decode(bytes).split("\n").filter((line) => line.trim()) : [""];
}

/** Deletes staged rows and charges them. Answers how many, or null when today has no room. */
async function deleteStaged({ db: database, job, nowMs }, wanted, where, values, cursor) {
  const budget = await loadBudget(database, job.id, nowMs);
  if (!worthStarting(budget, wanted)) return null;
  const gone = (await database.prepare(`DELETE FROM import_stage WHERE job_id = ? AND ${where} RETURNING seq`).bind(job.id, ...values).all()).results.length;
  await chargeBudget(database, budget, gone, cursor, Math.floor(nowMs / 1000));
  return gone;
}

/** The next lines to write: { seq, offset, lines }. Null when there are none left, "budget" when today is over. */
async function nextLines(tick, { seq: startSeq, offset: startOffset }) {
  const { db: database, job } = tick;
  let seq = startSeq || await pieceAfter(database, job.id, 0);
  let offset = startSeq ? startOffset : 0;
  while (seq) {
    const lines = await pieceLines(database, job.id, seq);
    if (lines && offset < lines.length) return { seq, offset, lines: lines.slice(offset, offset + LINES_PER_TICK) };
    if (lines && await deleteStaged(tick, 1, "seq = ?", [seq], { phase: "stage", seq }) === null) return "budget";
    seq = await pieceAfter(database, job.id, seq);
    offset = 0;
  }
  return null;
}

// ---- pictures ----

const PRIVATE_HOST = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const isPlain = (url) => !url.username && !url.password && !url.port;

/**
 * The old forum's host, or null when it isn't one we would ever fetch from: it
 * has to be a real domain name on http or https, with no login and no port.
 */
export function oldSiteHost(address) {
  const url = URL.parse(address);
  if (!url || !["https:", "http:"].includes(url.protocol) || !isPlain(url)) return null;
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  return host.includes(".") && !host.includes(":") && !PRIVATE_HOST.test(host) && !IPV4.test(host) ? host : null;
}

async function uploadedPicture({ db: database, job, requests }, number) {
  requests.used += 1;
  const data = await pieceData(database, job.id, imageSeq(number), "image");
  const frame = data && await gunzipCapped(data, MAX_IMAGE_BYTES + FRAME_SLACK);
  const picture = frame && decodeImageFrame(frame);
  if (!picture || picture.header.n !== number) return null;
  return picture.header.big ? tooBig() : picture.bytes;
}

/**
 * Pictures of an old forum: from the upload itself, or from the old forum's own
 * host. Plain http only when that is the address the owner gave. Anything else
 * is refused, so a backup can't make this Worker ask other places for things.
 */
export function oldForumPictures(tick) {
  const { oldSiteUrl } = tick.job.settings;
  const host = oldSiteHost(oldSiteUrl);
  const protocols = host && new URL(oldSiteUrl).protocol === "http:" ? ["https:", "http:"] : ["https:"];
  return async (address) => {
    const number = stageImageNumber(address);
    if (number !== null) return uploadedPicture(tick, number);
    const url = URL.parse(address);
    if (!host || !url || url.hostname.toLowerCase() !== host || !protocols.includes(url.protocol) || !isPlain(url)) return null;
    return fetchPicture(tick, url);
  };
}

// ---- ticks ----

/** Deletes what is left in import_stage, a page at a time. */
export async function cleanUpTick(tick) {
  const { state } = tick.job;
  const gone = await deleteStaged(tick, ROWS_PER_CLEANUP,
    `seq IN (SELECT seq FROM import_stage WHERE job_id = ? ORDER BY seq LIMIT ${ROWS_PER_CLEANUP})`, [tick.job.id], { phase: "cleanup" });
  if (gone === null) return waitForTomorrow(state);
  const now = { ...state, waitingForBudget: false };
  return gone < ROWS_PER_CLEANUP ? { state: now, status: "done", error: null } : { state: now };
}

export async function uploadedTick(tick) {
  if (tick.job.state.phase === "cleanup") return cleanUpTick(tick);
  return writeTick(tick, async (state) => {
    const next = await nextLines(tick, state.stage);
    if (next === "budget") return waitForTomorrow(state);
    if (!next) return { state: { ...state, phase: "cleanup", failures: 0 }, error: null };
    const { seq, offset, lines } = next;
    const batch = linesToBatch(lines, seq, offset);
    const pending = await drain(tick, { batch });
    return {
      error: null,
      state: {
        ...state, stage: { seq, offset: offset + lines.length }, pending, waitingForBudget: tick.budgetHit, failures: 0,
        counts: { ...state.counts, messages: state.counts.messages + batch.posts.length },
      },
    };
  });
}
