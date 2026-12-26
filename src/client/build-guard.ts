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

export const VERSION_PROBE_MAX_AGE_MS = 60_000;

// Every route change used to ask /api/version again, and each ask is one
// Worker request against the free plan's daily cap. One answer is good for
// a minute: boot, the route guard and the stale-build timer share it. A
// failed probe isn't kept, so the next caller asks again. `held` is the build
// the service worker serves this whole page from (boot-loader.ts): that page
// can't mix builds (sw.js refuses another build's module), so its own stamp is the first minute's answer.
/**
 * @param {{ api: (path: string) => Promise<unknown>, now?: () => number, maxAgeMs?: number, held?: string }} options
 * @returns {() => Promise<unknown>}
 */
export function createVersionProbe({ api, now = Date.now, maxAgeMs = VERSION_PROBE_MAX_AGE_MS, held = "" }: {
  api: (path: string) => Promise<unknown>;
  now?: () => number;
  maxAgeMs?: number;
  held?: string | undefined;
}): () => Promise<unknown> {
  const cut = held.lastIndexOf("@");
  let cached: { at: number; reply: Promise<unknown> } | null = cut > 0
    ? { at: now(), reply: Promise.resolve({ version: held.slice(0, cut), commit: held.slice(cut + 1) }) }
    : null;
  return () => {
    if (cached && now() - cached.at < maxAgeMs) return cached.reply;
    const reply = api("/api/version");
    const entry = { at: now(), reply };
    cached = entry;
    reply.catch(() => { if (cached === entry) cached = null; });
    return reply;
  };
}

// A tab's module map belongs to the build that loaded its HTML. Before a
// lazy route import, make sure the server has not moved to another build.
export async function reloadIfStaleBuild({ api, servedBuild, reload }: {
  api?: ((path: string) => Promise<unknown>) | null;
  servedBuild?: string | null;
  reload?: (() => void) | null;
}): Promise<boolean> {
  if (!servedBuild || typeof api !== "function" || typeof reload !== "function") return false;

  let info: { version?: unknown; commit?: unknown } | null | undefined;
  try {
    info = (await api("/api/version")) as typeof info;
  } catch {
    // A transient version-probe failure must not strand an otherwise usable
    // route; the existing session/setup reads still report their own errors.
    return false;
  }

  const version = typeof info?.version === "string" ? info.version : "";
  const commit = typeof info?.commit === "string" ? info.commit : "";
  const liveBuild = [version, commit].filter(Boolean).join("@");
  if (!liveBuild || liveBuild === servedBuild) return false;

  reload();
  return true;
}
