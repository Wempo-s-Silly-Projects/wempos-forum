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

// Attachment intake, serving, and moderation helpers shared by the post and
// reply creation routes and the admin panel. Files arrive inside multipart/
// form-data bodies alongside the JSON-era text fields; bytes are D1 BLOBs
// stored CHUNKED in attachment_chunks (see migrations/0004_attachment_chunks.sql
// and migrations/0003_attachments.sql for the pre-chunk history) — D1 caps a
// single BLOB/row at 2,000,000 bytes, so any attachment above that size is
// split across rows. Moving the bytes to R2 follows MEDIA_STEP
// (api/core/media-store.ts, api/attachment-media.ts, migration 0142): from
// step 2 new uploads are also written to R2, from step 3 rows with a ledger
// row read from R2 first, and at step 4 new uploads keep only a zero-length
// marker chunk here.
import { forumDb, intList, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireStaff } from "./core/auth.ts";
import { canViewPost, publicChainSql } from "./core/visibility.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, isMultipartRequest, json, readLimitedBody, readJson } from "./core/http.ts";
import {
  cachedImageResponse, createAvatarVersion, imageDimensionsStatement, imageResponse, inspectImageUpload,
  sniffImageMime,
} from "./core/images.ts";
import { GIF_FIELD } from "./gifs.ts";
import { gifBytes } from "./gif-media.ts";
import { isNciiBlockedHash, isRemovedUpload, REMOVED_IMAGE_MESSAGE } from "./core/removed-images.ts";
import { assertUploadScanned } from "./core/image-scan.ts";
import {
  isPolyWorldName, MAX_POLY_WORLD_BYTES, POLY_WORLD_MIME, polyWorldResponse, sniffPolyWorld,
} from "./core/poly-world.ts";
import { wroteRow } from "./core/write-result.ts";
import { isNciiBlockedHash } from "./core/blocked-pictures.ts";
export { isNciiBlockedHash };
import {
  ledgerSize, ledgerUpsert, readAttachmentFromR2, storeUploadInR2,
} from "./attachment-media.ts";
import { joinedHexRows, mediaBucket, noteR2, r2Only, readsFromR2 } from "./core/media-store.ts";

export const MAX_ATTACHMENT_FILES = 3;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
// Per-chunk fill: a comfortable margin under D1's 2,000,000-byte BLOB/row cap.
export const MAX_ATTACHMENT_CHUNK_BYTES = 1_900_000;
// Raw request ceiling covering all files plus multipart envelope overhead.
export const MAX_ATTACHMENT_REQUEST_BYTES = 3 * MAX_ATTACHMENT_BYTES + 512 * 1024;
const ATTACHMENT_FIELD = "images";

// Reads a post/reply creation body in either wire format, always returning the
// uniform { fields, files } shape the routes consume:
// - application/json: the pre-attachment behavior — the parsed object becomes
//   `fields`, `files` is empty.
// - multipart/form-data: `images` file parts validated per file (per-file size
//   cap, then a magic-byte sniff — the client's declared filename/type is
//   never trusted), all remaining text parts returned as string fields.
//
// Peak-buffering policy: a declared Content-Length above the request ceiling is
// rejected 413 BEFORE any body buffering. When a Content-Length is declared
// (every real browser/fetch client sends one, and the runtime's HTTP framing
// delivers exactly that many bytes, so the ceiling holds), formData() runs
// DIRECTLY on the request stream — no full-body copy first, cutting the old
// worst case from ~3x the upload (buffer + form + per-file bytes) to ~2x. When
// NO Content-Length is declared (chunked transfer, hostile or exotic), the
// ceiling cannot be asserted from framing, request.formData() would buffer the
// stream unbounded, and a 128 MiB isolate is not a safe place for that — so
// that branch keeps readLimitedBody's counted buffering as the cap. The JSON
// branch is unchanged.
// Throws the cap error when one more image/GIF would exceed the 3-item cap.
// One validated upload from readComposedBody, ready for insertAttachments.
export type ComposedFile = {
  readonly mime: string; readonly bytes: Uint8Array; readonly hash: string; readonly preApproved: boolean;
  readonly width: number | null; readonly height: number | null;
};
// One approved library GIF, attached by reference.
export type GifEntry = { readonly id: unknown; readonly hash: unknown; readonly mime: unknown; readonly file: false };
type ComposeOptions = { readonly replayPostId?: unknown; readonly autoApprove?: boolean; readonly uploaderId?: number; readonly jsonBytes?: number | undefined };
type Row = Readonly<Record<string, unknown>>;

function assertAttachmentRoom(alreadyTaken: number): void {
  if (alreadyTaken >= MAX_ATTACHMENT_FILES) {
    throw new HttpError(400, "attach up to " + MAX_ATTACHMENT_FILES + " images and GIFs.");
  }
}

export async function readComposedBody(request: Request, env: Env, options: ComposeOptions = {}) {
  if (!isMultipartRequest(request)) {
    // JSON bodies carry library-gif references as an array; the multipart
    // path carries repeatable gifIds text fields — both resolve the same.
    const parsed = await readJson(request, options.jsonBytes);
    const gifIds = Array.isArray(parsed.gifIds) ? parsed.gifIds.map(String) : [];
    // The count cap lives HERE, before any GIF rows resolve (the routes'
    // post-body checks were too late — resolution queries + intake work had
    // already run for an oversized set).
    if (gifIds.length > MAX_ATTACHMENT_FILES) {
      throw new HttpError(400, "attach up to " + MAX_ATTACHMENT_FILES + " images and GIFs.");
    }
    const gifEntries = await gifReferenceEntries(forumDb(env), gifIds, options.replayPostId);
    return { fields: parsed, files: [], gifIds, gifEntries };
  }

  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > MAX_ATTACHMENT_REQUEST_BYTES) {
    throw new HttpError(413, "that upload is too big.");
  }

  let form;
  if (declaredLength > 0) {
    // The common, framing-backed path: parse straight off the request stream.
    try {
      form = await request.formData();
    } catch {
      throw new HttpError(400, "couldn't read that upload.");
    }
  } else {
    // No declared length (chunked body): only the counted reader enforces the
    // ceiling, so buffer under it before parsing.
    const bufferedBody = await readLimitedBody(request, MAX_ATTACHMENT_REQUEST_BYTES);
    try {
      form = await new Request(request.url, {
        method: "POST",
        headers: request.headers,
        body: bufferedBody,
      }).formData();
    } catch {
      throw new HttpError(400, "couldn't read that upload.");
    }
  }

  const fields: Record<string, unknown> = {};
  const files: ComposedFile[] = [];
  const gifIds: string[] = [];
  for (const entry of form.entries()) {
    const [name, value] = entry;
    if (name === ATTACHMENT_FIELD) {
      if (typeof value === "string") continue;
      // Wave 31: refuse the over-cap part BEFORE reading, sanitizing, hashing
      // and looking it up — the post-loop gate alone let one request drive a
      // D1 lookup per tiny image inside the byte ceiling.
      assertAttachmentRoom(files.length + gifIds.length);
      if (value.size > MAX_ATTACHMENT_BYTES) {
        throw new HttpError(413, "each image has to be 10 MiB or smaller.");
      }
      // `.poly` worlds (2 MB cap) ride the same field and the same review
      // queue; the name picks the path, the bytes still have to agree.
      if (isPolyWorldName(value.name)) {
        files.push(await readPolyWorld(env, value, options));
        continue;
      }
      const bytes = new Uint8Array(await value.arrayBuffer());
      const mime = sniffImageMime(bytes);
      if (!mime) {
        throw new HttpError(400, "only JPEG, PNG, WebP and GIF images can be attached.");
      }
      // Polyglot/metadata defense: strip text-carrying segments (JPEG APPn/COM,
      // PNG tEXt/iTXt/EXIF, GIF comments, WebP EXIF/XMP) and any payload
      // appended after the image's logical end, and require valid structure.
      // inspectImageUpload adds the authoritative second opinion (file-type
      // must agree with the sniff) and reads width/height from the header.
      const inspected = await inspectImageUpload(bytes);
      if (!inspected) {
        throw new HttpError(400, "couldn't read that image. try saving it again and re-uploading?");
      }
      const clean = inspected.bytes;
      // v2.5 dedup + auto-approve: identical SANITIZED bytes to previously
      // approved content skip moderation, but direct file uploads still get
      // their own chunks. Hashing the clean bytes means the same image with
      // junk appended dedups to the same canonical hash.
      const hash = await sha256Hex(clean);
      // TAKE IT DOWN (migration 0129): bytes removed under a request can't
      // be posted again, by anyone.
      if (await isRemovedUpload(forumDb(env), inspected)) throw new HttpError(400, REMOVED_IMAGE_MESSAGE);
      await assertUploadScanned(env, inspected, { source: "attachment", uploaderId: options.uploaderId ?? null });
      const canonical = await lookupCanonicalByHash(forumDb(env), hash);
      // options.autoApprove: the author is an admin or the owner, so the
      // upload skips the review queue (insertAttachments still refuses
      // approval for a revoked hash).
      files.push({
        mime, bytes: clean, hash, preApproved: Boolean(canonical) || options.autoApprove === true,
        width: inspected.width, height: inspected.height,
      });
    } else if (name === GIF_FIELD) {
      // Library GIFs attach BY REFERENCE (v2.5): repeatable gifIds text
      // fields; only ids resolving to an APPROVED gif pass — anything else
      // is a 400 (a pending/rejected gif cannot be attached).
      assertAttachmentRoom(files.length + gifIds.length);
      gifIds.push(String(value));
    } else if (typeof value === "string") {
      fields[name] = value;
    }
  }
  // Same gate for the multipart branch (review finding — the routes checked
  // files + gifIds only AFTER the whole body was parsed and sanitized).
  if (files.length + gifIds.length > MAX_ATTACHMENT_FILES) {
    throw new HttpError(400, "attach up to " + MAX_ATTACHMENT_FILES + " images and GIFs.");
  }
  const gifEntries = await gifReferenceEntries(forumDb(env), gifIds, options.replayPostId);
  return { fields, files, gifIds, gifEntries };
}

// One `.poly` world part, checked (size, opening bytes, TAKE IT DOWN list)
// and hashed like an image; it has no dimensions and no metadata to strip.
async function readPolyWorld(env: Env, value: File, options: ComposeOptions): Promise<ComposedFile> {
  if (value.size > MAX_POLY_WORLD_BYTES) {
    throw new HttpError(413, "each world file has to be 2 MB or smaller.");
  }
  const bytes = new Uint8Array(await value.arrayBuffer());
  if (!sniffPolyWorld(bytes)) {
    throw new HttpError(400, "that .poly file doesn't look like a world.");
  }
  const hash = await sha256Hex(bytes);
  if (await isNciiBlockedHash(forumDb(env), hash)) throw new HttpError(400, "this file can't be posted here.");
  const canonical = await lookupCanonicalByHash(forumDb(env), hash);
  return {
    mime: POLY_WORLD_MIME, bytes, hash,
    preApproved: Boolean(canonical) || options.autoApprove === true,
    width: null, height: null,
  };
}

// Egress for any stored attachment: worlds by their own rules, images by theirs.
function storedAttachmentResponse(bytes: Uint8Array, mime: unknown, cacheControl: string): Response | null {
  return mime === POLY_WORLD_MIME ? polyWorldResponse(bytes, cacheControl) : imageResponse(bytes, mime, cacheControl);
}

// Resolves library-gif ids to their approved rows ({ id, hash, mime } each):
// duplicates collapse, unknown/not-approved ids 400, and the count cap lives
// with the files' cap in readComposedBody.
async function gifReferenceEntries(db: ForumDb, gifIds: readonly string[], replayPostId: unknown = null): Promise<GifEntry[]> {
  const entries: GifEntry[] = [];
  const seen = new Set<string>();
  for (const raw of gifIds) {
    const id = String(raw);
    if (!/^([0-9a-f-]{36})$/.test(id)) throw new HttpError(400, "one of the GIFs you picked isn't available.");
    if (seen.has(id)) continue;
    seen.add(id);
    const gif = await db.prepare(
      "SELECT id, hash, mime FROM gifs WHERE id = ? AND status = 'approved' " +
      "AND EXISTS (SELECT 1 FROM gif_chunks c WHERE c.gif_id = gifs.id) " +
      "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = gifs.hash) " +
      "AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = gifs.hash) LIMIT 1",
    ).bind(id).first();
    if (!gif) {
      // Exact retries are identified before this parser runs. If the library
      // GIF was since revoked or removed, recover its immutable media identity
      // from the attachment row already committed to that same post. This is
      // only for fingerprint verification; the normal read path still filters
      // revoked media and no new post can use this fallback.
      const prior = replayPostId
        ? await db.prepare(
          "SELECT source_gif_id AS id, hash, mime FROM attachments " +
          "WHERE post_id = ? AND source_gif_id = ? AND source_kind = 'gif' LIMIT 1",
        ).bind(Number(replayPostId), id).first()
        : null;
      if (!prior) throw new HttpError(400, "one of the GIFs you picked isn't available.");
      entries.push({ id: prior.id, hash: prior.hash, mime: prior.mime, file: false });
      continue;
    }
    entries.push({ id: gif.id, hash: gif.hash, mime: gif.mime, file: false });
  }
  return entries;
}

// One metadata INSERT plus one attachment_chunks INSERT per chunk of each
// validated file, all riding in the same batch. New, unrecognized content is
// stored as kind='pending'; byte-identical direct uploads approved previously
// are stored as kind='approved' and own their chunks. Library GIF selections
// remain by-reference rows to the persistent approved GIF library. `db` is forumDb(env).
// SHA-256 hex of the validated bytes (v2.5): dedup + auto-approve identity.
// WebCrypto has no blake3; SHA-256 has no practical collision attack at any
// scale that matters — the owner picked the algorithm by constraint.
export async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Content-addressed lookup (v2.5): finds existing approved content by hash.
// Direct file uploads now store their own chunks; the serving fallback remains
// for library-GIF reference rows and legacy duplicates created before migration
// 0020. Returns { mime, id } or null.
export async function lookupCanonicalByHash(db: ForumDb, hash: unknown) {
  if (!hash) return null;
  const revoked = await db.prepare(
    "SELECT 1 FROM revoked_attachment_hashes WHERE hash = ? LIMIT 1",
  ).bind(hash).first();
  if (revoked) return null;
  const row = await db.prepare(
    "SELECT a.id, a.mime FROM attachments a WHERE a.hash = ? AND a.status = 'approved' " +
    "AND EXISTS (SELECT 1 FROM attachment_chunks c WHERE c.attachment_id = a.id AND c.kind = 'approved') " +
    "ORDER BY a.created_at ASC LIMIT 1",
  ).bind(hash).first();
  if (row) return { mime: row.mime, id: row.id, table: "attachments" };
  const gif = await db.prepare(
    "SELECT g.id, g.mime FROM gifs g WHERE g.hash = ? AND g.status = 'approved' LIMIT 1",
  ).bind(hash).first();
  if (gif) return { mime: gif.mime, id: gif.id, table: "gifs" };
  return null;
}

// `env` decides where the bytes go (MEDIA_STEP, api/core/media-store.ts):
// below step 2 (or with no env) D1 chunks only; at step 2-3 D1 chunks AND a
// verified R2 copy with its r2_attachment_objects row; at step 4 R2 only,
// with a zero-length marker chunk plus the ledger row in D1. A refused,
// failed or unverified R2 upload means D1 chunks and no ledger row.
export async function insertAttachments(
  db: ForumDb, postId: unknown, createdBy: unknown, files: readonly ComposedFile[], gifEntries: readonly GifEntry[] = [],
  env: Env | null = null,
) {
  if (files.length === 0 && gifEntries.length === 0) return [];
  const ids: string[] = [];
  const useStats: unknown[] = [];
  const referenceInsertIndexes: number[] = [];
  const now = nowSeconds();
  const statements: ForumStatement[] = [];
  for (const file of files) {
    const id = crypto.randomUUID();
    ids.push(id);
    // Content-addressed dedup (v2.5): byte-identical content approved before
    // bypasses re-moderation, but never storage. files carry { mime, bytes,
    // preApproved } from readComposedBody after checking the approved hash.
    const preApproved = Boolean(file.preApproved);
    statements.push(
      db.prepare(
        "INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) " +
          "SELECT ?, ?, ?, ?, CASE WHEN ? = 1 AND NOT EXISTS (" +
          "SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?) THEN 'approved' ELSE 'pending' END, ?, ?, ?, 'upload'",
      ).bind(id, postId, createdBy, now, preApproved ? 1 : 0, file.hash,
        createAvatarVersion(), file.mime, file.hash),
    );
    const dimensions = imageDimensionsStatement(db, file.hash, file);
    if (dimensions) statements.push(dimensions);
    const inR2 = env !== null && await storeUploadInR2(env, id, file.bytes, file.hash);
    if (inR2) statements.push(ledgerUpsert(db, id, file.bytes.length, file.hash));
    if (inR2 && env !== null && r2Only(env)) {
      statements.push(
        db.prepare(
          "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) " +
          "SELECT ?, CASE WHEN EXISTS (SELECT 1 FROM attachments WHERE id = ? AND status = 'approved') " +
          "THEN 'approved' ELSE 'pending' END, 0, X''",
        ).bind(id, id),
      );
      continue;
    }
    // Keep an independent byte set for every attachment, even when identical
    // bytes were approved before. The hash grants approval, not shared storage
    // lifetime: the original post or GIF may later be removed.
    for (let seq = 0, offset = 0; offset < file.bytes.length; seq += 1, offset += MAX_ATTACHMENT_CHUNK_BYTES) {
      statements.push(
        db.prepare(
          "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) " +
          "SELECT ?, CASE WHEN EXISTS (SELECT 1 FROM attachments WHERE id = ? AND status = 'approved') " +
          "THEN 'approved' ELSE 'pending' END, ?, ?",
        ).bind(id, id, seq, file.bytes.subarray(offset, offset + MAX_ATTACHMENT_CHUNK_BYTES)),
      );
    }
  }
  for (const gif of gifEntries) {
    const id = crypto.randomUUID();
    ids.push(id);
    useStats.push(gif.id);
    referenceInsertIndexes.push(statements.length);
    statements.push(
      db.prepare(
        "INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind, source_gif_id) " +
          "SELECT ?, ?, ?, ?, CASE WHEN EXISTS (" +
          "SELECT 1 FROM gifs g WHERE g.id = ? AND g.hash = ? AND g.mime = ? AND g.status = 'approved' " +
          "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = g.hash)) " +
          "THEN 'approved' ELSE 'invalid' END, ?, ?, ?, 'gif', ?",
      ).bind(id, postId, createdBy, now, gif.id, gif.hash, gif.mime,
        createAvatarVersion(), gif.mime, gif.hash, gif.id),
    );
  }
  // One all-or-nothing batch: a failure partway through intake can never leave
  // a partial set of attachment metadata or orphaned chunk rows behind.
  let results;
  try {
    results = await db.batch(statements);
  } catch (error) {
    // A selected library GIF may be revoked or rejected after validation but
    // before this batch runs. The reference INSERT deliberately emits an
    // invalid status in that case, tripping the attachments.status CHECK and
    // forcing D1 to roll back the entire batch (including direct-upload chunks).
    // Translate that specific guard failure to a retryable client conflict.
    if (/CHECK constraint failed: status IN/i.test(String((error as { readonly message?: unknown } | null | undefined)?.message || error))) {
      throw new HttpError(409, "one of the GIFs you picked isn't around anymore.");
    }
    throw error;
  }
  for (const index of referenceInsertIndexes) {
    if (!wroteRow(results[index])) {
      // Defensive fallback for DB adapters that don't enforce the schema's
      // status CHECK. Real D1 should fail the batch above, atomically.
      throw new HttpError(409, "one of the GIFs you picked isn't around anymore.");
    }
  }
  for (const gifId of useStats) {
    // Best-effort popularity counter; never a post precondition.
    try {
      await db.batch([
        db.prepare("UPDATE gifs SET use_count = use_count + 1 WHERE id = ?").bind(gifId),
      ]);
    } catch {
      /* popularity is display-only */
    }
  }
  return ids;
}

// THE one place an attachment's bytes are fetched. At step 3+ a row with a
// ledger row reads R2 first; `r2Size` is the ledger size when the caller's
// row query already joined it (null: no ledger row), undefined to look it up
// here. Everything else, and any R2 refusal or miss, reads the D1 chunk set
// of `kind` (a D1 read for a row with a ledger row counts as a fallback).
// Below step 3, a set that holds only the marker is read from R2, so stepping
// back from 4 keeps serving while the restore job runs.
export async function attachmentBytes(env: Env, attachmentId: unknown, kind: string, r2Size?: unknown): Promise<Uint8Array | null> {
  const db = forumDb(env);
  if (readsFromR2(env)) {
    const size = r2Size === undefined ? await ledgerSize(db, attachmentId) : r2Size == null ? null : Number(r2Size);
    if (size !== null) {
      const fromR2 = await readAttachmentFromR2(env, attachmentId, size);
      if (fromR2) return fromR2;
      await noteR2(env, "fallback");
    }
  }
  const fromD1 = await assembledChunkBytes(db, attachmentId, kind);
  if (fromD1 || readsFromR2(env) || !mediaBucket(env)) return fromD1;
  const marker = await db.prepare(
    "SELECT o.size FROM r2_attachment_objects o JOIN attachment_chunks c ON c.attachment_id = o.attachment_id " +
    "WHERE o.attachment_id = ? AND c.kind = ? LIMIT 1",
  ).bind(attachmentId, kind).first();
  return marker ? readAttachmentFromR2(env, attachmentId, Number(marker.size)) : null;
}

// Concatenates an attachment's chunk set in seq order (read as hex, the cheap
// way), or returns null when the set is empty or holds only the zero-length
// R2 marker (callers turn that into the shared 404 — a status whose bytes are
// missing must never serve, fail-safe either way).
async function assembledChunkBytes(db: ForumDb, attachmentId: unknown, kind: string): Promise<Uint8Array | null> {
  return joinedHexRows(
    db, "SELECT hex(data) AS h FROM attachment_chunks WHERE attachment_id = ? AND kind = ? ORDER BY seq", [attachmentId, kind],
  );
}

// At step 3+ the serving row query also carries the ledger size (one
// primary-key subquery), so attachmentBytes needs no second lookup.
function ledgerColumn(env: Env): string {
  return readsFromR2(env)
    ? ", (SELECT o.size FROM r2_attachment_objects o WHERE o.attachment_id = attachments.id) AS r2_size"
    : ", NULL AS r2_size";
}

// Serving — GET /api/attachments/:id?v=. An attachment is part of its post,
// so it follows the post's visibility (canViewPost, staff bypass):
// - approved, on a post a GUEST can read: served to anyone with year-long
//   immutable public caching — every URL carries its `?v=` version, which is
//   a cache buster only (mismatches or absence are never rejected or used as
//   an authorization gate);
// - approved, on a post a guest can't read (hidden, author banned, hidden or
//   banned ancestor): served only to viewers canViewPost lets through (staff),
//   with `private, no-store`, and the shared 404 to everyone else. The post
//   check runs live on every request, so a URL first fetched while the post
//   was public stops working here the moment it is hidden (copies a browser
//   already stored under the old public header are out of our reach);
// - pending: the pending chunk set only to the author or staff, with a
//   private five-minute cache.
// Rejected and unknown ids, and any non-rejected row whose required chunk set
// is empty, are a plain 404 — the endpoint never confirms an attachment's
// existence, much less serves half of one. Every path that isn't a public
// serve does the same database work (row, session, one canViewPost query),
// so timing doesn't tell an unknown id from a hidden post's attachment.
const ATTACHMENT_ID_ROUTE = /^\/api\/attachments\/([0-9a-f-]{36})$/;
const PRIVATE_ATTACHMENT_CACHE = "private, no-store";

async function handleAttachmentServingRoute(request: Request, env: Env, path: string, method: string) {
  const attachmentMatch = path.match(ATTACHMENT_ID_ROUTE);
  if (!attachmentMatch) return null;
  if (method !== "GET") throw new HttpError(405, "that method isn't supported.");

  const row = await forumDb(env).prepare(
    "SELECT a.id, a.status, a.created_by, a.mime, a.hash, a.r2_size, p.id AS post_id, p.author_id AS post_author_id, " +
    "p.visibility AS post_visibility, p.parent_id AS post_parent_id, " +
    "CASE WHEN p.id IS NOT NULL AND " + publicChainSql("p") + " THEN 1 ELSE 0 END AS guest_visible " +
    "FROM attachments a LEFT JOIN posts p ON p.id = a.post_id WHERE a.id = ? " +
    "AND (a.status <> 'approved' OR NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = a.hash)) " +
    "AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = a.hash) LIMIT 1",
  ).bind(attachmentMatch[1]).first();
  const approved = row && row.status === "approved" && row.mime ? row : null;
  // Only the bytes come from the edge cache; the row check above (approval,
  // revocation, the post's visibility) runs every time. Keyed by id + hash.
  const approvedBytes = (found: Row) => cachedImageResponse(
    request, `/__edge-cache/attachments/${found.id}/${found.hash || "none"}`,
    () => approvedAttachmentResponse(env, found),
  );
  if (approved && Number(approved.guest_visible) === 1) {
    const served = await approvedBytes(approved);
    if (served) return served;
    throw new HttpError(404, "couldn't find that attachment.");
  }

  const session = await readSession(request, env);
  const viewer = session && session.user;
  const post = approved && approved.post_id !== null && approved.post_id !== undefined
    ? { visibility: approved.post_visibility, author_id: approved.post_author_id, parent_id: approved.post_parent_id }
    : null;
  const allowed = await canViewPost(env, post, viewer);
  if (approved && allowed) {
    const served = await approvedBytes(approved);
    if (served) {
      // A cache hit carries the public header it was stored with; this
      // post isn't public, so nobody downstream may keep a copy.
      const headers = new Headers(served.headers);
      headers.set("Cache-Control", PRIVATE_ATTACHMENT_CACHE);
      return new Response(served.body, { status: 200, headers });
    }
  }
  if (row && row.status === "pending") {
    const isStaff = viewer && (viewer.role === "owner" || viewer.role === "admin");
    if (viewer && (viewer.id === Number(row.created_by) || isStaff)) {
      const bytes = await attachmentBytes(env, row.id, "pending", row.r2_size);
      if (bytes) {
        const response = storedAttachmentResponse(bytes, row.mime, "private, max-age=300");
        if (response) return response;
      }
    }
  }
  throw new HttpError(404, "couldn't find that attachment.");
}

// An approved attachment's bytes as a public, immutable image Response, or
// null (the caller's shared 404).
async function approvedAttachmentResponse(env: Env, row: Row) {
  let bytes = await attachmentBytes(env, row.id, "approved", row.r2_size);
  let mime = row.mime;
  if (!bytes) {
    // Content-addressed dedup (v2.5): a deduplicated approved row stores no
    // bytes — its hash resolves the canonical byte-set (an older approved
    // attachment's chunks or an approved marketplace GIF). A vanished
    // canonical (its source was deleted later) is a 404 — fail-safe.
    const canonical = row.hash
      ? await lookupCanonicalByHash(forumDb(env), row.hash)
      : null;
    if (canonical) {
      bytes = canonical.table === "gifs"
        ? await gifBytes(env, canonical.id)
        : await attachmentBytes(env, canonical.id, "approved");
      mime = canonical.mime;
    }
  }
  if (!bytes) return null;
  // Egress re-verification: the bytes' magic signature must still match the
  // claimed MIME, and the response carries the defensive header set (sniffed
  // Content-Type, nosniff, Content-Disposition). Mismatch is fail-safe — the
  // shared 404, never a best-guess serve.
  return storedAttachmentResponse(bytes, mime, "public, max-age=31536000, immutable");
}

// mod desk for pending attachments: the oldest-first queue, then the
// approve/reject decisions. Role gates and the ban check mirror the avatar
// moderation routes in api/moderation.ts. There is no size column; the queue
// computes sizeBytes in SQL from SUM(length(c.data)) over the pending chunks
// (and chunkCount alongside it for display). Unlike the avatar desk, a
// non-pending or unknown id is a 404 (the endpoint never confirms whether a
// rejected/unknown attachment exists), approval relabels the pending chunks
// kind='approved' in place alongside the status flip (two statements, one
// batch), rejection DELETEs the row entirely so its chunks cascade, and
// approval bumps to a NEW random version so the approved attachment's public
// URL cache-busts away from the pending version it had been serving under.
const ATTACHMENT_MODERATION_ROUTE =
  /^\/api\/admin\/attachments\/([0-9a-f-]{36})\/(approve|reject)$/;

// The desk's size_bytes/chunk_count. R2-held bytes (0142) leave one
// zero-length marker chunk; then (at any step) the size and chunk count come
// from the ledger's stored size, as D1 would have chunked it. Without MEDIA
// the ledger table may not exist yet, so it isn't named.
function deskSizeColumns(env: Env): string {
  if (!mediaBucket(env)) return "SUM(length(c.data)) AS size_bytes, COUNT(c.seq) AS chunk_count ";
  const stored = "COALESCE((SELECT o.size FROM r2_attachment_objects o WHERE o.attachment_id = a.id), 0)";
  return "CASE WHEN SUM(length(c.data)) > 0 THEN SUM(length(c.data)) ELSE " + stored + " END AS size_bytes, " +
    "CASE WHEN SUM(length(c.data)) > 0 THEN COUNT(c.seq) ELSE (" + stored + " + " + (MAX_ATTACHMENT_CHUNK_BYTES - 1) +
    ") / " + MAX_ATTACHMENT_CHUNK_BYTES + " END AS chunk_count ";
}

async function handleAttachmentAdminRoutes(request: Request, env: Env, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/attachments" && method === "GET") {
    await requireStaff(request, env, false);
    const result = await db.prepare(
      "SELECT a.id, a.post_id, a.mime, a.created_at, u.username AS uploader, " +
        deskSizeColumns(env) +
        "FROM attachments a JOIN users u ON u.id = a.created_by " +
        "LEFT JOIN attachment_chunks c ON c.attachment_id = a.id AND c.kind = 'pending' " +
        // Legacy debris: a metadata row committed before the intake was made
        // fully batched can exist with zero chunk rows. It can never preview
        // (its bytes are gone), so the desk omits it rather than serving a
        // queue item every action 404s.
        "WHERE a.status = 'pending' AND EXISTS " +
        "(SELECT 1 FROM attachment_chunks pc WHERE pc.attachment_id = a.id AND pc.kind = 'pending') " +
        "GROUP BY a.id ORDER BY a.created_at ASC LIMIT 100",
    ).bind().all();
    return json({
      attachments: (result.results || []).map((row) => ({
        id: row.id,
        postId: Number(row.post_id),
        uploader: row.uploader,
        mime: row.mime,
        sizeBytes: Number(row.size_bytes),
        chunkCount: Number(row.chunk_count),
        createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
      })),
    });
  }

  const moderationMatch = path.match(ATTACHMENT_MODERATION_ROUTE);
  if (!moderationMatch || method !== "POST") return null;

  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  const attachmentId = moderationMatch[1];
  if (moderationMatch[2] === "approve") {
    // One all-or-nothing batch: the status flip (with a fresh random version so
    // the public URL cache-busts off the pending one) and the pending→approved
    // chunk relabel succeed or fail together. The changes guard reads back the
    // batch's first result, 404-ing a non-pending or unknown id.
    const pending = await db.prepare(
      "SELECT id, hash FROM attachments WHERE id = ? AND status = 'pending'",
    ).bind(attachmentId).first();
    if (!pending) throw new HttpError(404, "couldn't find that attachment.");
    // Approving would lift the hash's revocation; removed-under-TAKE-IT-DOWN
    // bytes must stay down, so reject is the only way out for these.
    if (await isNciiBlockedHash(db, pending.hash)) throw new HttpError(409, REMOVED_IMAGE_MESSAGE);
    const results = await db.batch([
      db.prepare(
        "UPDATE attachments SET status = 'approved', version = ? WHERE id = ? AND status = 'pending'",
      ).bind(createAvatarVersion(), attachmentId),
      db.prepare(
        "UPDATE attachment_chunks SET kind = 'approved' WHERE attachment_id = ? AND kind = 'pending'",
      ).bind(attachmentId),
      db.prepare(
        "DELETE FROM revoked_attachment_hashes WHERE hash = " +
        "(SELECT hash FROM attachments WHERE id = ? AND status = 'approved')",
      ).bind(attachmentId),
    ]);
    if (!wroteRow(results[0])) {
      throw new HttpError(404, "couldn't find that attachment.");
    }
    return json({ approved: true, id: attachmentId });
  }

  // Reject: 'rejected' is terminal with no bytes left behind — the row is
  // DELETEd and the FK cascade removes its chunks. The guard admits BOTH
  // pending AND approved statuses: an approved row also needs a removal path
  // when a mod reconsiders an approval (rejected ids are terminal and
  // unknown ids never existed → both are the same 404). Browser/CDN caches
  // that already hold the previously served bytes keep them until they expire;
  // that is a documented out of scope here.
  const target = await db.prepare(
    "SELECT hash, status FROM attachments WHERE id = ? AND status IN ('pending', 'approved')",
  ).bind(attachmentId).first();
  if (!target) throw new HttpError(404, "couldn't find that attachment.");
  if (target.status === "approved" && target.hash) {
    await db.batch([
      db.prepare(
        "INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, ?, ?) " +
        "ON CONFLICT(hash) DO UPDATE SET revoked_at = excluded.revoked_at, revoked_by = excluded.revoked_by",
      ).bind(target.hash, nowSeconds(), session.user.id),
      db.prepare("DELETE FROM attachments WHERE hash = ? AND status = 'approved'").bind(target.hash),
      db.prepare("DELETE FROM gifs WHERE hash = ? AND status = 'approved'").bind(target.hash),
    ]);
  } else {
    // The row was pending when read above. Fence the delete to that exact
    // state: if a concurrent approval wins first, do not silently delete an
    // approved row without recording a hash tombstone and removing duplicates.
    const deleted = await db.batch([
      db.prepare("DELETE FROM attachments WHERE id = ? AND status = 'pending'").bind(attachmentId),
    ]);
    if (!wroteRow(deleted[0])) {
      throw new HttpError(409, "that attachment changed while you were moderating it. reload the queue and try again.");
    }
  }
  return json({ rejected: true, id: attachmentId });
}

export async function handleAttachmentRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const serving = await handleAttachmentServingRoute(request, env, path, method);
  if (serving) return serving;
  const admin = await handleAttachmentAdminRoutes(request, env, path, method);
  if (admin) return admin;
  return null;
}

// Read-side metadata for serialized posts, shared by the feed, replies, and
// detail paths in api/posts.ts. ONE batched lookup (post_id IN (…)) resolves
// a whole page — never a per-post query. Viewer semantics mirror
// handleAttachmentRoutes above: approved rows are visible to everyone
// (awaiting: false); pending rows are visible ONLY to the uploading account
// or a mod/admin (awaiting: true) and are omitted ENTIRELY for everyone
// else, so a pending upload cannot leak even its existence through metadata;
// rejected rows (deleted since 0004, checked defensively anyway) are omitted
// for everyone. Returns a Map<postId, Array<
// { id, status, mime, version, awaiting }>>; ids without visible rows are
// simply absent — callers serialize an empty array, never null/undefined.
export async function attachmentRowsForView(
  db: ForumDb, postIds: readonly unknown[], viewer: { readonly id?: unknown; readonly role?: unknown } | null | undefined,
): Promise<Map<unknown, Record<string, unknown>[]>> {
  const byPost = new Map();
  if (!Array.isArray(postIds) || postIds.length === 0) return byPost;
  const ids = [...new Set(postIds.map(Number))];
  // Not bound: a full reply page plus its parent is 101 ids, and D1 takes at
  // most 100 bound parameters per query.
  const result = await db.prepare(
    "SELECT id, post_id, status, created_by, version, mime, " +
      // Migration 0080: header width/height by content hash (null when the
      // intake predates it or the header carried none).
      "(SELECT d.width FROM image_dimensions d WHERE d.hash = attachments.hash) AS width, " +
      "(SELECT d.height FROM image_dimensions d WHERE d.hash = attachments.hash) AS height " +
      "FROM attachments WHERE post_id IN (" + intList(ids) + ") " +
      "AND (status <> 'approved' OR NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = attachments.hash)) " +
      // Byte-existence filter (2026-11-19 full-DB read found legacy debris: a
      // metadata row committed before intake was fully batched can carry zero
      // chunk rows — the bytes are gone and cannot be recovered). Serializing
      // such a row hands the client a broken <img> forever: the row's id
      // already 404s on the serving route, so the metadata read omits it too.
      // A row stays when either its byte set exists in the kind its status
      // serves from, or (approved rows only, matching the serving fallback) a
      // same-hash canonical still owns resolvable bytes. Library-GIF
      // reference rows carry zero chunks by design and stay via that
      // canonical arm.
      "AND (EXISTS (SELECT 1 FROM attachment_chunks sc WHERE sc.attachment_id = attachments.id AND sc.kind = attachments.status) " +
      "OR (attachments.status = 'approved' AND (EXISTS (" +
      "SELECT 1 FROM attachments sa JOIN attachment_chunks sac ON sac.attachment_id = sa.id AND sac.kind = 'approved' " +
      "WHERE sa.hash = attachments.hash AND sa.status = 'approved') " +
      "OR EXISTS (SELECT 1 FROM gifs sg JOIN gif_chunks sgc ON sgc.gif_id = sg.id " +
      "WHERE sg.hash = attachments.hash AND sg.status = 'approved')))) " +
      // Deterministic strip order: attachments carry created_at (intake sets
      // it; several uploads in one post share the same intake second, so id
      // UUID breaks ties — stable even as row ordering never matters to
      // correctness but must not shuffle between reads).
      "ORDER BY created_at ASC, id ASC",
  ).all();
  const isStaff = Boolean(viewer &&
    (viewer.role === "owner" || viewer.role === "admin"));
  const viewerId = viewer ? Number(viewer.id) : NaN;
  for (const row of result.results || []) {
    if (row.status === "rejected") continue;
    const visible = row.status === "approved" ||
      (Boolean(viewer) && (isStaff || Number(row.created_by) === viewerId));
    if (!visible) continue;
    const postId = Number(row.post_id);
    const rows = byPost.get(postId) || [];
    rows.push({
      id: row.id,
      status: row.status,
      mime: row.mime,
      version: row.version,
      awaiting: row.status === "pending",
      width: row.width ?? null,
      height: row.height ?? null,
    });
    byPost.set(postId, rows);
  }
  return byPost;
}
