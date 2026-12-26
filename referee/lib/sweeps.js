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
// Every id and every name, not just the first few: each route that takes one
// is asked about all the posts, people, pictures and conversations there are.
// Most of the forum's rules only show on the odd one out (the unlisted post,
// the banned member's picture), so a sample isn't enough.
import { examplesFor } from "./inventory.js";
import { OUTCAST_POSTS, uuid } from "./outcasts.js";
import { CAST } from "./world.js";

const FIRST_IDS = Array.from({ length: 24 }, (_, i) => i + 1);
const IDS = [...FIRST_IDS, 31, 32, ...OUTCAST_POSTS];
const PICTURE_IDS = Array.from({ length: 11 }, (_, i) => uuid(i + 1));
const NAMES = CAST.map((member) => member.name);
const READERS = ["guest", "member", "member-2", "blocked", "banned", "kid", "admin", "owner"];
const WRITERS = ["member", "member-2", "kid", "admin", "owner"];
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

const valuesFor = (value) => {
  if (Number.isSafeInteger(value) || /^\d{1,6}$/.test(value)) return IDS;
  if (UUID.test(value)) return PICTURE_IDS;
  return NAMES.includes(value) ? NAMES : [];
};

// One path for each value each of its ids or names could have had.
export function sweepPath(path) {
  const [route, query] = path.split("?");
  const parts = route.split("/");
  const out = parts.flatMap((part, at) => valuesFor(part).map((value) => parts.with(at, String(value)).join("/") + (query ? "?" + query : "")));
  if (!query) return out;
  const url = new URL(path, "https://referee.invalid");
  for (const [name, old] of [...url.searchParams]) {
    if (/limit|page|days|size|offset/i.test(name)) continue;
    for (const value of valuesFor(old)) {
      const next = new URL(url);
      next.searchParams.set(name, String(value));
      out.push(next.pathname + next.search);
    }
  }
  return out;
}

export function sweepBody(body) {
  let fields;
  try { fields = JSON.parse(body); } catch { return []; }
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return [];
  return Object.entries(fields).flatMap(([name, old]) => {
    const isId = Number.isSafeInteger(old) && /id$|^(post|user|reply|thread|target)$/i.test(name);
    if (!isId && (typeof old !== "string" || /^\d+$/.test(old))) return [];
    return valuesFor(old).map((value) => JSON.stringify({ ...fields, [name]: value }));
  });
}

// The same question whatever the ids: "/api/posts/:id", for asking it once.
const routeOf = (path) => path.split("?")[0].split("/").map((part) => (valuesFor(part).length ? ":id" : part)).join("/");

export function sweepRequests(patterns, shapes) {
  const out = [];
  const reads = new Map();
  const see = (path) => {
    const key = routeOf(path) + (path.includes("?") ? "?" + [...new URL(path, "https://referee.invalid").searchParams.keys()].sort() : "");
    if (!reads.has(key)) reads.set(key, path);
  };
  for (const pattern of patterns) {
    for (const path of examplesFor(pattern)) see(path);
    if (pattern.prefix) for (const end of ["alice", "1", uuid(1)]) see(`${pattern.path}/${end}`);
  }
  for (const shape of shapes) if (shape.method === "GET" && !shape.host) see(shape.path);
  for (const path of reads.values()) {
    for (const next of sweepPath(path)) {
      for (const viewer of READERS) out.push({ world: "modules-on", viewer, method: "GET", path: next });
      for (const viewer of ["guest", "member"]) out.push({ world: "default", viewer, method: "GET", path: next });
    }
    // Some rules depend on where the reader is.
    for (const viewer of ["guest", "member"]) out.push({ world: "modules-on", viewer, method: "GET", path, headers: { "CF-IPCountry": "AU" } });
  }
  const writes = new Set();
  for (const shape of shapes) {
    if (shape.method === "GET" || shape.host) continue;
    const key = `${shape.method} ${routeOf(shape.path)}`;
    if (writes.has(key)) continue;
    writes.add(key);
    const { method, headers, body, path, before } = shape;
    const asks = [...sweepPath(path).map((next) => ({ path: next, body })), ...sweepBody(body).map((next) => ({ path, body: next }))];
    for (const ask of asks) for (const viewer of WRITERS) out.push({ world: shape.ownWorld ?? "modules-on", viewer, method, headers, before, ...ask });
  }
  return out;
}
