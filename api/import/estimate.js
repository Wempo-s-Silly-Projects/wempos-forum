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

// What the owner reads before saying go: how many days it takes with the rows
// a free forum may write in a day, and whether it all fits.
import { DAILY_ROWS, databaseBytes, MAX_DATABASE_BYTES, ROWS, searchIndexOn } from "./budget.js";

const TEXT_BYTES_PER_POST = 700; // the text and what the indexes keep of it, roughly
const CHUNK_BYTES = 1_900_000; // how pictures are cut up (core/images.js)
const MB = 1024 * 1024;

/** `summary` is a scan's (source.js). `dbBytes` may be null: nobody knows. */
export function estimateImport({ posts, images, imageBytes, members, places, missing }, { searchOn, dbBytes }) {
  // Counted as replies. The start of a topic costs about the same.
  const perPost = ROWS.post + ROWS.replyTally + ROWS.map + (searchOn ? ROWS.searchPerPost : 0);
  const chunks = places.reduce((sum, place) => sum + Math.ceil(place.imageBytes / CHUNK_BYTES), 0);
  const listed = Object.values(missing).reduce((sum, count) => sum + (Number(count) || 0), 0);
  const rows = posts * perPost + images * (ROWS.attachment + ROWS.dimensions) + Math.max(chunks, images) * ROWS.chunk +
    members * (ROWS.user + ROWS.member) + places.length * (ROWS.tag + ROWS.place + ROWS.missing) + listed * ROWS.missing;
  const total = (dbBytes ?? 0) + posts * TEXT_BYTES_PER_POST + imageBytes;
  const leftOut = Math.max(0, Math.min(imageBytes, total - MAX_DATABASE_BYTES));
  return {
    rows, days: Math.max(1, Math.ceil(rows / DAILY_ROWS)), fits: total <= MAX_DATABASE_BYTES,
    leftOutMb: Math.ceil(leftOut / MB), imageMb: Math.round(imageBytes / MB),
  };
}

export const estimateHere = async (env, database, summary) =>
  estimateImport(summary, { searchOn: await searchIndexOn(env), dbBytes: await databaseBytes(database) });
