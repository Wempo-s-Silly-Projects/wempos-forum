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

// The pictures somebody adds to what they write: which ones are fine, and how
// they travel with the text. The server checks everything again; this only
// saves a wasted upload. (upload-prep.js makes them smaller, on sending.) A
// Polytoria world (a .poly file) counts as one of them.
import { t, tn } from "./i18n.js";
import { moduleOptedIn } from "./site.js";
import { IMAGE_TYPES, isPolyWorld } from "./upload-prep.js";

export const MAX_PICTURES = 3;
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
const MAX_PICTURE_SIZE = "10 MiB";
const MAX_WORLD_BYTES = 2 * 1024 * 1024;
const MAX_WORLD_SIZE = "2 MB";

/** Does the owner let .poly files in right now? */
export const takesWorlds = () => moduleOptedIn("poly-worlds");

function refusal({ type, size, name }, count) {
  if (isPolyWorld(name) && takesWorlds()) {
    if (size > MAX_WORLD_BYTES) return t("attachments.worldTooLarge", { name, limit: MAX_WORLD_SIZE });
  } else if (!IMAGE_TYPES.includes(String(type).toLowerCase())) return t("attachments.wrongType", { name });
  else if (size > MAX_PICTURE_BYTES) return t("attachments.tooLarge", { name, limit: MAX_PICTURE_SIZE });
  return count >= MAX_PICTURES ? tn("attachments.tooMany", MAX_PICTURES, { name }) : null;
}

/**
 * Picked, pasted or dropped files go through here: { files, notices }, a
 * notice for each one left out. taken: places something else already uses.
 */
export function addPictures(current, picked, taken = 0) {
  const files = [...current];
  const notices = [];
  for (const file of picked) {
    const why = refusal(file, files.length + taken);
    if (why) notices.push(why);
    else files.push(file);
  }
  return { files, notices };
}

/** What api() sends for a post or reply: plain JSON, or a form as soon as there's a picture or a library GIF. */
export function uploadBody({ body, board, files = [], gifs = [], descriptions, descriptionDrafts }) {
  if (!files.length && !gifs.length) return board ? { body, board } : { body };
  const form = new FormData();
  form.append("body", body);
  if (board) form.append("board", board);
  for (const file of files) form.append("images", file, file.name);
  for (const id of gifs) form.append("gifIds", id);
  // A form only carries text, so the lists go as JSON.
  if (descriptions) form.append("descriptions", JSON.stringify(descriptions));
  if (descriptionDrafts) form.append("descriptionDrafts", JSON.stringify(descriptionDrafts));
  return form;
}
