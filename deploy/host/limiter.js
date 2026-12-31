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

// The forum's rate limits without Cloudflare: the same `limit({ key })` calls
// and the same numbers wrangler.toml gives each binding, counted in memory in
// fixed windows. How many keys are held is capped, so a flood can't fill the
// memory.
const MAX_KEYS = 20_000;

export function makeLimiter({ limit, period }, now = Date.now, maxKeys = MAX_KEYS) {
  // In order of last use: the first key is the one unused the longest.
  const windows = new Map();
  const over = (window, at) => at - window.start >= period * 1000;
  return {
    async limit({ key }) {
      const at = now();
      const known = windows.get(key);
      windows.delete(key);
      if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);
      const window = !known || over(known, at) ? { start: at, count: 1 } : { start: known.start, count: known.count + 1 };
      windows.set(key, window);
      return { success: window.count <= limit };
    },
    /** Forgets the windows that are over. */
    sweep() {
      const at = now();
      for (const [key, window] of windows) if (over(window, at)) windows.delete(key);
    },
    size: () => windows.size,
  };
}

const NAME_LINE = /^\s*name\s*=\s*"([A-Z0-9_]+)"/m;
const LIMIT_LINE = /^\s*limit\s*=\s*(\d+)/m;
const PERIOD_LINE = /^\s*period\s*=\s*(\d+)/m;

/** The live site's limits: the [[ratelimits]] blocks above the first [env.*]. */
export function readLimitRules(toml) {
  const [liveSite] = toml.split(/^\[env\./m);
  const found = liveSite.split(/^\[\[ratelimits\]\]/m).slice(1)
    .map((block) => [NAME_LINE, LIMIT_LINE, PERIOD_LINE].map((line) => line.exec(block)?.[1]));
  return new Map(found.filter((parts) => parts.every((part) => part !== undefined))
    .map(([name, limit, period]) => [name, { limit: Number(limit), period: Number(period) }]));
}

/** Throws if one is missing: its routes would only ever answer 503. */
export function requireLimiters(rules, bindings) {
  const missing = [...new Set(bindings)].filter((name) => !rules.has(name));
  if (missing.length) throw new Error(`wrangler.toml has no complete top-level [[ratelimits]] block for: ${missing.join(", ")}`);
}
