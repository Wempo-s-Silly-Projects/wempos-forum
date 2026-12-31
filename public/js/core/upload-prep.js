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

// Before a picture leaves the browser: it has to really be a picture, a photo
// is made smaller, and what the camera wrote in it (where it was taken) goes.
// The server checks and strips again; this is so it never leaves the device.
import { t } from "./i18n.js";

export const MAX_SIDE_PX = 2560;
export const MAX_MB = 2;
export const AVATAR_MAX_MB = 1;
export const IMAGE_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp", "image/gif"]);

/** Polytoria's world files. A browser knows no type for them, so the name decides. */
export const WORLD_ENDING = ".poly";
export const isPolyWorld = (name) => String(name ?? "").trim().toLowerCase().endsWith(WORLD_ENDING);

const JPEG_QUALITY = 0.85;
const MAX_TRIES = 4;
const HEADER_BYTES = 12;

/** The type a file really is, from its first bytes; its name and claimed type don't count. */
export function imageTypeOf(bytes) {
  if (bytes.length < HEADER_BYTES) return null;
  const text = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 3) === "\xff\xd8\xff") return "image/jpeg";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  return ["GIF87a", "GIF89a"].includes(text(0, 6)) ? "image/gif" : null;
}

const typeOf = async (blob) => imageTypeOf(new Uint8Array(await blob.slice(0, HEADER_BYTES).arrayBuffer()));

// Each library only comes when a picture is really being sent. Tests bring their own.
const LIBRARIES = Object.freeze({
  // It has a worker of its own, but that one loads itself from somewhere else.
  shrink: async (file, options) => (await import("/js/vendor/browser-image-compression.mjs")).default(file, { ...options, useWebWorker: false }),
  isAnimated: async (buffer) => (await import("/js/vendor/is-animated/index.mjs")).default(buffer),
  placeIn: async (buffer) => (await import("/js/vendor/exifr/lite.esm.mjs")).gps(buffer),
});

async function tellsWhere(file, placeIn) {
  try {
    const place = await placeIn(await file.arrayBuffer());
    return Number.isFinite(place?.latitude) && Number.isFinite(place?.longitude);
  } catch {
    // Nothing in it that can be read.
    return false;
  }
}

/**
 * The file to upload: smaller and without the camera's notes, or the original
 * when it moves (redrawing would stop it) or can't be redrawn. Throws an error
 * to show when it isn't a picture, or when a photo would tell where it was taken.
 *   accept: allowed types. maxSizeMB: aim for this. wrongType(name): another error text.
 */
export async function prepareImageUpload(file, options = {}) {
  const { accept = IMAGE_TYPES, maxSizeMB = MAX_MB, wrongType = (name) => t("attachments.wrongType", { name }) } = options;
  const { shrink, isAnimated, placeIn } = { ...LIBRARIES, ...options };
  const type = await typeOf(file);
  if (!type || !accept.includes(type)) throw new Error(wrongType(file.name));
  if (type === "image/gif") return file;

  try {
    if (type !== "image/jpeg" && await isAnimated(await file.arrayBuffer())) return file;
    const smaller = await shrink(file, {
      maxWidthOrHeight: MAX_SIDE_PX, maxSizeMB, preserveExif: false, initialQuality: JPEG_QUALITY, maxIteration: MAX_TRIES, fileType: type,
    });
    const newType = await typeOf(smaller);
    if (accept.includes(newType)) return new File([smaller], file.name, { type: newType, lastModified: file.lastModified });
  } catch {
    // No canvas, a picture the browser can't open, or no library: the original it is.
  }
  if (type === "image/jpeg" && await tellsWhere(file, placeIn)) throw new Error(t("attachments.locationKept", { name: file.name }));
  return file;
}

/** Several, in order. One that's refused stops them all, so nothing is half sent. A world goes as it is. */
export async function prepareImageUploads(files, options = {}) {
  const ready = [];
  for (const file of files ?? []) ready.push(isPolyWorld(file.name) ? file : await prepareImageUpload(file, options));
  return ready;
}
