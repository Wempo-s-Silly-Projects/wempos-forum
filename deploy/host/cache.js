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

// Cloudflare's Cache API (`caches.default`), kept in memory. The forum uses it
// when it is there, so pictures and public pages aren't rebuilt from the
// database for every visitor. Entries go by address only, live as long as
// their Cache-Control says, and the ones unused the longest go first when it
// is full. A restart empties it.
const MIB = 1024 * 1024;
const MAX_BYTES = 64 * MIB;
// The biggest picture a post can hold is 10 MiB.
const MAX_ENTRY_BYTES = 11 * MIB;
const MAX_ENTRIES = 2000;
const BODYLESS = Object.freeze([204, 205, 304]);

// How many seconds a response may be kept; 0 means not at all.
function lifetime(headers) {
  const control = (headers.get("Cache-Control") ?? "").toLowerCase();
  if (/(^|,)\s*(no-store|no-cache|private)\b/.test(control) || headers.has("Set-Cookie")) return 0;
  const found = /(?:^|,)\s*s-maxage\s*=\s*(\d+)/.exec(control) ?? /(?:^|,)\s*max-age\s*=\s*(\d+)/.exec(control);
  return found ? Number(found[1]) : 0;
}

function keyOf(input) {
  const { url, method } = input instanceof Request ? input : new Request(input);
  return { key: url.split("#")[0], isGet: method === "GET" };
}

export class MemoryCache {
  // In order of last use: the first entry is the one unused the longest.
  #entries = new Map();
  #bytes = 0;
  #limits;
  #now;

  constructor({ maxBytes = MAX_BYTES, maxEntryBytes = MAX_ENTRY_BYTES, maxEntries = MAX_ENTRIES, now = Date.now } = {}) {
    this.#limits = { maxBytes, maxEntryBytes: Math.min(maxEntryBytes, maxBytes), maxEntries };
    this.#now = now;
  }

  async match(input, { ignoreMethod = false } = {}) {
    const { key, isGet } = keyOf(input);
    const entry = isGet || ignoreMethod ? this.#entries.get(key) : null;
    if (!entry) return undefined;
    this.#remove(key);
    if (entry.expiresAt <= this.#now()) return undefined;
    this.#add(key, entry);
    return new Response(BODYLESS.includes(entry.status) ? null : entry.body, { status: entry.status, headers: entry.headers });
  }

  async put(input, response) {
    const { key, isGet } = keyOf(input);
    if (!isGet) throw new TypeError("Cache.put: only GET requests can be cached");
    if (response.status === 206) throw new TypeError("Cache.put: a partial response cannot be cached");
    if (response.headers.get("Vary")?.includes("*")) throw new TypeError("Cache.put: Vary: * cannot be cached");
    const seconds = lifetime(response.headers);
    // Read even when it won't be kept, or a clone of it would wait forever.
    const body = new Uint8Array(await response.arrayBuffer());
    this.#remove(key);
    if (!seconds || body.byteLength > this.#limits.maxEntryBytes) return;
    this.#add(key, { body, status: response.status, headers: [...response.headers], expiresAt: this.#now() + seconds * 1000 });
    while (this.#bytes > this.#limits.maxBytes || this.#entries.size > this.#limits.maxEntries) {
      this.#remove(this.#entries.keys().next().value);
    }
  }

  async delete(input, { ignoreMethod = false } = {}) {
    const { key, isGet } = keyOf(input);
    return (isGet || ignoreMethod) && this.#remove(key);
  }

  #add(key, entry) {
    this.#entries.set(key, entry);
    this.#bytes += entry.body.byteLength;
  }

  #remove(key) {
    this.#bytes -= this.#entries.get(key)?.body.byteLength ?? 0;
    return this.#entries.delete(key);
  }
}

/** Puts `caches` where Workers code looks for it. */
export function installCaches() {
  const named = new Map();
  const open = async (name) => {
    if (!named.has(name)) named.set(name, new MemoryCache());
    return named.get(name);
  };
  Object.defineProperty(globalThis, "caches", { value: { default: new MemoryCache(), open }, configurable: true, writable: true });
}
