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

// Which functions of the build each check runs, so a seeded change is only
// played against the checks that reach it: a check that never ran the
// changed function can't answer differently. A change outside any function (a
// constant, an import) is played against everything.
/* global Buffer */
import { existsSync, openSync, readFileSync, readSync, closeSync, writeFileSync } from "node:fs";
import { Session } from "node:inspector";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_FILE = /^(api\/|worker\.(ts|js)$|constants\.(ts|js)$|src\/)/;
const INDEX_BYTES = 4;

// Runs inside a runner process, around one shard's checks.
export class FunctionCoverage {
  constructor(buildDir) {
    this.buildDir = buildDir;
    this.functions = new Map(); // "file:start:end" -> check numbers
    this.session = new Session();
    this.session.connect();
    this.#post("Profiler.enable");
    this.#post("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
  }

  // With a check's number: note what ran since the last call. Without one:
  // forget it (module loading, the settling reads between checks), but learn
  // which functions exist.
  take(number = null) {
    for (const script of this.#post("Profiler.takePreciseCoverage").result) {
      if (!script.url.startsWith("file://")) continue;
      const file = relative(this.buildDir, fileURLToPath(script.url));
      if (!SERVER_FILE.test(file)) continue;
      for (const { ranges: [range] } of script.functions) {
        if (range.startOffset === 0) continue; // the module itself
        const key = `${file}:${range.startOffset}:${range.endOffset}`;
        if (!this.functions.has(key)) this.functions.set(key, []);
        if (number !== null && range.count > 0) this.functions.get(key).push(number);
      }
    }
  }

  write(out) {
    writeCoverage(out, this.functions);
    this.session.disconnect();
  }

  #post(method, params) {
    let answer;
    this.session.post(method, params, (error, result) => {
      if (error) throw error;
      answer = result;
    });
    return answer;
  }
}

// <out>.bin holds the check numbers, <out>.json where each function's are.
function writeCoverage(out, functions) {
  const index = {};
  const parts = [];
  let offset = 0;
  for (const [key, numbers] of functions) {
    index[key] = [offset, numbers.length];
    parts.push(Buffer.from(Uint32Array.from(numbers).buffer));
    offset += numbers.length;
  }
  writeFileSync(out + ".bin", Buffer.concat(parts));
  writeFileSync(out + ".json", JSON.stringify(index));
}

export function mergeCoverage(shardFiles, out) {
  const merged = new Map();
  for (const file of shardFiles) {
    const index = JSON.parse(readFileSync(file + ".json", "utf8"));
    const data = readFileSync(file + ".bin");
    for (const [key, [offset, length]] of Object.entries(index)) {
      if (!merged.has(key)) merged.set(key, []);
      const numbers = merged.get(key);
      for (let i = 0; i < length; i += 1) numbers.push(data.readUInt32LE((offset + i) * INDEX_BYTES));
    }
  }
  writeCoverage(out, merged);
}

// The old side of a patch as [file, first line, last line] (from 1) per run
// of changed lines; an insertion counts as the line before and after it.
export function changedLines(patch) {
  const out = [];
  let file = null;
  let line = 0;
  let open = null;
  const close = () => { if (open) out.push(open); open = null; };
  for (const row of patch.split("\n")) {
    const hunk = row.match(/^@@ -(\d+)/);
    if (row.startsWith("--- ")) { close(); file = row.slice(4).split("\t")[0].replace(/^a\//, ""); continue; }
    if (row.startsWith("+++ ")) { if (file === "/dev/null") file = row.slice(4).split("\t")[0].replace(/^b\//, ""); continue; }
    if (hunk) { close(); line = Number(hunk[1]); continue; }
    if (row.startsWith("-")) {
      if (open) open[2] = Math.max(open[2], line); else open = [file, line, line];
      line += 1;
    } else if (row.startsWith("+")) {
      if (!open) open = [file, Math.max(1, line - 1), line];
    } else {
      close();
      line += 1;
    }
  }
  close();
  return out;
}

// The checks a patch can affect, in order, or null for "all of them".
export function affectedChecks(buildDir, coverageFile, patch) {
  if (!existsSync(coverageFile + ".json")) return null;
  const index = Object.entries(JSON.parse(readFileSync(coverageFile + ".json", "utf8"))).map(([key, at]) => {
    const [, file, start, end] = key.match(/^(.*):(\d+):(\d+)$/);
    return { file, start: Number(start), end: Number(end), at };
  });
  const wanted = [];
  for (const [file, first, last] of changedLines(patch)) {
    const path = join(buildDir, file);
    if (!existsSync(path)) return null;
    const rows = readFileSync(path, "utf8").split("\n");
    const from = rows.slice(0, first - 1).reduce((sum, row) => sum + row.length + 1, 0);
    const start = from + (rows[first - 1].length - rows[first - 1].trimStart().length);
    const end = from + rows.slice(first - 1, last).join("\n").trimEnd().length;
    const around = index.filter((fn) => fn.file === file && fn.start <= start && fn.end >= end).sort((a, b) => (a.end - a.start) - (b.end - b.start));
    if (around.length === 0) return null;
    wanted.push(around[0].at);
  }
  const numbers = new Set();
  const handle = openSync(coverageFile + ".bin", "r");
  try {
    for (const [offset, length] of wanted) {
      const data = Buffer.alloc(length * INDEX_BYTES);
      readSync(handle, data, 0, data.length, offset * INDEX_BYTES);
      for (let i = 0; i < length; i += 1) numbers.add(data.readUInt32LE(i * INDEX_BYTES));
    }
  } finally {
    closeSync(handle);
  }
  return [...numbers].sort((a, b) => a - b);
}
