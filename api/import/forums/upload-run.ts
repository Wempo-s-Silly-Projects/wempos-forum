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
// and send the converted bundle up in pieces (upload-format.ts), then the
// pictures a Discourse backup carries. The page (src/client/desk/
// community-import-upload.ts) loads this from /js/import-readers/ and
// hands it the file and two ways to talk to the server.
//
// Streaming all the way: the file is read in slices as many times as the
// reader needs (twice, three times for Discourse pictures), and at most one
// piece is held at a time. Pieces are numbered, and the server keeps the
// first copy of each number, so a retry (or picking the file again after a
// reload) never doubles anything.
import type { ImportMember, ImportPost, MissingItem } from '../bundle.ts';
import { type Addon, needKnownAddons, UnknownAddonsError } from './addons.ts';
import type { ForumBatch } from './common.ts';
import { sqlTextOpener } from './archive.ts';
import { BACKUP_FILE_PREFIX, readDiscourse } from './discourse.ts';
import { readFlarum } from './flarum.ts';
import { readMybb } from './mybb.ts';
import { readPhpbb } from './phpbb.ts';
import { gunzipIfNeeded, readTar } from './tar.ts';
import {
  encodeImageFrame, gzipBytes, imageSeq, MAX_UPLOAD_PIECE_BYTES, RECORDS_PIECE_TEXT_BYTES, recordLines, STAGE_IMAGE_PREFIX,
} from './upload-format.ts';
import { readXenforo } from './xenforo.ts';

export type UploadSource = 'phpbb' | 'xenforo' | 'discourse' | 'mybb' | 'flarum';

/** A File, or anything with the same stream(). */
export interface UploadFile {
  readonly size: number;
  stream(): ReadableStream<Uint8Array>;
}

export interface UploadIo {
  /** A JSON request to the forum (api() on the page). */
  json(path: string, body: Record<string, unknown>): Promise<unknown>;
  /** One gzip piece, as the raw request body. */
  put(path: string, bytes: Uint8Array): Promise<unknown>;
  sleep?(ms: number): Promise<void>;
}

export interface UploadProgress {
  /** 1-based pass over the file, of `passes`. */
  readonly pass: number;
  readonly passes: number;
  readonly bytesRead: number;
  readonly totalBytes: number;
  readonly posts: number;
  readonly members: number;
  readonly places: number;
  readonly missing: number;
  readonly images: number;
  readonly pieces: number;
}

export interface UploadRequest {
  readonly source: UploadSource;
  readonly communityName: string;
  readonly oldSiteUrl?: string;
  readonly consent: { readonly ownerOfForum: boolean; readonly membersTold: boolean };
  /** Add-ons the owner says hid nothing from visitors (addons.ts). */
  readonly harmlessAddons?: readonly string[];
  /** Carry on an upload that was cut off (same file again). */
  readonly jobId?: number;
}

export interface UploadOutcome {
  readonly jobId: number;
  readonly estimate: unknown;
}

const RETRIES = 6;
const RETRY_BASE_MS = 1000;
/** Room left in a piece for the picture's header and gzip's own bytes. */
const IMAGE_PIECE_SLACK = 4096;
const FATAL = new Set([400, 401, 403, 404, 409, 413]);
const TOO_BIG_DETAIL = 'post too big to upload';
const MIME: Readonly<Record<string, string>> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

interface Tally {
  posts: number;
  members: number;
  images: number;
  imageBytes: number;
  missing: Record<string, number>;
  missingTotal: number;
  places: Map<string, { sourceId: string; name: string; posts: number; imageBytes: number; images: number }>;
}

const statusOf = (error: unknown): number => Number((error as { status?: unknown } | null)?.status) || 0;

async function withRetry<T>(io: UploadIo, send: () => Promise<T>): Promise<T> {
  const sleep = io.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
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
async function* fileBytes(file: UploadFile, onBytes: (n: number) => void): AsyncGenerator<Uint8Array> {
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

const SQL_READERS = { phpbb: readPhpbb, xenforo: readXenforo, mybb: readMybb, flarum: readFlarum } as const;

function readerFor({ source, oldSiteUrl, harmlessAddons }: UploadRequest, reopen: () => AsyncIterable<Uint8Array>): AsyncGenerator<ForumBatch> {
  const onAddons = (on: readonly Addon[] | null): void => needKnownAddons(source, on, harmlessAddons);
  if (source === 'discourse') return readDiscourse(reopen, { onAddons });
  const options = { onAddons, ...(oldSiteUrl ? { oldSiteUrl } : {}) };
  return SQL_READERS[source](sqlTextOpener(reopen), options);
}

/** Numbers each Discourse backup picture the first time a post uses it. */
class PictureBook {
  readonly byPath = new Map<string, number>();

  swap(post: ImportPost): ImportPost {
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
  readonly code = 'backup_unreadable';
}

/** Passes a reader through, marking its own failures (never the sender's). */
async function* guarded<T>(reader: AsyncIterable<T>): AsyncGenerator<T> {
  try {
    yield* reader;
  } catch (cause) {
    if (cause instanceof UnknownAddonsError) throw cause;
    throw new BackupUnreadableError('backup unreadable', { cause });
  }
}

/** Old password hashes stay on the owner's computer: nothing uses them yet. */
function withoutPassword(member: ImportMember): ImportMember {
  const kept = { ...member };
  delete kept.passwordHash;
  return kept;
}

/** Groups JSONL lines into pieces and sends each one. */
class PieceSender {
  private lines: string[] = [];
  private size = 0;
  sent = 0;
  private readonly io: UploadIo;
  private readonly jobId: number;

  constructor(io: UploadIo, jobId: number) {
    this.io = io;
    this.jobId = jobId;
  }

  async add(lines: readonly string[]): Promise<void> {
    for (const line of lines) {
      if (this.size + line.length > RECORDS_PIECE_TEXT_BYTES && this.lines.length > 0) await this.flush();
      this.lines.push(line);
      this.size += line.length + 1;
    }
  }

  async flush(): Promise<void> {
    if (this.lines.length === 0) return;
    const lines = this.lines;
    this.lines = [];
    this.size = 0;
    await this.send(lines);
  }

  /** A piece over the size limit is split; one line that's still too big
   *  (a giant post) goes up as a missing item instead, so it's listed. */
  private async send(lines: readonly string[]): Promise<void> {
    const gz = await gzipBytes(new TextEncoder().encode(lines.join('\n') + '\n'));
    if (gz.length <= MAX_UPLOAD_PIECE_BYTES) {
      this.sent += 1;
      const seq = this.sent;
      await withRetry(this.io, () => this.io.put('/api/admin/import/upload/chunk?seq=' + seq + '&kind=records', gz));
      return;
    }
    if (lines.length > 1) {
      const half = Math.ceil(lines.length / 2);
      await this.send(lines.slice(0, half));
      await this.send(lines.slice(half));
      return;
    }
    await this.send([tooBigLine(lines[0] ?? '')]);
  }
}

function tooBigLine(line: string): string {
  const id = /"sourceId":"((?:[^"\\]|\\.){1,200})"/.exec(line)?.[1] ?? '';
  const item: MissingItem = { kind: line.startsWith('{"t":"post"') ? 'post' : 'other', reason: 'unsupported', sourceId: id, detail: TOO_BIG_DETAIL };
  return JSON.stringify({ t: 'missing', v: item });
}

function tallyBatch(tally: Tally, batch: ForumBatch): void {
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

async function readImage(body: AsyncIterable<Uint8Array>, size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  let at = 0;
  for await (const part of body) {
    const room = Math.min(part.length, size - at);
    out.set(part.subarray(0, room), at);
    at += room;
  }
  return out.subarray(0, at);
}

const mimeOf = (name: string): string => MIME[(name.split('.').pop() ?? '').toLowerCase()] ?? 'application/octet-stream';

/** Start (or carry on) an upload, send everything, and say it's done.
 *  The server then shows the estimate and waits for the owner's go. */
export async function runUpload(file: UploadFile, request: UploadRequest, io: UploadIo, onProgress: (p: UploadProgress) => void = () => {}): Promise<UploadOutcome> {
  const jobId = request.jobId ?? Number(((await io.json('/api/admin/import/upload/start', {
    source: request.source, communityName: request.communityName, oldSiteUrl: request.oldSiteUrl ?? '', fileBytes: file.size, consent: request.consent,
  })) as { jobId?: unknown } | null)?.jobId);
  if (!Number.isSafeInteger(jobId) || jobId <= 0) throw new Error('no job');
  const tally: Tally = { posts: 0, members: 0, images: 0, imageBytes: 0, missing: {}, missingTotal: 0, places: new Map() };
  const passes = request.source === 'discourse' ? 3 : 2;
  let pass = 0;
  let bytesRead = 0;
  let imagesSent = 0;
  const sender = new PieceSender(io, jobId);
  const report = (): void => onProgress({
    pass, passes, bytesRead, totalBytes: file.size, posts: tally.posts, members: tally.members, places: tally.places.size,
    missing: tally.missingTotal, images: tally.images, pieces: sender.sent + imagesSent,
  });
  const reopen = (): AsyncIterable<Uint8Array> => {
    pass = Math.min(pass + 1, passes);
    bytesRead = 0;
    return fileBytes(file, (n) => { bytesRead += n; });
  };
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
    const sentImages = new Set<number>();
    for await (const entry of guarded(readTar(gunzipIfNeeded(reopen())))) {
      const n = book.byPath.get(entry.name);
      if (n === undefined || sentImages.has(n)) continue;
      sentImages.add(n);
      const big = entry.size > MAX_UPLOAD_PIECE_BYTES - IMAGE_PIECE_SLACK;
      const bytes = big ? new Uint8Array(0) : await readImage(entry.body, entry.size);
      const gz = await gzipBytes(encodeImageFrame({ n, type: mimeOf(entry.name), size: bytes.length, ...(big ? { big: true } : {}) }, bytes));
      await withRetry(io, () => io.put('/api/admin/import/upload/chunk?seq=' + imageSeq(n) + '&kind=image', gz));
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
  const done = await withRetry(io, () => io.json('/api/admin/import/upload/done', { summary, pieces: { records: sender.sent, images: imagesSent } }));
  return { jobId, estimate: (done as { estimate?: unknown } | null)?.estimate ?? null };
}
