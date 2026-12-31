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

// The owner's browser side of an old-forum import: read the backup file
// with the right reader, count what's in it (the dry run the page shows),
// and send the converted bundle up in pieces (upload-format.js), then the
// pictures a Discourse backup carries. The import page
// loads this from /js/import-readers/ and
// hands it the file and two ways to talk to the server.
//
// Streaming all the way: the file is read in slices as many times as the
// reader needs (twice, three times for Discourse pictures), and at most one
// piece is held at a time. Pieces are numbered, and the server keeps the
// first copy of each number, so a retry (or picking the file again after a
// reload) never doubles anything.
import { needKnownAddons, UNLISTED_ADDONS, UnknownAddonsError } from "./addons.js";
import { sqlTextOpener } from "./archive.js";
import { readBbpress } from "./bbpress.js";
import { readBurningboard } from "./burningboard.js";
import { BACKUP_FILE_PREFIX, readDiscourse } from "./discourse.js";
import { readFlarum } from "./flarum.js";
import { readInvision } from "./invision.js";
import { readMybb } from "./mybb.js";
import { readNodebb } from "./nodebb.js";
import { packForum, readForum } from "./pack-forum.js";
import { sendPictureFiles } from "./pack-pictures.js";
import { readPhpbb } from "./phpbb.js";
import { readSmf } from "./smf.js";
import { SampleNeededError, SamplePicker } from "./sample.js";
import { gunzipIfNeeded, readTar } from "./tar.js";
import {
  encodeImageFrame, gzipBytes, imageSeq, MAX_UPLOAD_PIECE_BYTES, RECORDS_PIECE_TEXT_BYTES, recordLines, STAGE_IMAGE_PREFIX,
} from "./upload-format.js";
import { readVanilla } from "./vanilla.js";
import { readVbulletin } from "./vbulletin.js";
import { readXenforo } from "./xenforo.js";

const RETRIES = 6;
const RETRY_BASE_MS = 1000;
/** Room left in a piece for the picture's header and gzip's own bytes. */
const IMAGE_PIECE_SLACK = 4096;
const FATAL = new Set([400, 401, 403, 404, 409, 413]);
const TOO_BIG_DETAIL = "post too big to upload";
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };

const statusOf = (error) => Number(error?.status) || 0;

async function withRetry(io, send) {
  const sleep = io.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (FATAL.has(statusOf(error)) || attempt >= RETRIES) throw error;
      await sleep(RETRY_BASE_MS * 2 ** attempt);
    }
  }
}

/** The file's bytes, slice by slice, counting what's been read. */
async function* fileBytes(file, onBytes) {
  const reader = file.stream().getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      onBytes(value.length);
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

const SQL_READERS = {
  phpbb: readPhpbb, xenforo: readXenforo, mybb: readMybb, flarum: readFlarum, vbulletin: readVbulletin, burningboard: readBurningboard,
  smf: readSmf, invision: readInvision, vanilla: readVanilla, bbpress: readBbpress,
};

function readerFor({ source, oldSiteUrl, harmlessAddons }, reopen) {
  const onAddons = (on) => needKnownAddons(source, on, harmlessAddons);
  if (source === "discourse") return readDiscourse(reopen, { onAddons });
  const options = { onAddons, ...(oldSiteUrl ? { oldSiteUrl } : {}) };
  if (source === "nodebb") return readNodebb(reopen, options);
  return SQL_READERS[source](sqlTextOpener(reopen), options);
}

/** Numbers each Discourse backup picture the first time a post uses it. */
class PictureBook {
  byPath = new Map();

  swap(post) {
    if (!post.images.some((image) => image.url.startsWith(BACKUP_FILE_PREFIX))) return post;
    const images = post.images.map((image) => {
      if (!image.url.startsWith(BACKUP_FILE_PREFIX)) return image;
      const path = image.url.slice(BACKUP_FILE_PREFIX.length);
      let n = this.byPath.get(path);
      if (n === undefined) { n = this.byPath.size + 1; this.byPath.set(path, n); }
      return { ...image, url: STAGE_IMAGE_PREFIX + n };
    });
    return { ...post, images };
  }
}

/** The file couldn't be read as the backup it was said to be. The page shows
 *  its own translated text for this; the reader's words are the cause. */
export class BackupUnreadableError extends Error {
  code = "backup_unreadable";
}

/** Passes a reader through, marking its own failures (never the sender's). */
async function* guarded(reader) {
  try {
    yield* reader;
  } catch (cause) {
    if (cause instanceof UnknownAddonsError) throw cause;
    throw new BackupUnreadableError("backup unreadable", { cause });
  }
}

/** Old password hashes stay on the owner's computer: nothing uses them yet. */
function withoutPassword(member) {
  const kept = { ...member };
  delete kept.passwordHash;
  return kept;
}

/** Groups JSONL lines into pieces and sends each one. */
class PieceSender {
  lines = [];
  size = 0;
  sent = 0;
  io;
  jobId;

  constructor(io, jobId) {
    this.io = io;
    this.jobId = jobId;
  }

  async add(lines) {
    for (const line of lines) {
      if (this.size + line.length > RECORDS_PIECE_TEXT_BYTES && this.lines.length > 0) await this.flush();
      this.lines.push(line);
      this.size += line.length + 1;
    }
  }

  async flush() {
    if (this.lines.length === 0) return;
    const lines = this.lines;
    this.lines = [];
    this.size = 0;
    await this.send(lines);
  }

  /** A piece over the size limit is split; one line that's still too big
   *  (a giant post) goes up as a missing item instead, so it's listed. */
  async send(lines) {
    const gz = await gzipBytes(new TextEncoder().encode(lines.join("\n") + "\n"));
    if (gz.length <= MAX_UPLOAD_PIECE_BYTES) {
      this.sent += 1;
      const seq = this.sent;
      await withRetry(this.io, () => this.io.put("/api/admin/import/upload/chunk?seq=" + seq + "&kind=records", gz));
      return;
    }
    if (lines.length > 1) {
      const half = Math.ceil(lines.length / 2);
      await this.send(lines.slice(0, half));
      await this.send(lines.slice(half));
      return;
    }
    await this.send([tooBigLine(lines[0] ?? "")]);
  }
}

function tooBigLine(line) {
  const id = /"sourceId":"((?:[^"\\]|\\.){1,200})"/.exec(line)?.[1] ?? "";
  const item = { kind: line.startsWith('{"t":"post"') ? "post" : "other", reason: "unsupported", sourceId: id, detail: TOO_BIG_DETAIL };
  return JSON.stringify({ t: "missing", v: item });
}

function tallyBatch(tally, batch) {
  tally.members += batch.members.length;
  for (const place of batch.places) {
    if (!tally.places.has(place.sourceId)) tally.places.set(place.sourceId, { sourceId: place.sourceId, name: place.name, posts: 0, imageBytes: 0, images: 0 });
  }
  for (const post of batch.posts) {
    tally.posts += 1;
    const bytes = post.images.reduce((sum, image) => sum + (Number(image.size) || 0), 0);
    tally.images += post.images.length;
    tally.imageBytes += bytes;
    const place = tally.places.get(post.placeId);
    if (place) { place.posts += 1; place.images += post.images.length; place.imageBytes += bytes; }
  }
  for (const item of batch.missing) {
    tally.missing[item.reason] = (tally.missing[item.reason] ?? 0) + 1;
    tally.missingTotal += 1;
  }
}

async function readImage(body, size) {
  const out = new Uint8Array(size);
  let at = 0;
  for await (const part of body) {
    const room = Math.min(part.length, size - at);
    out.set(part.subarray(0, room), at);
    at += room;
  }
  return out.subarray(0, at);
}

const mimeOf = (name) => MIME[(name.split(".").pop() ?? "").toLowerCase()] ?? "application/octet-stream";

/** No list of add-ons: the owner compares a sample before anything is sent. */
async function needSample(request, reopen, onBatch) {
  if (!request.harmlessAddons?.includes(UNLISTED_ADDONS) || request.sampleMatches) return;
  const picker = new SamplePicker(request.oldSiteUrl);
  for await (const batch of guarded(readerFor(request, reopen))) {
    picker.add(batch);
    onBatch(batch);
  }
  throw new SampleNeededError(picker.sample());
}

const PACKED = "/api/admin/import/packed";

/** Names already in use there. The server looks at a part and says which to ask again. */
async function refusedNames(names, ask) {
  const refused = [];
  for (let left = names; left.length;) {
    const answer = await ask("names", { names: left });
    refused.push(...answer.refused);
    const { unchecked = [] } = answer;
    if (unchecked.length >= left.length) throw new Error("the server checked no names");
    left = unchecked;
  }
  return refused;
}

/**
 * Packs a forum that was read (pack-forum.js), sends it and opens it. `request`
 * is { source, communityName, oldSiteUrl, consent, fileBytes, packedId?,
 * approve?(summary) }: `approve` is asked right before it opens, and a no
 * leaves everything there, closed. Answers { id, summary, isOpen }.
 * `entries()` reads the files in a backup that carries its pictures.
 */
export async function sendForum(forum, request, io, onProgress = () => {}, entries = null) {
  const ask = (path, body) => withRetry(io, () => io.json(`${PACKED}/${path}`, body));
  const id = request.packedId ?? (await io.json(`${PACKED}/start`, {
    source: request.source, communityName: request.communityName, oldSiteUrl: request.oldSiteUrl ?? "", fileBytes: request.fileBytes, consent: request.consent,
  })).id;
  const { summary, pinned, pictures } = await packForum(forum, {
    names: (names) => refusedNames(names, ask),
    reserve: (counts) => ask("reserve", { id, ...counts }),
    rows: (table, text) => withRetry(io, () => io.put(`${PACKED}/rows?id=${id}&table=${table}`, new TextEncoder().encode(text))),
    files: entries && ((paths) => sendPictureFiles(paths, entries(),
      async (seq, bytes) => (await withRetry(io, () => io.put(`${PACKED}/files?id=${id}&seq=${seq}`, bytes))).full !== true)),
  }, { onProgress });
  if (request.approve && !(await request.approve(summary))) return { id, summary, isOpen: false };
  onProgress({ step: "open" });
  await ask("open", { id, summary, pinned, pictures });
  return { id, summary, isOpen: true };
}

/**
 * The whole way for an old forum's backup: read it, pack it, send it, open it.
 * Picking the same file again after a break carries on. Throws what runUpload
 * throws, and before anything is sent.
 */
export async function runPackedUpload(file, request, io, onProgress = () => {}) {
  let bytesRead = 0;
  const report = (step) => onProgress({ ...step, bytesRead, totalBytes: file.size });
  const reopen = () => {
    bytesRead = 0;
    return fileBytes(file, (n) => { bytesRead += n; });
  };
  await needSample(request, reopen, () => report({ step: "sample" }));
  const forum = await readForum(guarded(readerFor(request, reopen)), report);
  return sendForum(forum, { ...request, fileBytes: file.size }, io, report, () => guarded(readTar(gunzipIfNeeded(reopen()))));
}

/** Start (or carry on) an upload, send everything, and say it's done.
 *  The server then shows the estimate and waits for the owner's go. Stops
 *  before anything is sent with UnknownAddonsError or SampleNeededError; the
 *  owner's answers go in `harmlessAddons` and `sampleMatches` the next time. */
export async function runUpload(file, request, io, onProgress = () => {}) {
  const jobId = request.jobId ?? Number((await io.json("/api/admin/import/upload/start", {
    source: request.source, communityName: request.communityName, oldSiteUrl: request.oldSiteUrl ?? "", fileBytes: file.size, consent: request.consent,
  }))?.jobId);
  if (!Number.isSafeInteger(jobId) || jobId <= 0) throw new Error("no job");
  const tally = { posts: 0, members: 0, images: 0, imageBytes: 0, missing: {}, missingTotal: 0, places: new Map() };
  const passes = ["discourse", "vanilla"].includes(request.source) ? 3 : 2;
  let pass = 0;
  let bytesRead = 0;
  let imagesSent = 0;
  const sender = new PieceSender(io, jobId);
  const report = () => onProgress({
    pass, passes, bytesRead, totalBytes: file.size, posts: tally.posts, members: tally.members, places: tally.places.size,
    missing: tally.missingTotal, images: tally.images, pieces: sender.sent + imagesSent,
  });
  const reopen = () => {
    pass = Math.min(pass + 1, passes);
    bytesRead = 0;
    return fileBytes(file, (n) => { bytesRead += n; });
  };
  await needSample(request, reopen, (batch) => {
    tallyBatch(tally, batch);
    report();
  });
  const book = new PictureBook();
  for await (const raw of guarded(readerFor(request, reopen))) {
    const members = raw.members.map(withoutPassword);
    const batch = { ...raw, members, posts: raw.posts.map((post) => book.swap(post)) };
    tallyBatch(tally, batch);
    await sender.add(recordLines(batch));
    report();
  }
  await sender.flush();
  if (book.byPath.size > 0) {
    pass = passes - 1;
    const sentImages = new Set();
    for await (const entry of guarded(readTar(gunzipIfNeeded(reopen())))) {
      const n = book.byPath.get(entry.name);
      if (n === undefined || sentImages.has(n)) continue;
      sentImages.add(n);
      const big = entry.size > MAX_UPLOAD_PIECE_BYTES - IMAGE_PIECE_SLACK;
      const bytes = big ? new Uint8Array(0) : await readImage(entry.body, entry.size);
      const gz = await gzipBytes(encodeImageFrame({ n, type: mimeOf(entry.name), size: bytes.length, ...(big ? { big: true } : {}) }, bytes));
      await withRetry(io, () => io.put("/api/admin/import/upload/chunk?seq=" + imageSeq(n) + "&kind=image", gz));
      imagesSent += 1;
      report();
    }
  }
  pass = passes;
  report();
  const summary = {
    places: [...tally.places.values()], members: tally.members, posts: tally.posts, images: tally.images,
    imageBytes: tally.imageBytes, missing: tally.missing,
  };
  const done = await withRetry(io, () => io.json("/api/admin/import/upload/done", { summary, pieces: { records: sender.sent, images: imagesSent } }));
  return { jobId, estimate: done?.estimate ?? null };
}
