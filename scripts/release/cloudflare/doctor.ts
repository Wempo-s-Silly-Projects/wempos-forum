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

// Read-only: what can this token see? Changes nothing at Cloudflare. It can't
// prove that the token may upload or deploy; only a real upload shows that.
import type { CheckResult } from "../types.ts";
import type { Api } from "./api.ts";
import { migrationBlock, readWorkerConfig, type WorkerConfig } from "./config.ts";
import { readDeployment } from "./deploy.ts";
import { readErrorRate } from "./error-rate.ts";
import { appliedMigrationTag, versionInfo } from "./shapes.ts";

export interface DoctorContext {
  readonly api: Api;
  // /accounts/<id>, and the same plus /workers/scripts/<name>
  readonly account: string;
  readonly script: string;
  readonly accountId: string;
  readonly worker: string;
  readonly root: string;
  readonly env: string | undefined;
  readonly now: () => number;
  readonly clean: (text: string) => string;
}

const ANALYTICS_WINDOW_MS = 30 * 60_000;

async function check(ctx: DoctorContext, name: string, look: () => Promise<string>): Promise<CheckResult> {
  const started = ctx.now();
  let ok = true;
  let detail: string;
  try {
    detail = await look();
  } catch (error) {
    ok = false;
    detail = error instanceof Error ? error.message : "unknown error";
  }
  return { name, ok, ms: ctx.now() - started, detail: ctx.clean(detail) };
}

async function liveVersion(ctx: DoctorContext): Promise<string> {
  const { shares } = await readDeployment(ctx.api, ctx.script);
  const [most] = [...shares].sort((a, b) => b.percentage - a.percentage);
  if (!most) throw new Error("no live version");
  return most.versionId;
}

async function version(ctx: DoctorContext, versionId: string): Promise<string> {
  const info = versionInfo(await ctx.api.repeat("GET", `${ctx.script}/versions/${versionId}`, "read version"));
  return `${info.secretNames.length} secrets, ${Object.keys(info.vars).length} vars, ${info.bindings.length} bindings`;
}

async function migrations(ctx: DoctorContext, config: WorkerConfig): Promise<string> {
  const scripts = await ctx.api.repeat("GET", `${ctx.account}/workers/scripts`, "list Workers");
  return migrationBlock(config, appliedMigrationTag(scripts, ctx.worker)) ?? "nothing pending";
}

async function analytics(ctx: DoctorContext, versionId: string): Promise<string> {
  const now = ctx.now();
  const reading = await readErrorRate(ctx.api, {
    accountId: ctx.accountId, worker: ctx.worker, versionId, since: new Date(now - ANALYTICS_WINDOW_MS), now: new Date(now),
  });
  if ("problem" in reading) throw new Error(`${reading.problem} (needs Account Analytics: Read)`);
  return `${reading.rate.requests} requests, ${reading.rate.errors} errors in 30 minutes`;
}

async function databases(ctx: DoctorContext, config: WorkerConfig): Promise<string> {
  for (const id of config.databaseIds) {
    await ctx.api.repeat("GET", `${ctx.account}/d1/database/${encodeURIComponent(id)}`, "read D1 (needs D1: Read)");
  }
  return `${config.databaseIds.length} databases readable`;
}

export async function examine(ctx: DoctorContext): Promise<readonly CheckResult[]> {
  // Two reads feed the later checks. When one failed, those checks fail too,
  // with the same reason, instead of being skipped quietly.
  const [config, live] = await Promise.allSettled([readWorkerConfig(ctx.root, ctx.worker, ctx.env), liveVersion(ctx)]);
  const need = <T>(settled: PromiseSettledResult<T>): T => {
    if (settled.status === "fulfilled") return settled.value;
    throw settled.reason;
  };
  return [
    await check(ctx, "configuration", async () => `matches ${ctx.worker}, ${need(config).databaseIds.length} databases`),
    await check(ctx, "read deployments", async () => `${need(live).slice(0, 8)} is live`),
    await check(ctx, "read versions", async () => await version(ctx, need(live))),
    await check(ctx, "read migrations", async () => await migrations(ctx, need(config))),
    await check(ctx, "read analytics", async () => await analytics(ctx, need(live))),
    await check(ctx, "read D1", async () => await databases(ctx, need(config))),
  ];
}
