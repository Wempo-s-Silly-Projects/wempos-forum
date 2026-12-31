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

// Turso usage guard (docs/off-cloudflare.md). Turso's free plan blocks a
// database until the month ends once a quota runs out. This reads the usage
// from the Platform API (never the database), warns from 80% of any cap, puts
// the upkeep page up at 95%, and takes it down again below 90%.
//
// Off unless the forum runs on Turso and TURSO_PLATFORM_TOKEN (secret) and
// TURSO_ORG are set. It asks the database handle, not TURSO_DATABASE_URL:
// withRequestDb() blanks that for the rest of the request.
import { setQuotaHold } from "./auto-maintenance.js";
import { usesTurso } from "./db.js";

// Free plan, checked 2026-12-17 (turso.tech/pricing).
export const TURSO_FREE_LIMITS = Object.freeze({ rowsRead: 500_000_000, rowsWritten: 10_000_000, storageBytes: 5_000_000_000 });
const WARN_AT = 0.8;
const HOLD_AT = 0.95;
const RELEASE_BELOW = 0.9;
const MAX_DEPTH = 4;

// Turso doesn't pin the reply's shape, so the counters are looked for at any
// depth. Null when there's none.
function findNumber(value, key, depth = 0) {
  if (!value || typeof value !== "object" || depth > MAX_DEPTH) return null;
  if (Number.isFinite(value[key])) return value[key];
  for (const child of Object.values(value)) {
    const found = findNumber(child, key, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

export function parseUsage(body) {
  const rowsRead = findNumber(body, "rows_read");
  const rowsWritten = findNumber(body, "rows_written");
  if (rowsRead === null || rowsWritten === null) return null;
  return { rowsRead, rowsWritten, storageBytes: findNumber(body, "storage_bytes") ?? 0 };
}

/** How full the fullest cap is, 0 to 1. */
export const usageShare = (usage) => Math.max(...Object.entries(TURSO_FREE_LIMITS).map(([name, limit]) => usage[name] / limit));

async function readUsage(env, fetcher) {
  try {
    const response = await fetcher(`https://api.turso.tech/v1/organizations/${encodeURIComponent(env.TURSO_ORG)}/usage`, {
      headers: { Authorization: `Bearer ${env.TURSO_PLATFORM_TOKEN}` },
    });
    if (response.ok) return parseUsage(await response.json());
    console.error("turso usage guard: platform API answered", response.status);
  } catch (error) {
    console.error("turso usage guard: platform API unreachable:", error instanceof Error ? error.name : "unknown");
  }
  return null;
}

/** @returns {Promise<"off" | "unknown" | "ok" | "warn" | "hold">} */
export async function runTursoUsageGuard(env, fetcher = fetch) {
  if (!usesTurso(env) || !env.TURSO_PLATFORM_TOKEN || !env.TURSO_ORG) return "off";
  const usage = await readUsage(env, fetcher);
  // Without a reading the hold stays as it is.
  if (!usage) return "unknown";
  const share = usageShare(usage);
  if (share >= HOLD_AT) {
    if (await setQuotaHold(env, true)) console.error("turso usage guard: quota hold ON", { share, ...usage });
    return "hold";
  }
  if (share < RELEASE_BELOW && (await setQuotaHold(env, false))) console.info("turso usage guard: quota hold lifted", { share });
  if (share < WARN_AT) return "ok";
  console.warn("turso usage guard: near the free cap", { share, ...usage });
  return "warn";
}
