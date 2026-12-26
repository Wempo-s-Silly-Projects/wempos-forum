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

// Pages of a list are addressed by cursors, never offsets.
//   activity: "<pinned 0|1>_<seconds>_<id>" (pinned first, then newest
//             activity), or the older "<seconds>_<id>".
//   score:    "<likes - dislikes>_<id>".

/** @returns {{ rank?: number, seconds: number, id: number } | null} */
export function parseActivityCursor(raw) {
  if (typeof raw !== "string") return null;
  const ranked = /^([01])_([0-9]{1,10})_([0-9]{1,10})$/.exec(raw);
  if (ranked) return { rank: Number(ranked[1]), seconds: Number(ranked[2]), id: Number(ranked[3]) };
  const plain = /^([0-9]{1,10})_([0-9]{1,10})$/.exec(raw);
  return plain ? { seconds: Number(plain[1]), id: Number(plain[2]) } : null;
}

export function encodeActivityCursor(row) {
  const rank = row.pinned_at === null || row.pinned_at === undefined ? "1" : "0";
  return rank + "_" + Number(row.last_activity_at) + "_" + Number(row.id);
}

/** @returns {{ score: number, id: number } | null} */
export function parseScoreCursor(raw) {
  if (typeof raw !== "string") return null;
  const match = /^(-?[0-9]{1,10})_([0-9]{1,10})$/.exec(raw);
  return match ? { score: Number(match[1]), id: Number(match[2]) } : null;
}

export function encodeScoreCursor(row) {
  return (Number(row.like_count) - Number(row.dislike_count)) + "_" + Number(row.id);
}
