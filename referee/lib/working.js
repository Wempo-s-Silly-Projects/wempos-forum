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

/* global URL */
// Writes that really go through. The old test suite's requests are often the
// broken ones (that is what it tested), and a request that is refused at the
// door never meets the rules behind it. data/working.jsonl holds, for every
// write, requests development said yes to; here each is asked by everybody,
// about every post, and with every field right at the limits the code names.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { EPOCH_MS } from "./determinism.js";
import { LADEN_POSTS, LADEN_THREAD } from "./laden.js";

const NOW = EPOCH_MS / 1000;
const DAY = 86400;
const CAST_ASKING = ["guest", "guest-session", "member", "member-2", "blocked", "banned", "kid", "admin", "owner", "new-member", "silenced", "approval-rejected"];
const LADEN_WRITERS = ["member", "member-2", "kid", "admin", "owner"];
// Worlds whose switches a request needs to work at all; the rest work with
// every module on.
const OWN_WORLDS = new Set(["connected", "empty", "settings-flipped"]);
const LONGEST_TEXT = 5000;
const LONGEST_NUMBER = 366 * DAY;
const IS_TIME = 1_000_000_000;
const CONTACTS = ["call 5551234", "call 555-0123 tonight", "+1 (555) 010-9999", "0171 1234567", "mail me: kid@example.com", "kid at example dot com", "https://example.com/me", "www.example.com", "add me on discord kiddo#1234", "@kiddo on insta", "12 Maple Street", "1234567890123"];
const DISTINCT = "aBc1!dE2?fG3";

export function loadWorking(file) {
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

// The same fields the harvested requests have, so both can be asked alike.
export const workingShapes = (specimens) => specimens.map((one) => ({ headers: {}, ...one, world: undefined, ownWorld: OWN_WORLDS.has(one.world) ? one.world : undefined, viewers: new Set([one.viewer]), files: new Set() }));

// Every limit the code gives a name to: MAX_BIO = 280, CAP = 30 * 24 * 3600.
export function declaredLimits(baselineDir) {
  const found = new Set();
  const read = (text) => {
    for (const [, product] of text.matchAll(/\b[A-Z_]*(?:MAX|MIN|LIMIT|LENGTH|CHARS|CAP)[A-Z_]*(?:: number)? = ([0-9_]+(?: \* [0-9_]+)*);/g)) {
      found.add(product.split("*").reduce((total, part) => total * Number(part.replaceAll("_", "")), 1));
    }
  };
  for (const entry of readdirSync(join(baselineDir, "api"), { recursive: true })) {
    if (/\.(ts|js|mjs)$/.test(entry)) read(readFileSync(join(baselineDir, "api", entry), "utf8"));
  }
  return [...found].filter((limit) => limit > 0 && limit <= LONGEST_NUMBER).sort((a, b) => a - b);
}

const letters = (n) => "ab cd".repeat(Math.ceil(n / 5)).slice(0, n - 1) + "z";
const emoji = (n) => "🐸".repeat(n);

// What a field could hold right at a limit, by what it holds now.
export function limitValues(name, value, limits) {
  if (/password/i.test(name)) return Array.from({ length: DISTINCT.length }, (_, i) => DISTINCT.slice(0, i + 1).padEnd(16, DISTINCT.slice(0, i + 1)));
  if (typeof value === "string") {
    const lengths = limits.filter((limit) => limit <= LONGEST_TEXT).flatMap((limit) => [limit, limit + 1]);
    return [...new Set(lengths)].flatMap((n) => [letters(n), emoji(n)]);
  }
  if (!Number.isSafeInteger(value) || /id$/i.test(name)) return [];
  const near = [...new Set(limits.flatMap((limit) => [limit - 1, limit, limit + 1]))];
  return value > IS_TIME ? near.map((n) => NOW + n) : near;
}

const routeOf = (path) => path.split("?")[0].replace(/\d+/g, ":n");
function parsed(body) {
  try { return JSON.parse(body); } catch { return null; }
}

export function workingRequests(shapes, limits, { fieldPlaces, withValueAt }) {
  const out = [];
  const fieldsSeen = new Set();
  const pathsSeen = new Set();
  const ask = (shape, more) => {
    const { method, path, host, headers, body, before, ownWorld } = shape;
    out.push({ world: ownWorld ?? "modules-on", method, path, host, headers, body, before, ...more });
  };
  for (const shape of shapes) {
    for (const viewer of CAST_ASKING) {
      ask(shape, { viewer });
      if (!shape.ownWorld) ask(shape, { viewer, world: "laden" });
    }
    const numbers = shape.path.split("?")[0].split("/").map((part, at) => (/^\d+$/.test(part) ? at : -1)).filter((at) => at >= 0);
    if (numbers.length && !shape.ownWorld && !pathsSeen.has(`${shape.method} ${routeOf(shape.path)}`)) {
      pathsSeen.add(`${shape.method} ${routeOf(shape.path)}`);
      const [route, query] = shape.path.split("?");
      for (const at of numbers) for (const post of LADEN_POSTS) {
        const path = route.split("/").with(at, String(post)).join("/") + (query ? "?" + query : "");
        for (const viewer of LADEN_WRITERS) ask(shape, { viewer, path, world: "laden", before: undefined });
      }
    }
    const fields = parsed(shape.body);
    for (const place of fieldPlaces(fields)) {
      const key = `${shape.method} ${routeOf(shape.path)} ${place.join(".")}`;
      if (fieldsSeen.has(key)) continue;
      fieldsSeen.add(key);
      const name = String(place.at(-1));
      const old = place.reduce((inner, step) => inner[step], fields);
      const withField = (value) => JSON.stringify(withValueAt(fields, place, value));
      for (const value of limitValues(name, old, limits)) ask(shape, { viewer: shape.viewer, body: withField(value) });
      if (Number.isSafeInteger(old) && /id$|^(post|thread|target|answer|reply)$/i.test(name) && !shape.ownWorld) {
        for (const post of LADEN_POSTS) for (const viewer of LADEN_WRITERS) ask(shape, { viewer, body: withField(post), world: "laden", before: undefined });
      }
      if (typeof old === "string" && !/password|token|code/i.test(name)) {
        for (const text of CONTACTS) for (const viewer of ["kid", "new-member"]) ask(shape, { viewer, body: withField(text) });
      }
    }
  }
  return out;
}

// Pages that begin in the middle of rows with one time (see seedBusy), and
// page sizes right at the limits.
const TIED_AT = NOW - DAY - 600;
const TIED_IDS = [10, 110, 2011, 2221, LADEN_THREAD];
export function pageRequests(shapes, limits) {
  const out = [];
  const seen = new Set();
  for (const shape of shapes) {
    if (shape.method !== "GET" || !shape.path.includes("?")) continue;
    const url = new URL(shape.path, "https://referee.invalid");
    const add = (name, value) => {
      const next = new URL(url);
      next.searchParams.set(name, String(value));
      const path = next.pathname + next.search;
      if (seen.has(path)) return;
      seen.add(path);
      for (const viewer of ["member", "admin", "owner"]) out.push({ world: "busy-modules", viewer, method: "GET", path, host: shape.host });
    };
    for (const name of url.searchParams.keys()) {
      if (/^(before|after|cursor)$/.test(name)) for (const id of TIED_IDS) for (const value of [`${TIED_AT}_${id}`, id]) add(name, value);
      if (/^(limit|days|size|count)$/.test(name)) for (const limit of limits.filter((n) => n <= 500)) for (const value of [limit, limit + 1]) add(name, value);
    }
  }
  return out;
}

// Everything readable about the threads that wear every feature.
export function ladenReads(paths) {
  const swapped = paths.flatMap((path) => {
    const [route, query] = path.split("?");
    const parts = route.split("/");
    const at = parts.findIndex((part) => /^\d+$/.test(part));
    const same = [path];
    return at < 0 ? same : [...same, ...LADEN_POSTS.map((post) => parts.with(at, String(post)).join("/") + (query ? "?" + query : ""))];
  });
  return [...new Set(swapped)].flatMap((path) => ["guest", "member", "member-2", "kid", "admin", "owner"].map((viewer) => ({ world: "laden", viewer, method: "GET", path })));
}
