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

// The every-minute cron's idle tick writes no row and scans no table (cost
// work 2026-12-26). It runs 1,440 times a day per site and used to read every
// site_settings row and write the maintenance row each time. Plus: a timer
// still fires on the minute, and the health monitor's stored row, not one
// isolate's memory, decides when a healthy check may skip its write.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";
import { healthCheckedLately, recordMaintenanceHealth } from "../api/core/maintenance.ts";
import { resetCounts } from "../api/core/write-behind.ts";

const MINUTE = { cron: "* * * * *", scheduledTime: Date.now() } as unknown as ScheduledController;
const healthyAssets = () => makeAssets((request) => new Response("ok", {
  headers: { "Content-Type": new URL(request.url).pathname.endsWith(".js") ? "text/javascript" : "text/html" },
}));
const changes = (env: TestEnv): number =>
  Number((env.__sqlite.prepare("SELECT total_changes() AS n").get() as { n: number }).n);
const tick = (env: TestEnv) => worker.scheduled(MINUTE, env);

// Records each statement the tick runs and how many rows it returned.
function recording(env: TestEnv) {
  const seen: { sql: string; rows: number }[] = [];
  const real = env.FORUM_DB;
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => new Proxy(statement, {
    get(target, key) {
      if (key === "bind") return (...values: unknown[]) => wrap(target.bind(...values), sql);
      if (key === "all" || key === "run" || key === "first" || key === "raw") {
        return async (...args: unknown[]) => {
          const result = await (Reflect.get(target, key) as (...a: unknown[]) => Promise<unknown>).apply(target, args);
          const rows = key === "first" ? (result === null ? 0 : 1) : ((result as { results?: unknown[] })?.results?.length ?? 0);
          seen.push({ sql, rows });
          return result;
        };
      }
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  const db = new Proxy(real, {
    get(target, key) {
      if (key === "prepare") return (sql: string) => wrap(target.prepare(sql), sql);
      if (key === "batch") return (statements: unknown[]) => { seen.push({ sql: "[batch]", rows: statements.length }); return target.batch(statements as never); };
      const value = Reflect.get(target, key) as unknown;
      return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  return { env: { ...env, FORUM_DB: db } as TestEnv, seen };
}

// Everything the tick asks must be answered from a key or an index.
function readsWholeTable(env: TestEnv, sql: string): boolean {
  if (/^SELECT 1 AS ok$/.test(sql.trim()) || /\bWHERE 0\b/.test(sql)) return false;
  const plan = env.__sqlite.prepare("EXPLAIN QUERY PLAN " + sql).all(...Array(sql.split("?").length - 1).fill("x")) as { detail: string }[];
  // import_jobs holds one row per community import ever started: a handful.
  return plan.some((step) => step.detail.startsWith("SCAN ") && step.detail !== "SCAN import_jobs");
}

test("an idle minute tick writes nothing and scans no table", async () => {
  resetCounts();
  const env = makeEnv({ ASSETS: healthyAssets() });
  await tick(env); // the very first check stores the monitor's row
  const before = changes(env);
  const { env: watched, seen } = recording(env);
  await tick(watched);
  assert.equal(changes(env) - before, 0, "the idle tick wrote rows");
  assert.ok(seen.length > 0, "the tick still checks something");
  for (const { sql } of seen) {
    assert.notEqual(sql, "[batch]", "no batch on an idle tick");
    assert.ok(!readsWholeTable(env, sql), "reads a whole table: " + sql.replace(/\s+/g, " "));
  }
});

async function admin(env: TestEnv) {
  const id = await seedUser(env.__sqlite, { username: "boss", role: "admin" });
  return { id, session: forgeSession(env.__sqlite, id) };
}

test("a timer set through the API still fires on the next minute tick", async () => {
  const env = makeEnv({ ASSETS: healthyAssets(), CAPTCHA: "off" });
  await tick(env);
  const boss = await admin(env);
  const post = seedPost(env.__sqlite, { authorId: boss.id, body: "a thread that closes" });
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: boss.session, body: { key: "topic-timers", value: true } })).status, 200);
  const at = new Date((now() + 3600) * 1000).toISOString();
  assert.equal((await call(env, `/api/admin/post-timers?post=${post}&kind=close`, { method: "PUT", session: boss.session, body: { at } })).status, 200);
  await tick(env);
  env.__sqlite.prepare("UPDATE site_settings SET value = json_set(value, '$.at', ?) WHERE key LIKE 'topic_timer.%'").run(now() - 1);
  await tick(env);
  assert.ok(env.__sqlite.prepare("SELECT 1 FROM thread_locks WHERE post_id = ?").get(post), "the timer fired");
});

const state = (env: TestEnv) => env.__sqlite.prepare("SELECT active, failure_streak FROM automatic_maintenance_state WHERE id = 1").get() as { active: number; failure_streak: number };

test("health monitor: three back-to-back failures switch maintenance on; calm successes write nothing", async () => {
  const env = makeEnv();
  const t0 = Date.now();
  await recordMaintenanceHealth(env, true, t0);
  const before = changes(env);
  await recordMaintenanceHealth(env, true, t0 + 60_000);
  assert.equal(changes(env) - before, 0, "a calm success skips the write");
  await recordMaintenanceHealth(env, false, t0 + 120_000);
  await recordMaintenanceHealth(env, false, t0 + 180_000);
  assert.deepEqual({ ...state(env) }, { active: 0, failure_streak: 2 });
  await recordMaintenanceHealth(env, false, t0 + 240_000);
  assert.equal(state(env).active, 1, "the third failure in a row turns maintenance on");
  for (const minute of [5, 6, 7]) await recordMaintenanceHealth(env, true, t0 + minute * 60_000);
  assert.equal(state(env).active, 0, "three successes in a row turn it off again");
});

// The daily cron skips its own check when the minute one ran lately. If the
// stored time only moved on a failure, that guard would never hold.
test("health monitor: on a calm day the stored check time stays recent, with a write every five minutes", async () => {
  const env = makeEnv();
  const t0 = Date.now();
  await recordMaintenanceHealth(env, true, t0);
  const before = changes(env);
  for (let minute = 1; minute <= 60; minute++) {
    const at = t0 + minute * 60_000;
    assert.equal(await healthCheckedLately(env, at), true, `minute ${minute}`);
    await recordMaintenanceHealth(env, true, at);
  }
  assert.equal(changes(env) - before, 12);
});

test("health monitor: the stored row decides, so a success after another isolate's failures or outage still counts", async () => {
  const env = makeEnv();
  const t0 = Date.now();
  await recordMaintenanceHealth(env, true, t0);
  await recordMaintenanceHealth(env, true, t0 + 60_000);
  // Another isolate stored two failures: this success must break the streak.
  env.__sqlite.prepare("UPDATE automatic_maintenance_state SET failure_streak = 2 WHERE id = 1").run();
  await recordMaintenanceHealth(env, true, t0 + 120_000);
  assert.deepEqual({ ...state(env) }, { active: 0, failure_streak: 0 });
  // Another isolate put the page up: successes from here must take it down.
  env.__sqlite.prepare("UPDATE automatic_maintenance_state SET active = 1, success_streak = 0 WHERE id = 1").run();
  for (const minute of [3, 4, 5]) await recordMaintenanceHealth(env, true, t0 + minute * 60_000);
  assert.equal(state(env).active, 0);
});
