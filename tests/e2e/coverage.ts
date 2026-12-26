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

// What the browser check really touched, counted instead of claimed.
//
// Three lists, all read from the client's own code, so a new button joins
// them the day it is written:
//   write   every place in public/js that sends a POST, PUT, PATCH or DELETE
//           (counted when a request's own call stack leads back to that spot);
//   action  every data-action a lazy module owns (a click on it was seen);
//   form    every data-form a lazy module owns (a submit was seen).
// "Touched" means a person in the check really did it, and expectClean judged
// what followed. scripts/e2e.ts prints the totals; tests/e2e/not-covered.json
// lists what the check can't reach yet, each with its reason.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { ACTION_OWNERS, FORM_OWNERS } from "../../src/client/route-modules.ts";
import { ROOT } from "./server.ts";

const JS_DIR = join(ROOT, "public", "js");
// Transport helpers: they pass a caller's method along and send nothing of
// their own accord.
const TRANSPORT = new Set(["api.js", "request-retry.js"]);
const VERB = /"(POST|PUT|PATCH|DELETE)"/g;

export interface StackTrace {
  readonly callFrames: readonly { readonly url: string; readonly lineNumber: number; readonly columnNumber: number }[];
  readonly parent?: StackTrace;
}
export interface WriteSite { readonly key: string; readonly file: string; readonly verb: string; readonly offset: number }

// Verb literals that send something. A verb that is only compared
// (method === "POST") or listed (new Set(["GET", "POST"])) sends nothing.
export function writeSites(file: string, source: string): WriteSite[] {
  const seen = new Map<string, number>();
  return [...source.matchAll(VERB)].flatMap((match) => {
    const offset = match.index;
    const before = source.slice(Math.max(0, offset - 200), offset);
    if (/[=!]==?\s*$/.test(before) || /\[[^\]{(]*$/.test(before)) return [];
    const lineStart = source.lastIndexOf("\n", offset) + 1;
    const lineEnd = source.indexOf("\n", offset);
    const line = source.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).trim();
    // A literal alone on its line is named by the call above it.
    const above = source.slice(0, lineStart).trimEnd();
    const label = /\(/.test(line) ? line : `${above.slice(above.lastIndexOf("\n") + 1).trim()} ${line}`;
    const base = `${file} ${match[1] as string} ${label.slice(0, 140)}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    return [{ key: nth === 1 ? base : `${base} #${nth}`, file, verb: match[1] as string, offset }];
  });
}

export function allWriteSites(): WriteSite[] {
  return readdirSync(JS_DIR, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".js") && !name.startsWith("vendor/") && !TRANSPORT.has(name))
    .sort()
    .flatMap((name) => writeSites(name, readFileSync(join(JS_DIR, name), "utf8")));
}

const sources = new Map<string, { text: string; sites: WriteSite[] }>();
function sourceOf(file: string): { text: string; sites: WriteSite[] } {
  let known = sources.get(file);
  if (!known) {
    const text = readFileSync(join(JS_DIR, file), "utf8");
    known = { text, sites: writeSites(file, text) };
    sources.set(file, known);
  }
  return known;
}

// Where the call that starts at `from` closes its bracket.
export function callEnd(text: string, from: number): number {
  let depth = 0;
  for (let at = text.indexOf("(", from); at >= 0 && at < text.length; at++) {
    if (text[at] === "(") depth++;
    if (text[at] === ")" && --depth === 0) return at;
  }
  return -1;
}

function offsetOf(text: string, line: number, column: number): number {
  let start = 0;
  for (let n = 0; n < line; n++) start = text.indexOf("\n", start) + 1;
  return start + column;
}

// The write call a request came from: walking out from the transport, the
// first call on the stack that names the request's own method inside its
// brackets. Null for reads, and for writes no known call explains.
export function writeSentFrom(method: string, stack: StackTrace | undefined): string | null {
  if (method === "GET" || method === "HEAD") return null;
  for (let trace = stack; trace; trace = trace.parent) {
    for (const frame of trace.callFrames) {
      const path = URL.canParse(frame.url) ? new URL(frame.url).pathname : "";
      const file = path.slice("/js/".length);
      if (!path.startsWith("/js/") || file.startsWith("vendor/") || TRANSPORT.has(file)) continue;
      const { text, sites } = sourceOf(file);
      const from = offsetOf(text, frame.lineNumber, frame.columnNumber);
      const end = callEnd(text, from);
      const site = sites.find(({ offset, verb }) => verb === method && offset >= from && offset < end);
      if (site) return `write ${site.key}`;
    }
  }
  return null;
}

// Each person leaves one small file; the runner adds them up.
export function saveTouched(touched: readonly string[]): void {
  const dir = process.env.E2E_COVERAGE_DIR;
  if (!dir || touched.length === 0) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${randomBytes(8).toString("hex")}.json`), JSON.stringify([...new Set(touched)]));
}

export interface Tally { readonly kind: string; readonly touched: number; readonly total: number }
export interface Coverage { readonly tallies: readonly Tally[]; readonly missing: readonly string[] }

export function readCoverage(dirs: readonly string[]): Coverage {
  const touched = new Set(dirs.flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith(".json"))
    .flatMap((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as string[])));
  const inventory = [
    ...allWriteSites().map((site) => `write ${site.key}`),
    ...Object.keys(ACTION_OWNERS).map((name) => `action ${name}`),
    ...Object.keys(FORM_OWNERS).map((name) => `form ${name}`),
  ];
  const tallies = ["write", "action", "form"].map((kind) => {
    const all = inventory.filter((key) => key.startsWith(`${kind} `));
    return { kind, touched: all.filter((key) => touched.has(key)).length, total: all.length };
  });
  return { tallies, missing: inventory.filter((key) => !touched.has(key)) };
}
