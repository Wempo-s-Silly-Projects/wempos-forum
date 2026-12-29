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

// Turso usage guard (5.x -> 6.x migration period, docs/off-cloudflare.md).
// Turso's free plan blocks a database until the month ends once a quota runs
// out. Every 15 minutes this reads the org's usage from the Platform API
// (one fetch, never the database) and:
//   - logs a warning from 80% of any cap,
//   - turns on the quota hold at 95% (the maintenance page, upkeep scene),
//   - lifts the hold below 90% (normally the next month).
// Needs TURSO_PLATFORM_TOKEN (secret) and TURSO_ORG; without them, or while
// the forum is still on D1, it does nothing.
import { setQuotaHold } from "./maintenance.ts";
import { type ForumDb } from "./forum-db.ts";

// Free plan, checked 2026-12-17 (turso.tech/pricing).
export const TURSO_FREE_LIMITS = Object.freeze({ rowsRead: 500_000_000, rowsWritten: 10_000_000, storageBytes: 5_000_000_000 });
const WARN_AT = 0.8;
const HOLD_AT = 0.95;
const RELEASE_BELOW = 0.9;
export const GUARD_EVERY_MINUTES = 15;

export interface TursoUsageEnv {
  readonly FORUM_DB?: ForumDb;
  readonly TURSO_DATABASE_URL?: string | undefined;
  readonly TURSO_PLATFORM_TOKEN?: string | undefined;
  readonly TURSO_ORG?: string | undefined;
}

export interface TursoUsage { rowsRead: number; rowsWritten: number; storageBytes: number }

// The docs don't pin the response shape, so look for the three counters at
// any depth under the answer. A counter that isn't found is null.
function findNumber(value: unknown, key: string, depth = 0): number | null {
  if (!value || typeof value !== "object" || depth > 4) return null;
  const record = value as Record<string, unknown>;
  if (typeof record[key] === "number" && Number.isFinite(record[key])) return record[key];
  for (const child of Object.values(record)) {
    const found = findNumber(child, key, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

export function parseUsage(body: unknown): TursoUsage | null {
  const rowsRead = findNumber(body, "rows_read");
  const rowsWritten = findNumber(body, "rows_written");
  const storageBytes = findNumber(body, "storage_bytes");
  if (rowsRead === null || rowsWritten === null) return null;
  return { rowsRead, rowsWritten, storageBytes: storageBytes ?? 0 };
}

export function usageShare(usage: TursoUsage, limits = TURSO_FREE_LIMITS): number {
  return Math.max(usage.rowsRead / limits.rowsRead, usage.rowsWritten / limits.rowsWritten, usage.storageBytes / limits.storageBytes);
}

export type GuardOutcome = "off" | "unknown" | "ok" | "warn" | "hold";

export async function runTursoUsageGuard(env: TursoUsageEnv, fetcher: typeof fetch = fetch): Promise<GuardOutcome> {
  if (!env.TURSO_DATABASE_URL || !env.TURSO_PLATFORM_TOKEN || !env.TURSO_ORG) return "off";
  let usage: TursoUsage | null = null;
  try {
    const response = await fetcher(`https://api.turso.tech/v1/organizations/${encodeURIComponent(env.TURSO_ORG)}/usage`, {
      headers: { Authorization: `Bearer ${env.TURSO_PLATFORM_TOKEN}` },
    });
    usage = response.ok ? parseUsage(await response.json()) : null;
    if (!response.ok) console.error("turso usage guard: platform API answered", response.status);
  } catch (error) {
    console.error("turso usage guard: platform API unreachable:", error instanceof Error ? error.name : "unknown");
  }
  // Without a reading, leave the hold as it is rather than guess.
  if (!usage) return "unknown";

  const share = usageShare(usage);
  if (share >= HOLD_AT) {
    if (await setQuotaHold(env, true)) console.error("turso usage guard: quota hold ON", { share, ...usage });
    return "hold";
  }
  if (share < RELEASE_BELOW && await setQuotaHold(env, false)) console.info("turso usage guard: quota hold lifted", { share });
  if (share >= WARN_AT) {
    console.warn("turso usage guard: near the free cap", { share, ...usage });
    return "warn";
  }
  return "ok";
}
