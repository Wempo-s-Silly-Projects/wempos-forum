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

// The flood protection Cloudflare gives for free: each visitor address may
// send only so many requests a minute and have so many open at once, and a body
// may only be so big. Static files don't count. The forum's own limits
// (limiter.js) come on top.
//
// In forum.env (0 turns one off):
//   FLOOD_PER_MINUTE=300  requests a minute an address may keep up
//   FLOOD_BURST=300       requests it may send at once before that pace counts
//   FLOOD_CONCURRENT=50   requests it may have open at the same moment
import ipaddr from "ipaddr.js";
import { ERROR_MESSAGES } from "../../api/core/errors.js";

// `max_size 25MB` in deploy/Caddyfile is the same number.
export const MAX_BODY_BYTES = 25_000_000;
const MAX_ADDRESSES = 50_000;
const MINUTE_MS = 60_000;

export function readFloodSettings(vars) {
  const whole = (name, fallback) => (/^\d+$/.test(vars[name]?.trim() ?? "") ? Number(vars[name]) : fallback);
  return {
    perMinute: whole("FLOOD_PER_MINUTE", 300),
    burst: whole("FLOOD_BURST", 300) || 1,
    concurrent: whole("FLOOD_CONCURRENT", 50),
  };
}

/** One IPv6 customer gets a whole /64, so the /64 is what gets the budget. */
export function addressKey(address) {
  if (!ipaddr.isValid(address)) return address;
  const parsed = ipaddr.process(address);
  return parsed.kind() === "ipv4" ? parsed.toString() : parsed.parts.slice(0, 4).map((part) => part.toString(16)).join(":");
}

export function makeGuard({ perMinute, burst, concurrent }, now = Date.now, maxAddresses = MAX_ADDRESSES) {
  // In order of last visit: the first is the one gone the longest.
  const visitors = new Map();
  const perMs = perMinute / MINUTE_MS;
  const budget = (visitor, at) => Math.min(burst, visitor.tokens + (at - visitor.at) * perMs);

  function dropOneIdle() {
    for (const [key, visitor] of visitors) {
      if (!visitor.open) {
        visitors.delete(key);
        return;
      }
    }
  }

  function arrival(key, at) {
    const known = visitors.get(key);
    if (known) visitors.delete(key);
    else if (visitors.size >= maxAddresses) dropOneIdle();
    // Changed in place: the requests still open hold on to it.
    const visitor = known ?? { tokens: burst, at, open: 0 };
    visitors.set(key, visitor);
    return visitor;
  }

  // Takes one from the budget. Returns 0, or the seconds to wait for one.
  function spend(visitor, at) {
    visitor.tokens = budget(visitor, at);
    visitor.at = at;
    if (visitor.tokens < 1) return Math.max(1, Math.ceil((1 - visitor.tokens) / perMs / 1000));
    visitor.tokens -= 1;
    return 0;
  }

  return {
    /** { ok: true, release } to let it in, or { ok: false, retryAfter }. */
    take(address) {
      const at = now();
      const visitor = arrival(addressKey(address), at);
      if (concurrent && visitor.open >= concurrent) return { ok: false, retryAfter: 1 };
      const retryAfter = perMinute ? spend(visitor, at) : 0;
      if (retryAfter) return { ok: false, retryAfter };
      visitor.open += 1;
      let held = true;
      const release = () => {
        if (held) visitor.open -= 1;
        held = false;
      };
      return { ok: true, release };
    },
    /** Forgets everybody with a full budget and nothing open. */
    sweep() {
      const at = now();
      for (const [key, visitor] of visitors) {
        if (!visitor.open && (!perMinute || budget(visitor, at) >= burst)) visitors.delete(key);
      }
    },
    size: () => visitors.size,
  };
}

function refuse(outgoing, status, error, headers = {}) {
  outgoing.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Connection: "close", ...headers,
  });
  outgoing.end(JSON.stringify({ error }));
  return false;
}

/** May this request go on to the forum? If not, it has been answered. */
export function admit(guard, address, incoming, outgoing) {
  const visit = guard.take(address);
  if (!visit.ok) return refuse(outgoing, 429, ERROR_MESSAGES.rate_limited, { "Retry-After": String(visit.retryAfter) });
  outgoing.once("close", visit.release);
  if (Number(incoming.headers["content-length"] ?? 0) > MAX_BODY_BYTES) return refuse(outgoing, 413, ERROR_MESSAGES.upload_too_large);
  return true;
}

/** The same size limit for a body that doesn't say how long it is. */
export function capBody(body, maximum = MAX_BODY_BYTES) {
  let total = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > maximum) controller.error(new Error("request body over the size limit"));
      else controller.enqueue(chunk);
    },
  }));
}
