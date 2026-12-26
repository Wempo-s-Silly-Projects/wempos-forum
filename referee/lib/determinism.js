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

/* global Buffer, performance, Request, URL, Response */
// Makes a build repeatable: a frozen clock, seeded randomness and a fake
// network. Installed once per runner process, before the build is imported,
// and reset before every case so a case never depends on the one before.
import { webcrypto } from "node:crypto";
import { pretendCache } from "./pretend-cache.js";
import { pretendWeb } from "./pretend-web.js";

// 2026-12-20T12:00:00Z: a Sunday, outside any seasonal special date.
export const EPOCH_MS = Date.UTC(2026, 11, 20, 12, 0, 0);

let clock = EPOCH_MS;
let seed = 1;

// mulberry32: small, fast, good enough to stand in for real randomness.
function nextUint32() {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

export function resetDeterminism(caseSeed = 1, at = EPOCH_MS) {
  clock = at;
  seed = caseSeed >>> 0;
  edge.forget();
}

export function setClock(at) { clock = at; }
export function nowMs() { return clock; }

export const RealDate = Date;
class FrozenDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(clock);
    else super(...args);
  }

  static now() { return clock; }
}

export const outbound = [];
const edge = pretendCache(nowMs, outbound);

export function installDeterminism() {
  globalThis.Date = FrozenDate;
  Object.defineProperty(globalThis, "caches", { value: edge.caches, configurable: true, writable: true });
  Math.random = () => nextUint32() / 4294967296;
  const fill = (array) => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = 0; i < bytes.length; i += 4) {
      const word = nextUint32();
      for (let j = 0; j < 4 && i + j < bytes.length; j += 1) bytes[i + j] = (word >>> (8 * j)) & 0xff;
    }
    return array;
  };
  const crypto = globalThis.crypto ?? webcrypto;
  Object.defineProperty(crypto, "getRandomValues", { value: fill, configurable: true, writable: true });
  Object.defineProperty(crypto, "randomUUID", {
    configurable: true,
    writable: true,
    value: () => {
      const b = fill(new Uint8Array(16));
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = Buffer.from(b).toString("hex");
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    },
  });
  if (typeof performance !== "undefined") {
    Object.defineProperty(performance, "now", { value: () => clock - EPOCH_MS, configurable: true, writable: true });
  }
  // No network: every outbound fetch is written down; a few made-up sites
  // answer (lib/pretend-web.js), the rest get a 503.
  globalThis.fetch = async (input, init = {}) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    outbound.push({ method: request.method, url: url.origin + url.pathname });
    const answer = pretendWeb(request);
    if (answer) return answer;
    return new Response("referee: no network", { status: 503, headers: { "Content-Type": "text/plain" } });
  };
}
