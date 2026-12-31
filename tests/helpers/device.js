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

// A made-up device for tests of what waits without a signal: stores like
// IndexedDB's (public/js/core/database.js), and a line to the test forum that
// can drop the request or its answer.
import { useStores } from "../../public/js/core/offline-store.js";

/** The functions of openStore(), in memory. */
export function memory() {
  const kept = new Map();
  return {
    kept,
    get: async (key) => structuredClone(kept.get(key)),
    all: async () => [...kept.values()].map((value) => structuredClone(value)),
    keys: async () => [...kept.keys()],
    set: async (key, value) => { kept.set(key, structuredClone(value)); },
    swap: async (key, rev, value) => {
      if ((kept.get(key)?.rev ?? 0) !== rev) return false;
      if (value === undefined) kept.delete(key);
      else kept.set(key, structuredClone(value));
      return true;
    },
    remove: async (key) => { kept.delete(key); },
    clear: async () => kept.clear(),
  };
}

/** Fresh stores, in use from now on. */
export function newDevice() {
  const stores = { threads: memory(), outbox: memory(), pictures: memory(), before: memory() };
  useStores(stores);
  return stores;
}

const noLine = () => new TypeError("Failed to fetch");

/**
 * What api() is for the outbox, over an asker of tests/helpers/forum.js.
 * line.next lists what happens to the next requests: "lost" (never arrives),
 * "silent" (arrives, the answer doesn't), anything else goes well.
 */
export function lineTo(asker) {
  const line = { next: [], asked: [], isDown: false, asker };
  line.ask = async (path, { method = "GET", body, idempotencyKey } = {}) => {
    const luck = line.next.shift();
    if (line.isDown || luck === "lost") throw noLine();
    line.asked.push(`${method} ${path}`);
    const answer = await line.asker(path.slice("/api/".length), method, body, idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {});
    if (luck === "silent") throw noLine();
    if (answer.status < 400) return answer.body;
    throw Object.assign(new Error(answer.body.error), answer.body, { status: answer.status });
  };
  return line;
}
