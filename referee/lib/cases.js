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
// mined from development's old test suite (data/harvested.jsonl), then
// saved, so every build answers exactly the same list in the same order.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { examplesFor, scanRoutes } from "./inventory.js";
import { phaseOf } from "./phases.js";
import { featureRequests } from "./features.js";
import { scriptedRequests } from "./scripted.js";
import { VIEWERS } from "./world.js";

const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
const WRITE_VIEWERS = ["guest", "guest-session", "member", "member-without-facts", "banned", "kid", "admin", "owner", "relay"];
const HARVEST_VIEWERS = ["guest", "member", "member-2", "blocked", "banned", "kid", "admin", "owner"];
const WORLD_VIEWERS = ["guest", "member", "admin", "owner"];
// Asked every read, and one real request per write route: enough to show who
// is let in on the edge of a ban, a silence, a session or a staff rule.
const EDGE_VIEWERS = ["admin-without-2fa", "ban-just-ended", "silence-just-ended", "session-just-ended", "approval-rejected", "silenced", "pending-approval", "2fa"];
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

export function buildCatalogue(baselineDir, harvestFile, { full = true } = {}) {
  const cases = [];
  const ids = new Set();
  const add = (testCase) => {
    const sig = [testCase.world, testCase.viewer, testCase.method, testCase.host ?? "", testCase.path, testCase.body ?? "", JSON.stringify([testCase.headers ?? {}, testCase.upload, testCase.before])].join("|");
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
      for (const viewer of VIEWERS) add({ source: "matrix", pattern: patternId, world: "default", viewer, method: "GET", path });
      if (!full) continue;
      for (const method of WRITE_METHODS) {
        for (const viewer of WRITE_VIEWERS) add({ source: "matrix", pattern: patternId, world: "default", viewer, method, path, body: "{}" });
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
  // Half the forum is behind module switches: the real requests again with
  // every module on, and once more with every setting off its default.
  for (const world of ["modules-on", "settings-flipped"]) {
    for (const shape of shapes) {
      if (Object.keys(shape.headers).some((name) => !/^content-type$/i.test(name))) continue;
      for (const viewer of ["guest", "member", "owner"]) add({ source: "harvest", world, viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body });
    }
  }
  const seenRoutes = new Set();
  for (const shape of shapes) {
    const route = `${shape.method} ${shape.path.split("?")[0].replace(/\d+/g, ":n")}`;
    if (shape.method === "GET" || seenRoutes.has(route)) continue;
    seenRoutes.add(route);
    for (const viewer of EDGE_VIEWERS) add({ source: "edge", world: "default", viewer, method: shape.method, path: shape.path, host: shape.host, headers: shape.headers, body: shape.body });
  }
  // Every real read again where every list is longer than a page.
  for (const shape of shapes) {
    if (shape.method !== "GET" || Object.keys(shape.headers).length) continue;
    for (const viewer of WORLD_VIEWERS) add({ source: "harvest", world: "busy", viewer, method: "GET", path: shape.path, host: shape.host });
  }
  // 3. The other worlds: reads of every route as the four main viewers;
  //    in the rate-limited world every real write too (a missing limiter
  //    shows as a write that still goes through).
  for (const world of ["modules-on", "modules-off", "login-required", "maintenance", "site-down", "admin-host", "rate-limited", "busy", "connected", "settings-flipped", "empty"]) {
    for (const [patternId, paths] of pathsByPattern) {
      for (const path of paths.slice(0, world === "busy" ? 3 : 1)) {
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
