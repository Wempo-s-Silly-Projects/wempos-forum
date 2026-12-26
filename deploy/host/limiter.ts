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

// Rate limits without Cloudflare: one fixed window per key, counted in this
// process. Same shape the forum calls on Cloudflare (`limit({ key })` →
// `{ success }`) and the same limits wrangler.toml gives each binding.
// Windows are swept once a minute so memory stays flat under a flood.

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface LimitRule { readonly limit: number; readonly period: number }

export function makeLimiter(rule: LimitRule, now: () => number = Date.now): RateLimiterBinding & { sweep(): void } {
  const windows = new Map<string, { start: number; count: number }>();
  const periodMs = rule.period * 1000;
  return {
    async limit({ key }) {
      const at = now();
      const window = windows.get(key);
      if (!window || at - window.start >= periodMs) {
        windows.set(key, { start: at, count: 1 });
        return { success: rule.limit >= 1 };
      }
      window.count += 1;
      return { success: window.count <= rule.limit };
    },
    sweep() {
      const at = now();
      for (const [key, window] of windows) if (at - window.start >= periodMs) windows.delete(key);
    },
  };
}

// Reads the top-level [[ratelimits]] blocks out of wrangler.toml (the live
// site's own numbers), stopping at the first [env.*] table.
export function readLimitRules(toml: string): Map<string, LimitRule> {
  const rules = new Map<string, LimitRule>();
  const top = toml.split(/^\[env\./m)[0] ?? "";
  for (const block of top.split(/^\[\[ratelimits\]\]/m).slice(1)) {
    const name = /^\s*name\s*=\s*"([A-Z0-9_]+)"/m.exec(block)?.[1];
    const limit = /^\s*limit\s*=\s*(\d+)/m.exec(block)?.[1];
    const period = /^\s*period\s*=\s*(\d+)/m.exec(block)?.[1];
    if (name && limit && period) rules.set(name, { limit: Number(limit), period: Number(period) });
  }
  return rules;
}
