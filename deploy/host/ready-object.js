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

// The parts of a Durable Object that api/ready/hub.js uses, in this process:
// a database in memory (after a restart every page is made again), one alarm,
// and objects made when they're first asked for.
import { DatabaseSync } from "node:sqlite";

// Cloudflare gives and takes a blob as an ArrayBuffer, Node as a Uint8Array.
export const toNode = (value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value);
export const fromNode = (row) => Object.fromEntries(Object.entries(row).map(([name, value]) => [name, value instanceof Uint8Array ? value.slice().buffer : value]));

function memoryStorage(ring) {
  const database = new DatabaseSync(":memory:");
  const kept = new Map();
  let alarmAt = null;
  let timer = null;
  return {
    sql: {
      exec(text, ...values) {
        const statement = database.prepare(text);
        if (/^\s*SELECT/i.test(text)) return statement.all(...values.map(toNode)).map(fromNode);
        statement.run(...values.map(toNode));
        return [];
      },
    },
    transactionSync(work) {
      database.exec("BEGIN");
      try {
        work();
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    get: async (key) => structuredClone(kept.get(key)),
    put: async (key, value) => { kept.set(key, structuredClone(value)); },
    getAlarm: async () => alarmAt,
    async setAlarm(at) {
      alarmAt = at;
      clearTimeout(timer);
      timer = setTimeout(() => { alarmAt = null; ring(); }, Math.max(0, at - Date.now()));
      timer.unref();
    },
    close() {
      clearTimeout(timer);
      database.close();
    },
  };
}

/** `env.READY`, and a way to stop it. `env()` is the forum's env, `track(work)` keeps stopping waiting for it. */
export function readyObjects(ReadyPublisher, env, track) {
  const objects = new Map();
  let isOpen = true;
  function open(name) {
    if (!objects.has(name)) {
      // One alarm at a time, like on Cloudflare.
      let running = Promise.resolve();
      const storage = memoryStorage(() => {
        running = running.then(() => (isOpen ? objects.get(name).hub.alarm() : null));
        track(running);
      });
      objects.set(name, { storage, hub: new ReadyPublisher({ storage, waitUntil: track }, env()) });
    }
    return objects.get(name).hub;
  }
  return {
    binding: { getByName: (name) => ({ fetch: async (address, init) => open(name).fetch(new Request(address, init)) }) },
    stop() { isOpen = false; },
    close() {
      for (const { storage } of objects.values()) storage.close();
    },
  };
}
