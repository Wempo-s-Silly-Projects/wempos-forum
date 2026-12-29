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
// The case catalogue: what gets asked, by whom, in which world. Made once
// from the baseline build (its route inventory) plus the request specimens
// mined from development's old test suite (data/harvested.jsonl) and the
// writes development said yes to (data/working.jsonl), then saved, so every build answers exactly the same list in the same order.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { examplesFor, scanRoutes } from "./inventory.js";
import { phaseOf } from "./phases.js";
import { featureRequests } from "./features.js";
import { cornerRequests } from "./corners.js";
import { placeRequests } from "./places.js";
import { scriptedRequests } from "./scripted.js";
import { settingRequests } from "./settings.js";
import { sweepRequests } from "./sweeps.js";
import { declaredLimits, ladenReads, loadWorking, pageRequests, workingRequests, workingShapes } from "./working.js";
import { VIEWERS } from "./world.js";

const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
const WRITE_VIEWERS = ["guest", "guest-session", "member", "member-without-facts", "banned", "kid", "admin", "owner", "relay"];
const HARVEST_VIEWERS = ["guest", "member", "member-2", "blocked", "banned", "kid", "admin", "owner"];
const WORLD_VIEWERS = ["guest", "member", "admin", "owner"];
// Asked every read, and one real request per write route: enough to show who
// is let in on the edge of a ban, a silence, a session or a staff rule.
const EDGE_VIEWERS = ["admin-without-2fa", "ban-just-ended", "silence-just-ended", "session-just-ended", "approval-rejected", "silenced", "pending-approval", "2fa", "new-member", "member-one-week"];
const ROLE_TO_VIEWER = { member: "member", moderator: "admin", admin: "owner", "guest-session": "guest-session" };

function shortHash(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, 10);
}

export function loadHarvest(file) {
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

// Specimens collapse to one request shape each; the viewers who asked it in
// the old tests are kept and every shape is also asked by the usual cast.
function harvestShapes(harvest) {
  const shapes = new Map();
  for (const specimen of harvest) {
    const url = new URL(specimen.url);
    const host = url.hostname.startsWith("admin.") ? "admin" : undefined;
    const headers = {};
    for (const [name, value] of Object.entries(specimen.headers ?? {})) {
      if (/^(cookie|origin|x-csrf-token|content-length|host|cf-connecting-ip|user-agent)$/i.test(name)) continue;
      headers[name] = value;
    }
    const key = JSON.stringify([specimen.method, url.pathname + url.search, host ?? "", specimen.body ?? null, headers]);
    if (!shapes.has(key)) {
      shapes.set(key, { method: specimen.method, path: url.pathname + url.search, host, headers, body: specimen.body ?? null, viewers: new Set(), files: new Set() });
    }
    const shape = shapes.get(key);
    shape.viewers.add(ROLE_TO_VIEWER[specimen.role] ?? "guest");
    if (specimen.file) shape.files.add(specimen.file);
  }
  return [...shapes.values()];
}

const ODD_VALUES = ["", "-1", "0", "2", "1.5", "999999999", "abc", " 1 "];
const ODD_FIELD_VALUES = [undefined, null, "", "   ", 0, -1, 1.5, true, [], "x".repeat(6000)];
const RECENT_POSTS = ["16", "19", "20", "22"];
const EVERY_POST = Array.from({ length: 22 }, (_, i) => i + 1).join(",");
const RETRY_KEY = "referee-retry-key-0001";
const TWIST_SOURCES = new Set(["harvest", "scripted", "features"]);
const TWIST_VIEWERS = new Set(["member", "owner", "guest-session", "relay"]);

// Every text in a JSON body with spaces around it, or null if there is none.
export function withSpaces(body) {
  let changed = false;
  const pad = (value) => {
    if (typeof value === "string") { changed = true; return `  ${value} `; }
    if (Array.isArray(value)) return value.map(pad);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, pad(inner)]));
    return value;
  };
  try {
    const out = JSON.stringify(pad(JSON.parse(body)));
    return changed ? out : null;
  } catch {
    return null;
  }
}

function parsed(body) {
  try { return JSON.parse(body); } catch { return null; }
}

// Where the fields of a JSON body are, nested ones too; of a list only the
// first item: [["title"], ["options"], ["options", 0, "text"]].
export function fieldPlaces(value, place = []) {
  if (!value || typeof value !== "object") return [];
  const keys = Array.isArray(value) ? [0].filter((i) => i in value) : Object.keys(value);
  return keys.flatMap((key) => {
    const here = [...place, key];
    return [...(Array.isArray(value) ? [] : [here]), ...fieldPlaces(value[key], here)];
  });
}

// A copy of a JSON value with one place changed (undefined leaves it out).
export function withValueAt(value, [key, ...rest], next) {
  const copy = Array.isArray(value) ? [...value] : { ...value };
  copy[key] = rest.length ? withValueAt(value[key], rest, next) : next;
  return copy;
}

export function buildCatalogue(baselineDir, harvestFile, { full = true } = {}) {
  const cases = [];
  const ids = new Set();
  const add = (testCase) => {
    const sig = [testCase.world, testCase.viewer, testCase.method, testCase.host ?? "", testCase.path, testCase.body ?? "", JSON.stringify([testCase.headers ?? {}, testCase.upload, testCase.before, testCase.later, testCase.follow])].join("|");
    const id = `${testCase.world}|${testCase.viewer}|${testCase.method} ${testCase.path}|${shortHash(sig)}`;
    if (ids.has(id)) return;
    ids.add(id);
    cases.push({ id, phase: phaseOf(testCase.path), ...testCase });
  };
  const patterns = scanRoutes(baselineDir);
  const pathsByPattern = new Map();
  for (const pattern of patterns) pathsByPattern.set(pattern.id, examplesFor(pattern).slice(0, 3));

  // 1. The matrix: every route example, every viewer for reads, the main
  //    cast for writes (empty JSON body: auth, method and validation gates).
  for (const [patternId, paths] of pathsByPattern) {
    for (const path of paths) {
      for (const world of ["default", "modules-on", "settings-flipped"]) {
        for (const viewer of VIEWERS) add({ source: "matrix", pattern: patternId, world, viewer, method: "GET", path });
      }
      if (!full) continue;
      for (const method of WRITE_METHODS) {
        for (const viewer of WRITE_VIEWERS) add({ source: "matrix", pattern: patternId, world: "default", viewer, method, path, body: "{}" });
        for (const viewer of ["guest", "member", "owner"]) add({ source: "matrix", pattern: patternId, world: "modules-on", viewer, method, path, body: "{}" });
      }
    }
  }
  // 2. Real requests from the old suite, with their bodies.
  const shapes = harvestShapes(loadHarvest(harvestFile));
  for (const shape of shapes) {
    const viewers = new Set([...shape.viewers, ...HARVEST_VIEWERS]);
    for (const viewer of viewers) {
      add({ source: "harvest", world: "default", viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body });
    }
  }
  for (const request of scriptedRequests()) add({ source: "scripted", ...request });
  for (const request of featureRequests()) add({ source: "features", ...request });
  for (const request of cornerRequests()) add({ source: "corners", ...request });
  for (const request of placeRequests()) add({ source: "places", ...request });
  for (const request of settingRequests(baselineDir)) add({ source: "settings", ...request });
  // One that works goes first wherever a write is asked only once.
  const working = workingShapes(loadWorking(join(dirname(harvestFile), "working.jsonl")));
  const tried = [...working, ...shapes];
  const limits = declaredLimits(baselineDir);
  for (const request of sweepRequests(patterns, tried)) add({ source: "sweep", ...request });
  for (const request of workingRequests(working, limits, { fieldPlaces, withValueAt })) add({ source: "working", ...request });
  for (const request of pageRequests(shapes, limits)) add({ source: "pages", ...request });
  for (const request of ladenReads([...pathsByPattern.values()].flat())) add({ source: "laden", ...request });
  // Half the forum is behind module switches: the real requests again with
  // every module on, and once more with every setting off its default.
  for (const world of ["modules-on", "settings-flipped"]) {
    for (const shape of shapes) {
      if (Object.keys(shape.headers).some((name) => !/^content-type$/i.test(name))) continue;
      for (const viewer of ["guest", "member", "owner"]) add({ source: "harvest", world, viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body });
    }
  }
  const seenRoutes = new Set();
  for (const shape of tried) {
    const route = `${shape.method} ${shape.path.split("?")[0].replace(/\d+/g, ":n")}`;
    if (shape.method === "GET" || seenRoutes.has(route)) continue;
    seenRoutes.add(route);
    // Caps and trims only show when everything is full.
    for (const viewer of ["member", "owner"]) add({ source: "edge", world: "busy-modules", viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body, before: shape.before });
    for (const world of ["default", "modules-on"]) for (const viewer of EDGE_VIEWERS) add({ source: "edge", world: shape.ownWorld ?? world, viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body, before: shape.before });
  }
  // The same write twice in a row, and its text wrapped in spaces.
  for (const testCase of [...cases]) {
    if (testCase.method === "GET" || !testCase.body || testCase.upload || !TWIST_SOURCES.has(testCase.source) || !TWIST_VIEWERS.has(testCase.viewer)) continue;
    if (!/^(default|modules-on|connected)$/.test(testCase.world)) continue;
    const before = testCase.before ?? [];
    const rest = { ...testCase };
    delete rest.id;
    const again = { viewer: testCase.viewer, method: testCase.method, path: testCase.path, body: testCase.body };
    add({ ...rest, source: "twice", before: [...before, again] });
    // A retry after a lost answer: same key, so it must not happen twice.
    const headers = { ...rest.headers, "Idempotency-Key": RETRY_KEY };
    add({ ...rest, source: "retry", headers, before: [...before, { ...again, headers }] });
    const spaced = withSpaces(testCase.body);
    if (spaced) add({ ...rest, source: "spaced", before, body: spaced });
  }
  // Every field of every write once with each odd value, or left out.
  const twistedFields = new Set();
  for (const shape of tried) {
    if (shape.method === "GET" || !shape.body) continue;
    const fields = parsed(shape.body);
    for (const place of fieldPlaces(fields)) {
      const name = place.join(".");
      const key = `${shape.method} ${shape.path.split("?")[0].replace(/\d+/g, ":n")} ${name}`;
      if (twistedFields.has(key)) continue;
      twistedFields.add(key);
      for (const value of ODD_FIELD_VALUES) {
        const body = JSON.stringify(withValueAt(fields, place, value));
        for (const viewer of shape.viewers.size && ![...shape.viewers].some((who) => /guest|relay/.test(who)) ? ["member", "owner"] : ["guest-session", "member"]) {
          add({ source: "odd-field", world: shape.ownWorld ?? "modules-on", viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body, before: shape.before });
        }
      }
    }
  }
  // Every query parameter once with each odd value, and id lists that reach
  // the newest posts (some rules only hold for a post's first minutes).
  const twistedParams = new Set();
  for (const shape of shapes) {
    if (shape.method !== "GET" || !shape.path.includes("?")) continue;
    const url = new URL(shape.path, "https://referee.invalid");
    for (const name of new Set(url.searchParams.keys())) {
      const key = `${url.pathname.replace(/\d+/g, ":n")} ${name}`;
      if (twistedParams.has(key)) continue;
      twistedParams.add(key);
      for (const value of [...ODD_VALUES, ...(name === "posts" ? [EVERY_POST] : name === "post" ? RECENT_POSTS : [])]) {
        const twisted = new URL(url);
        twisted.searchParams.set(name, value);
        for (const world of ["modules-on", "settings-flipped"]) {
          for (const viewer of ["member", "member-2", "owner"]) add({ source: "odd-query", world, viewer, method: "GET", path: twisted.pathname + twisted.search, host: shape.host });
        }
      }
    }
  }
  // Every read, real or scripted, again where every list is longer than a page.
  for (const testCase of [...cases]) {
    if (testCase.method !== "GET" || testCase.before?.length || testCase.headers || !/^(scripted|features)$/.test(testCase.source)) continue;
    add({ source: testCase.source, world: "busy-modules", viewer: testCase.viewer, method: "GET", path: testCase.path, host: testCase.host });
  }
  for (const shape of shapes) {
    if (shape.method !== "GET" || Object.keys(shape.headers).length) continue;
    for (const world of ["busy", "busy-modules"]) for (const viewer of WORLD_VIEWERS) add({ source: "harvest", world, viewer, method: "GET", path: shape.path, host: shape.host });
  }
  // 3. The other worlds: reads of every route as the four main viewers;
  //    in the rate-limited world every real write too (a missing limiter
  //    shows as a write that still goes through).
  for (const world of ["modules-on", "modules-off", "login-required", "maintenance", "site-down", "admin-host", "rate-limited", "busy", "busy-modules", "connected", "settings-flipped", "gated", "empty"]) {
    for (const [patternId, paths] of pathsByPattern) {
      for (const path of paths.slice(0, world.startsWith("busy") ? 3 : 1)) {
        for (const viewer of WORLD_VIEWERS) add({ source: "world", pattern: patternId, world, viewer, method: "GET", path, host: world === "admin-host" ? "admin" : undefined });
      }
    }
  }
  for (const shape of shapes) {
    if (shape.method === "GET") continue;
    for (const viewer of new Set([...shape.viewers, "member"])) {
      add({ source: "harvest", world: "rate-limited", viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body });
    }
  }
  return { cases, patterns: patterns.map((p) => ({ ...p, examples: pathsByPattern.get(p.id) })) };
}
