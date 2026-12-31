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
// A forum with ready-made files next to it: the real Worker makes the pages, a
// made-up place takes them.
import { readFileSync } from "node:fs";
import worker from "../../worker.js";
import { buildFurther, buildPicture, buildReady, buildWhole } from "../../api/ready/build.js";
import { Publisher } from "../../api/ready/publisher.js";
import { updateSearch } from "../../api/ready/search-files.js";
import { forumSource } from "../../api/ready/source.js";
import { forum } from "./forum.js";

const INDEX = readFileSync(new URL("../../public/index.html", import.meta.url), "utf8");
const ENGLISH = readFileSync(new URL("../../public/locales/en.json", import.meta.url), "utf8");
const page = (body, type) => new Response(body, { headers: { "Content-Type": type } });

/** Where the files go. `up` is what visitors get: Map(path -> { type, text }). */
export function madeUpPlace() {
  const place = { up: new Map(), bodies: new Map(), publishes: 0, sizes: [], isDown: false, afterPublish: null, beforeLive: null };
  place.publish = async (files, readBody, { check } = {}) => {
    if (place.isDown) throw new Error("the place is down");
    const missing = [];
    const next = new Map();
    for (const [path, { hash, size, type }] of files) {
      const body = place.bodies.get(hash) ?? await readBody(hash);
      if (!body) {
        missing.push(hash);
        continue;
      }
      if (body.length !== size) throw new Error(`${path} has the wrong size`);
      place.bodies.set(hash, body);
      next.set(path, { type, body });
    }
    await place.beforeLive?.(files);
    if (check && !(await check())) throw new Error("stopped before going live");
    place.up = next;
    place.publishes += 1;
    place.sizes.push(next.size);
    await place.afterPublish?.();
    return { missing };
  };
  place.text = (path) => (place.up.has(path) ? new TextDecoder().decode(place.up.get(path).body) : null);
  place.everything = () => [...place.up.keys()].map((path) => place.text(path)).join("\n");
  return place;
}

export function memoryStore() {
  let saved = null;
  let search = new Map();
  return {
    load: async () => (saved ? structuredClone(saved) : null),
    readSearch: async (key) => search.get(key) ?? null,
    save: async (state, files, changed, { clear, changes }) => {
      saved = structuredClone({ state, files });
      search = new Map([...new Map([...(clear ? [] : search), ...changes])].filter(([, bytes]) => bytes));
    },
  };
}

export async function readyForum({ pagesPerLook = 500 } = {}) {
  const f = await forum();
  f.env.ASSETS = { fetch: async (request) => (new URL(request.url).pathname.startsWith("/locales/") ? page(ENGLISH, "application/json") : page(INDEX, "text/html; charset=utf-8")) };
  const later = [];
  const answer = (request) => worker.fetch(request, f.env, { waitUntil: (task) => later.push(task) });
  const clock = { now: Date.now() };
  const problems = [];
  const place = madeUpPlace();
  const store = memoryStore();
  // Switched on like on a server of its own; the publisher below does the looking.
  Object.assign(f.env, { READY_TARGET: place, READY_PAGES: "on", READY: { getByName: () => ({ fetch: async () => Response.json({ seen: 0 }) }) } });
  const stamp = { value: "1" };
  const make = {
    page: (address) => buildWhole(address, {
      page: (one) => buildReady(one, f.env, answer, Math.floor(clock.now / 1000)),
      further: (addresses) => buildFurther(addresses, f.env, answer),
    }),
    picture: (address) => buildPicture(address, f.env, answer),
  };
  let isBroken = false;
  const search = async (read, changes) => {
    if (isBroken) throw new Error("the search files are broken");
    return updateSearch(read, changes);
  };
  const open = () => new Publisher({
    search,
    store, target: place, build: make, now: () => clock.now, pagesPerLook, report: (what, error) => problems.push(`${what}: ${error.message}`),
    source: { ...forumSource(f.env, ""), news: (seen) => forumSource(f.env, stamp.value).news(seen) },
  });
  let publisher = open();
  /** Looks until nothing is left to do. */
  const settle = async () => {
    for (let looks = 0; looks < 60; looks += 1) {
      const { again } = await publisher.look();
      if (again === null) return looks + 1;
      clock.now += again;
    }
    throw new Error("never settles");
  };
  return { ...f, answer, make, place, clock, stamp, problems, settle, look: () => publisher.look(), breakSearch: () => { isBroken = true; }, restart: () => { publisher = open(); }, finish: () => Promise.all(later) };
}
