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
// what followed. scripts/e2e.js prints the totals; tests/e2e/not-covered.json
// lists what the check can't reach yet, each with its reason.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { ROOT } from "./server.js";

// Every area of the page lists the buttons and forms it answers.
const AREAS = ["read", "write", "members", "desk", "online", "fun", "text", "offline"];
const areaModules = (await Promise.all(AREAS.map((name) => import(`../../public/js/${name}/index.js`)))).flatMap((area) => area.default.modules ?? []);
const listed = (kind) => areaModules.flatMap(([, names]) => names[kind] ?? []).sort();

const JS_DIR = join(ROOT, "public", "js");
// It passes a caller's method along and sends nothing of its own accord.
const TRANSPORT = new Set(["core/api.js"]);
const VERB = /"(POST|PUT|PATCH|DELETE)"/g;

// Verb literals that send something. A verb that is only compared
// (method === "POST") or listed (new Set(["GET", "POST"])) sends nothing.
export function writeSites(file, source) {
  const seen = new Map();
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
    const base = `${file} ${match[1] } ${label.slice(0, 140)}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    return [{ key: nth === 1 ? base : `${base} #${nth}`, file, verb: match[1], offset }];
  });
}

export function allWriteSites() {
  return readdirSync(JS_DIR, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".js") && !name.startsWith("vendor/") && !TRANSPORT.has(name))
    .sort()
    .flatMap((name) => writeSites(name, readFileSync(join(JS_DIR, name), "utf8")));
}

const sources = new Map();
function sourceOf(file) {
  let known = sources.get(file);
  if (!known) {
    const text = readFileSync(join(JS_DIR, file), "utf8");
    known = { text, sites: writeSites(file, text) };
    sources.set(file, known);
  }
  return known;
}

// Where the call that starts at `from` closes its bracket.
export function callEnd(text, from) {
  let depth = 0;
  for (let at = text.indexOf("(", from); at >= 0 && at < text.length; at++) {
    if (text[at] === "(") depth++;
    if (text[at] === ")" && --depth === 0) return at;
  }
  return -1;
}

function offsetOf(text, line, column) {
  let start = 0;
  for (let n = 0; n < line; n++) start = text.indexOf("\n", start) + 1;
  return start + column;
}

// Where the bracket that `at` sits in opens, or -1 outside every bracket.
function openBracket(text, at) {
  let depth = 0;
  for (let back = at - 1; back >= 0; back--) {
    if (text[back] === ")") depth++;
    if (text[back] === "(" && depth-- === 0) return back;
  }
  return -1;
}

// In make("POST")(button) the stack points at the second bracket; the method
// is in the one before it.
function callStart(text, from) {
  let start = from;
  while (text[start] === "(" && text.slice(0, start).trimEnd().endsWith(")")) start = openBracket(text, text.lastIndexOf(")", start - 1));
  return start;
}

const SENDERS = /\b(?:api|fetch)$/;
function sentDirectly(text, offset) {
  for (let open = openBracket(text, offset); open >= 0; open = openBracket(text, open)) {
    if (SENDERS.test(text.slice(Math.max(0, open - 20), open))) return true;
  }
  return false;
}

const lineAt = (text, offset) => text.slice(text.lastIndexOf("\n", offset) + 1, (text.indexOf("\n", offset) + 1 || text.length + 1) - 1);

// A button made by a helper, "thread-unpin": change("POST", thread("unpin")):
// its method is gone from the stack by the time of the click. It counts only
// when one such place in the helper's own file fits the request.
function handedAlong(file, method, address) {
  const { text, sites } = sourceOf(file);
  const fitting = sites.filter(({ verb, offset }) => verb === method && !sentDirectly(text, offset));
  if (fitting.length <= 1) return fitting[0] ?? null;
  const word = new URL(address).pathname.split("/").findLast((part) => /^[a-z-]+$/.test(part)) ?? "";
  const named = fitting.filter(({ offset }) => lineAt(text, offset).split(/[^a-zA-Z-]+/).includes(word));
  return named.length === 1 ? named[0] : null;
}

// The write call a request came from: walking out from the transport, the
// first call on the stack that names the request's own method inside its
// brackets. Null for reads, and for writes no known call explains.
export function writeSentFrom(method, stack, address = "") {
  if (method === "GET" || method === "HEAD") return null;
  let sender = null;
  for (let trace = stack; trace; trace = trace.parent) {
    for (const frame of trace.callFrames) {
      const path = URL.canParse(frame.url) ? new URL(frame.url).pathname : "";
      const file = path.slice("/js/".length);
      if (!path.startsWith("/js/") || file.startsWith("vendor/") || TRANSPORT.has(file)) continue;
      const { text, sites } = sourceOf(file);
      sender ??= file;
      const from = callStart(text, offsetOf(text, frame.lineNumber, frame.columnNumber));
      const end = callEnd(text, from);
      const site = sites.find(({ offset, verb }) => verb === method && offset >= from && offset < end);
      if (site) return `write ${site.key}`;
    }
  }
  const site = sender && URL.canParse(address) ? handedAlong(sender, method, address) : null;
  return site && `write ${site.key}`;
}

/** Tells note() every button, form and write of this Chromium page. */
export async function watchTouches(context, page, note) {
  await context.exposeBinding("e2eTouched", (_source, key) => { note(key); });
  await context.addInitScript(() => {
    const tell = (key) => globalThis.e2eTouched(key);
    const doc = globalThis.document;
    doc.addEventListener("click", ({ target }) => {
      const name = target?.closest?.("button[data-action]")?.getAttribute("data-action");
      if (name) tell(`action ${name}`);
    }, true);
    doc.addEventListener("submit", ({ target }) => {
      const name = target?.closest?.("form[data-form]")?.getAttribute("data-form");
      if (name) tell(`form ${name}`);
    }, true);
  });
  // Which line of the client sent each write: Chromium keeps the call stack
  // behind every request, across awaits once the debugger agent is on.
  const devtools = await context.newCDPSession(page);
  devtools.on("Network.requestWillBeSent", ({ request, initiator }) => {
    const site = writeSentFrom(request.method, initiator.stack, request.url);
    if (site) note(site);
  });
  await devtools.send("Network.enable");
  await devtools.send("Debugger.enable");
  await devtools.send("Debugger.setAsyncCallStackDepth", { maxDepth: 16 });
}

// Each person leaves one small file; the runner adds them up.
export function saveTouched(touched) {
  const dir = process.env.E2E_COVERAGE_DIR;
  if (!dir || touched.length === 0) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${randomBytes(8).toString("hex")}.json`), JSON.stringify([...new Set(touched)]));
}

export function readCoverage(dirs) {
  const touched = new Set(dirs.flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith(".json"))
    .flatMap((name) => JSON.parse(readFileSync(join(dir, name), "utf8")))));
  const inventory = [
    ...allWriteSites().map((site) => `write ${site.key}`),
    ...listed("actions").map((name) => `action ${name}`),
    ...listed("forms").map((name) => `form ${name}`),
  ];
  const tallies = ["write", "action", "form"].map((kind) => {
    const all = inventory.filter((key) => key.startsWith(`${kind} `));
    return { kind, touched: all.filter((key) => touched.has(key)).length, total: all.length };
  });
  return { tallies, missing: inventory.filter((key) => !touched.has(key)) };
}
