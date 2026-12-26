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

// Flood protection Cloudflare's edge used to give silently: a request budget
// and a cap on requests in flight for each visitor address, plus the body
// size limit. Static files never count. The forum's own per-route limits
// (limiter.ts) still apply on top.
//
// Settings in forum.env (0 turns that limit off):
//   FLOOD_PER_MINUTE=300  requests a minute one address may keep up
//   FLOOD_BURST=300       requests it may spend at once before that pace applies
//   FLOOD_CONCURRENT=50   requests it may have open at the same moment
import type { IncomingMessage, ServerResponse } from "node:http";
import ipaddr from "ipaddr.js";

// Same number as `max_size 25MB` in the installer's Caddyfile (MB = 10^6).
export const MAX_BODY_BYTES = 25_000_000;
const MAX_ADDRESSES = 50_000;
// The forum's existing 429 wording (api/core/http-base.ts).
const SLOW_DOWN = "whoa, slow down a little! wait a sec and try again.";

export interface FloodSettings {
  readonly perMinute: number;
  readonly burst: number;
  readonly concurrent: number;
}

export function readFloodSettings(vars: Readonly<Record<string, string>>): FloodSettings {
  const whole = (key: string, fallback: number): number => {
    const value = vars[key]?.trim();
    return value && /^\d+$/.test(value) ? Number(value) : fallback;
  };
  return {
    perMinute: whole("FLOOD_PER_MINUTE", 300),
    burst: whole("FLOOD_BURST", 300) || 1,
    concurrent: whole("FLOOD_CONCURRENT", 50),
  };
}

// One IPv6 subscriber holds a whole /64, so it gets one budget, not 2^64.
export function addressKey(address: string): string {
  if (!ipaddr.isValid(address)) return address;
  const parsed = ipaddr.process(address);
  if (parsed.kind() === "ipv4") return parsed.toString();
  return parsed.toNormalizedString().split(":").slice(0, 4).join(":");
}

export type Admission =
  | { readonly ok: true; release(): void }
  | { readonly ok: false; readonly retryAfter: number };

export function makeGuard(settings: FloodSettings, now: () => number = Date.now, maxAddresses: number = MAX_ADDRESSES) {
  interface Visitor { tokens: number; at: number; active: number }
  // Insertion order is last-seen order, so the first entry is the stalest.
  const visitors = new Map<string, Visitor>();
  const perMs = settings.perMinute / 60_000;
  const refilled = (visitor: Visitor, at: number): number =>
    Math.min(settings.burst, visitor.tokens + (at - visitor.at) * perMs);

  function evictOne(): void {
    for (const [key, visitor] of visitors) {
      if (visitor.active > 0) continue;
      visitors.delete(key);
      return;
    }
  }

  return {
    take(address: string): Admission {
      const key = addressKey(address);
      const at = now();
      let visitor = visitors.get(key);
      if (visitor) visitors.delete(key);
      else {
        if (visitors.size >= maxAddresses) evictOne();
        visitor = { tokens: settings.burst, at, active: 0 };
      }
      visitors.set(key, visitor);
      if (settings.concurrent && visitor.active >= settings.concurrent) return { ok: false, retryAfter: 1 };
      if (settings.perMinute) {
        visitor.tokens = refilled(visitor, at);
        visitor.at = at;
        if (visitor.tokens < 1) return { ok: false, retryAfter: Math.max(1, Math.ceil((1 - visitor.tokens) / perMs / 1000)) };
        visitor.tokens -= 1;
      }
      const admitted = visitor;
      admitted.active += 1;
      let held = true;
      return {
        ok: true,
        release() {
          if (held) admitted.active -= 1;
          held = false;
        },
      };
    },
    sweep(): void {
      const at = now();
      for (const [key, visitor] of visitors) {
        if (visitor.active === 0 && (!settings.perMinute || refilled(visitor, at) >= settings.burst)) visitors.delete(key);
      }
    },
    size: (): number => visitors.size,
  };
}

function refuse(outgoing: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  outgoing.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "close",
    ...headers,
  });
  outgoing.end(JSON.stringify({ error: message }));
}

// Answers the request itself and returns false when it must not reach the forum.
export function admit(
  guard: ReturnType<typeof makeGuard>, address: string, incoming: IncomingMessage, outgoing: ServerResponse,
): boolean {
  const admission = guard.take(address);
  if (!admission.ok) {
    refuse(outgoing, 429, SLOW_DOWN, { "Retry-After": String(admission.retryAfter) });
    return false;
  }
  outgoing.once("close", () => admission.release());
  if (Number(incoming.headers["content-length"] || 0) > MAX_BODY_BYTES) {
    refuse(outgoing, 413, "that upload is too big.");
    return false;
  }
  return true;
}

// The same limit for bodies that don't say how long they are.
export function capBody(body: ReadableStream<Uint8Array>, maximum: number = MAX_BODY_BYTES): ReadableStream<Uint8Array> {
  let total = 0;
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > maximum) controller.error(new Error("request body over the size limit"));
      else controller.enqueue(chunk);
    },
  }));
}
