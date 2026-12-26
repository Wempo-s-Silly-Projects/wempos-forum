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

// The automatic maintenance page goes up after three bad health checks in a
// row, one a minute. At 03:17 UTC two crons fire at once.
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../worker.ts";
import { makeEnv } from "./helpers/d1.ts";

type TestEnv = ReturnType<typeof makeEnv>;
const MINUTE = { cron: "* * * * *" } as ScheduledController;
const DAILY = { cron: "17 3 * * *" } as ScheduledController;
const broken = (env: TestEnv): TestEnv => Object.assign(env, { ASSETS: { fetch: async () => new Response("no", { status: 500 }) } });
const streak = (env: TestEnv) => Number(env.__sqlite.prepare("SELECT failure_streak AS n FROM automatic_maintenance_state WHERE id = 1").get()?.n ?? 0);

test("one bad moment at 03:17 is one strike, whichever cron comes first", async () => {
  for (const order of [[MINUTE, DAILY], [DAILY, MINUTE]]) {
    const env = broken(makeEnv());
    env.__sqlite.prepare("INSERT OR REPLACE INTO automatic_maintenance_state (id, active, failure_streak, success_streak, last_checked_at) VALUES (1, 0, 0, 0, ?)")
      .run(new Date(Date.now() - 60_000).toISOString());
    for (const cron of order) await worker.scheduled(cron, env);
    assert.equal(streak(env), 1);
  }
});

test("a copy with only the daily cron still checks its health", async () => {
  const env = broken(makeEnv());
  env.__sqlite.prepare("INSERT OR REPLACE INTO automatic_maintenance_state (id, active, failure_streak, success_streak, last_checked_at) VALUES (1, 0, 0, 0, ?)")
    .run(new Date(Date.now() - 86_400_000).toISOString());
  await worker.scheduled(DAILY, env);
  assert.equal(streak(env), 1);
});
