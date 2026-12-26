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

import { t, tn } from "./i18n.ts";
// Pure, DOM-free helpers for post/reply image attachments (plan Task 7).
// Both helpers are safe to import under node --test: no document access, and
// Node 22 (like every browser) ships File and FormData globals.

// Matches the server contract readComposedBody enforces (MAX_ATTACHMENT_FILES /
// MAX_ATTACHMENT_BYTES in api/attachments.ts — 10 MiB since attachment bytes
// are chunked in D1) so the client can reject bad choices up front instead of
// discovering them in a 400/413 round trip. The server still validates
// everything; these are convenience limits only.
const COMPOSER_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";
// `.poly` world files (Polytoria) ride the same picker; browsers give them no
// MIME type, so the name decides (the server still checks the bytes).
export const COMPOSER_ACCEPT = COMPOSER_IMAGE_ACCEPT + ",.poly";
export const MAX_COMPOSER_FILES = 3;
export const MAX_COMPOSER_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_COMPOSER_FILE_BYTES_LABEL = "10 MiB"; // i18n-ignore
// Mirrors MAX_POLY_WORLD_BYTES in constants.ts (pinned by tests/polytoria-preview.test.ts).
export const MAX_COMPOSER_WORLD_BYTES = 2 * 1024 * 1024;
export const MAX_COMPOSER_WORLD_BYTES_LABEL = "2 MB"; // i18n-ignore
const COMPOSER_IMAGE_TYPES = Object.freeze(COMPOSER_IMAGE_ACCEPT.split(","));
const POLY_WORLD_NAME = /\.poly$/i;

export const isComposerWorldFile = (file: { name?: unknown } | null | undefined): boolean =>
  POLY_WORLD_NAME.test(String(file?.name ?? "").trim());

// Wave 30: pasted or dropped files skip the picker's accept filter, so the
// type check lives here beside the size and count caps — every route into the
// composer (picker, paste, drop) shares one gate. The server still sniffs the
// bytes; this only spares a doomed round trip.
export const isComposerImageType = (file: { type?: unknown } | null | undefined): boolean =>
  COMPOSER_IMAGE_TYPES.includes(String(file?.type ?? "").toLowerCase());

// Folds a picker selection into the composer's chosen list. Oversized choices
// are refused (with a per-file notice) and the 3-file cap is enforced with a
// notice rather than silently truncating, so the user can free a slot
// deliberately. Never mutates currentFiles; never throws.
export function addComposerFiles(
  currentFiles: Iterable<File> | null | undefined,
  pickedFiles: Iterable<File> | null | undefined,
): { files: File[]; notices: string[] } {
  const files = [...(currentFiles ?? [])];
  const notices: string[] = [];
  for (const picked of pickedFiles ?? []) {
    const world = isComposerWorldFile(picked);
    if (!world && !isComposerImageType(picked)) {
      notices.push(t("attachments.wrongType", { name: picked.name }));
    } else if (world && picked.size > MAX_COMPOSER_WORLD_BYTES) {
      notices.push(t("attachments.worldTooLarge", { name: picked.name, limit: MAX_COMPOSER_WORLD_BYTES_LABEL }));
    } else if (picked.size > MAX_COMPOSER_FILE_BYTES) {
      notices.push(
        t("attachments.tooLarge", { name: picked.name, limit: MAX_COMPOSER_FILE_BYTES_LABEL }),
      );
    } else if (files.length >= MAX_COMPOSER_FILES) {
      notices.push(
        tn("attachments.tooMany", MAX_COMPOSER_FILES, { name: picked.name }),
      );
    } else {
      files.push(picked);
    }
  }
  return { files, notices };
}

// Builds the request body a post/reply composer submits through api():
// - files present → multipart/form-data (repeatable "images" parts plus the
//   "body" text field Task 3's server accepts); api()
//   leaves FormData bodies alone (no JSON Content-Type).
// - no files → the exact pre-attachment JSON payload, byte-identical to what
//   the composers produced before attachments existed.
// - board (v2.4.1): the Suggestions composer tags root posts with their board
//   (JSON key / multipart text part, only when set). Replies never send one —
//   the server derives their board from the thread root.
/** A composer post body: JSON when there is nothing to upload, multipart when there is. */
export type ComposerBody =
  | { multipart: false; body: { body: string; board?: string } }
  | { multipart: true; body: FormData };

export function buildComposerBody({ body, files = [], gifs = [], board }: {
  body: string;
  files?: File[];
  gifs?: string[];
  board?: string | null;
}): ComposerBody {
  // GIF references (v2.5): selected library gifs ride EITHER payload shape as
  // gifIds (repeatable fields in the multipart form; an array in JSON).
  if ((!Array.isArray(files) || files.length === 0) && (!Array.isArray(gifs) || gifs.length === 0)) {
    const payload: { body: string; board?: string } = { body };
    if (board) payload.board = board;
    return { multipart: false, body: payload };
  }
  const form = new FormData();
  form.append("body", body);
  if (board) form.append("board", board);
  for (const file of files) form.append("images", file, file.name);
  for (const gifId of Array.isArray(gifs) ? gifs : []) form.append("gifIds", gifId);
  return { multipart: true, body: form };
}

// Serving URL for one attachment metadata row ({ id, version }) from the post
// payloads Task 5 serializes. Approved rows are public with a year of
// immutable cache keyed by version; pending rows serve the author/mod
// under the same URL shape (private short cache).
export const attachmentUrl = (attachment: { id: number | string; version: number | string }): string =>
  `/api/attachments/${attachment.id}?v=${encodeURIComponent(attachment.version)}`;
