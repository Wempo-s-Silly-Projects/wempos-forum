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

/* global Buffer */
// Line-by-line file reading. A run's recordings can pass 512 MB, the longest
// string JavaScript allows, so nothing here ever holds a whole file as text.
import { closeSync, openSync, readSync, writeSync } from "node:fs";

const CHUNK_BYTES = 1 << 20;
const NEWLINE = 10;

export function* readLines(file) {
  const fd = openSync(file, "r");
  const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
  let parts = [];
  try {
    for (;;) {
      const size = readSync(fd, chunk, 0, CHUNK_BYTES, null);
      if (size === 0) break;
      let start = 0;
      for (let end = chunk.indexOf(NEWLINE); end >= 0 && end < size; end = chunk.indexOf(NEWLINE, start)) {
        parts.push(Buffer.from(chunk.subarray(start, end)));
        const line = Buffer.concat(parts).toString("utf8");
        parts = [];
        start = end + 1;
        if (line) yield line;
      }
      if (start < size) parts.push(Buffer.from(chunk.subarray(start, size)));
    }
    const last = Buffer.concat(parts).toString("utf8");
    if (last) yield last;
  } finally {
    closeSync(fd);
  }
}

export function* readJsonLines(file) {
  for (const line of readLines(file)) yield JSON.parse(line);
}

export function writeLines(file, lines) {
  const fd = openSync(file, "w");
  for (const line of lines) writeSync(fd, line + "\n");
  closeSync(fd);
}

// The id of a recording line without parsing it (id is always written first).
export function recordingId(line) {
  return JSON.parse(line.slice(6, line.indexOf('","') + 1));
}
