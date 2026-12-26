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

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import worker from "../worker.ts";
import { isAutoMaintenanceActive, setQuotaHold } from "../api/core/maintenance.ts";
import { parseUsage, runTursoUsageGuard, TURSO_FREE_LIMITS } from "../api/core/turso-usage.ts";
import { forumDb } from "../api/core/forum-db.ts";
import { LibsqlForumDb } from "../api/core/forum-db-libsql.ts";
import { makeEnv } from "./helpers/d1.ts";

const CONFIG = { TURSO_DATABASE_URL: "unused-in-test", TURSO_PLATFORM_TOKEN: "t", TURSO_ORG: "wempo" };

// The guard reads FORUM_DB through forumDb(); keep it on the D1 fake here.
function guardEnv(env: ReturnType<typeof makeEnv>) {
  return { FORUM_DB: forumDb(env), ...CONFIG };
}

function answer(share: number, status = 200): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(url), "https://api.turso.tech/v1/organizations/wempo/usage");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer t");
    const body = { organization: { usage: { rows_read: Math.round(TURSO_FREE_LIMITS.rowsRead * share), rows_written: 10, storage_bytes: 1 } } };
    return new Response(JSON.stringify(body), { status });
  });
}

test("the guard does nothing until Turso and its platform token are configured", async () => {
  const env = makeEnv();
  assert.equal(await runTursoUsageGuard({ FORUM_DB: forumDb(env) }, answer(0.99)), "off");
  assert.equal(await runTursoUsageGuard({ FORUM_DB: forumDb(env), TURSO_DATABASE_URL: "x", TURSO_ORG: "wempo" }, answer(0.99)), "off");
});

test("hold at 95%, keep holding at 92%, lift below 90%; the forum shows maintenance meanwhile", async () => {
  const env = makeEnv();
  const guard = guardEnv(env);
  assert.equal(await runTursoUsageGuard(guard, answer(0.5)), "ok");
  assert.equal(await isAutoMaintenanceActive(env), false);

  assert.equal(await runTursoUsageGuard(guard, answer(0.96)), "hold");
  assert.equal(await isAutoMaintenanceActive(env), true);
  const page = await worker.fetch(new Request("https://forum.test/api/posts"), env, { waitUntil() {}, passThroughOnException() {} } as never);
  assert.equal(page.status, 503);
  assert.equal((await page.json<{ code: string }>()).code, "maintenance_mode");

  assert.equal(await runTursoUsageGuard(guard, answer(0.92)), "warn", "between 90% and 95% the hold stays");
  assert.equal(await isAutoMaintenanceActive(env), true);

  assert.equal(await runTursoUsageGuard(guard, answer(0.1)), "ok");
  assert.equal(await isAutoMaintenanceActive(env), false, "a new month lifts it");
});

test("near the cap it warns; with no reading it leaves the hold alone", async () => {
  const env = makeEnv();
  const guard = guardEnv(env);
  assert.equal(await runTursoUsageGuard(guard, answer(0.85)), "warn");
  assert.equal(await runTursoUsageGuard(guard, answer(0.99)), "hold");
  assert.equal(await runTursoUsageGuard(guard, answer(0.1, 500)), "unknown");
  assert.equal(await runTursoUsageGuard(guard, (async () => new Response("{}"))), "unknown");
  assert.equal(await runTursoUsageGuard(guard, (async () => { throw new TypeError("offline"); })), "unknown");
  assert.equal(await isAutoMaintenanceActive(env), true, "still held");
});

test("usage is found wherever the platform API puts it", () => {
  assert.deepEqual(parseUsage({ usage: { rows_read: 1, rows_written: 2, storage_bytes: 3 } }), { rowsRead: 1, rowsWritten: 2, storageBytes: 3 });
  assert.deepEqual(parseUsage({ organization: { uuid: "u", usage: { rows_read: 5, rows_written: 6 } } }), { rowsRead: 5, rowsWritten: 6, storageBytes: 0 });
  assert.equal(parseUsage({ usage: { databases: 5, rows: 1000 } }), null);
  assert.equal(parseUsage("nope"), null);
});

test("a database from before migration 0124 still answers the maintenance check", async () => {
  const env = makeEnv();
  const db = forumDb(env);
  await db.exec("DROP TABLE automatic_maintenance_state");
  await db.exec("CREATE TABLE automatic_maintenance_state (id INTEGER PRIMARY KEY, active INTEGER NOT NULL DEFAULT 0, failure_streak INTEGER NOT NULL DEFAULT 0, success_streak INTEGER NOT NULL DEFAULT 0, last_checked_at TEXT, last_transition_at TEXT)");
  await db.exec("INSERT INTO automatic_maintenance_state (id, active) VALUES (1, 1)");
  assert.equal(await isAutoMaintenanceActive(env), true);
});

// Runs the minute cron on Turso settings and returns the URLs it fetched.
async function minuteCron(t: TestContext, dueMinute: number, startedMinute: number): Promise<string[]> {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1, 12, startedMinute) });
  t.mock.method(console, "error", () => {});
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    asked.push(input instanceof Request ? input.url : String(input));
    throw new TypeError("offline");
  });
  const env = { ...makeEnv(), ...CONFIG, TURSO_DATABASE_URL: "https://db.example.invalid", TURSO_AUTH_TOKEN: "t" };
  await worker.scheduled({ cron: "* * * * *", scheduledTime: Date.UTC(2026, 0, 1, 12, dueMinute) } as ScheduledController, env);
  return asked;
}
const USAGE_URL = "https://api.turso.tech/v1/organizations/wempo/usage";

test("the minute cron really asks Turso for its usage when the forum runs on Turso", async (t) => {
  // withRequestDb() blanks TURSO_DATABASE_URL for the run; the guard still has to see it.
  assert.ok((await minuteCron(t, 15, 15)).includes(USAGE_URL), "the usage API was never asked");
});

test("a guard tick that starts a minute late still runs", async (t) => {
  assert.ok((await minuteCron(t, 15, 16)).includes(USAGE_URL), "the late tick was skipped");
});

test("a tick due between guard runs stays quiet, however late it starts", async (t) => {
  assert.ok(!(await minuteCron(t, 14, 15)).includes(USAGE_URL));
});

test("requests on Turso share the maintenance switch's five-second cache", async () => {
  const client = createClient({ url: "file::memory:", intMode: "number" });
  await client.execute("CREATE TABLE automatic_maintenance_state (id INTEGER PRIMARY KEY, active, failure_streak, success_streak, last_checked_at, last_transition_at, quota_hold)");
  await client.execute("INSERT INTO automatic_maintenance_state VALUES (1, 0, 0, 0, NULL, NULL, 0)");
  const shared = new LibsqlForumDb(client);
  const first = LibsqlForumDb.requestView(shared);
  const second = LibsqlForumDb.requestView(shared);
  assert.equal(await isAutoMaintenanceActive({ FORUM_DB: first }), false);
  assert.equal(await isAutoMaintenanceActive({ FORUM_DB: second }), false);
  assert.equal(shared.roundTrips, 1, "the second request answers from the cache");
  // A changed switch still empties it for everybody.
  assert.equal(await setQuotaHold({ FORUM_DB: second }, true), true);
  assert.equal(await isAutoMaintenanceActive({ FORUM_DB: LibsqlForumDb.requestView(shared) }), true);
});
