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

// The Workers Cache API (caches.default) for the self-hosted forum, held in
// memory. api/core/images.ts and api/core/edge-cache.ts use it when it exists,
// so pictures and public documents aren't rebuilt from the database every time.
// Entries are keyed by URL only (no Vary), live for their Cache-Control
// s-maxage/max-age, and the least recently used ones go when it is full.
// Nothing survives a restart.

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
// One approved attachment (10 MiB) still fits.
const DEFAULT_MAX_ENTRY_BYTES = 11 * 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 2000;

export interface MemoryCacheOptions {
  readonly maxBytes?: number;
  readonly maxEntryBytes?: number;
  readonly maxEntries?: number;
  readonly now?: () => number;
}

interface Entry {
  readonly body: Uint8Array;
  readonly status: number;
  readonly headers: [string, string][];
  readonly expiresAt: number;
}

type Key = Request | URL | string;

// Seconds a response may be kept, or 0 when it must not be stored.
function lifetime(headers: Headers): number {
  const control = (headers.get("Cache-Control") || "").toLowerCase();
  if (/(^|,)\s*(no-store|no-cache|private)\b/.test(control) || headers.has("Set-Cookie")) return 0;
  const seconds = /(?:^|,)\s*s-maxage\s*=\s*(\d+)/.exec(control) ?? /(?:^|,)\s*max-age\s*=\s*(\d+)/.exec(control);
  return seconds ? Number(seconds[1]) : 0;
}

function describe(key: Key): { url: string; method: string } {
  const request = key instanceof Request ? key : new Request(key);
  const url = new URL(request.url);
  url.hash = "";
  return { url: url.href, method: request.method };
}

export class MemoryCache {
  readonly #entries = new Map<string, Entry>();
  readonly #maxBytes: number;
  readonly #maxEntryBytes: number;
  readonly #maxEntries: number;
  readonly #now: () => number;
  #bytes = 0;

  constructor(options: MemoryCacheOptions = {}) {
    this.#maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
    this.#maxEntryBytes = Math.min(options.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES, this.#maxBytes);
    this.#maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.#now = options.now ?? Date.now;
  }

  async match(key: Key, options: { ignoreMethod?: boolean } = {}): Promise<Response | undefined> {
    const { url, method } = describe(key);
    if (method !== "GET" && !options.ignoreMethod) return undefined;
    const entry = this.#entries.get(url);
    if (!entry) return undefined;
    this.#remove(url);
    if (entry.expiresAt <= this.#now()) return undefined;
    // Back in at the newest end.
    this.#entries.set(url, entry);
    this.#bytes += entry.body.byteLength;
    const empty = entry.status === 204 || entry.status === 205 || entry.status === 304;
    return new Response(empty ? null : entry.body as BodyInit, { status: entry.status, headers: entry.headers });
  }

  async put(key: Key, response: Response): Promise<void> {
    const { url, method } = describe(key);
    if (method !== "GET") throw new TypeError("Cache.put: only GET requests can be cached");
    if (response.status === 206) throw new TypeError("Cache.put: a partial response cannot be cached");
    if (response.headers.get("Vary")?.includes("*")) throw new TypeError("Cache.put: Vary: * cannot be cached");
    const seconds = lifetime(response.headers);
    // Always drain the body so a clone()d twin is not left waiting on it.
    const body = new Uint8Array(await response.arrayBuffer());
    this.#remove(url);
    if (seconds <= 0 || body.byteLength > this.#maxEntryBytes) return;
    this.#entries.set(url, {
      body, status: response.status, headers: [...response.headers], expiresAt: this.#now() + seconds * 1000,
    });
    this.#bytes += body.byteLength;
    for (const oldest of this.#entries.keys()) {
      if (this.#bytes <= this.#maxBytes && this.#entries.size <= this.#maxEntries) break;
      this.#remove(oldest);
    }
  }

  async delete(key: Key, options: { ignoreMethod?: boolean } = {}): Promise<boolean> {
    const { url, method } = describe(key);
    if (method !== "GET" && !options.ignoreMethod) return false;
    return this.#remove(url);
  }

  #remove(url: string): boolean {
    const entry = this.#entries.get(url);
    if (!entry) return false;
    this.#bytes -= entry.body.byteLength;
    return this.#entries.delete(url);
  }
}

// Puts `caches` on globalThis, where Workers code looks for it.
export function installCaches(): void {
  const named = new Map<string, MemoryCache>();
  const storage = {
    default: new MemoryCache(),
    async open(name: string): Promise<MemoryCache> {
      let cache = named.get(name);
      if (!cache) named.set(name, cache = new MemoryCache());
      return cache;
    },
  };
  Object.defineProperty(globalThis, "caches", { value: storage, configurable: true, writable: true });
}
