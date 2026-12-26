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

// The isolate copy of the site settings and modules (api/core/config-cache.ts,
// free-plan cost work 2026-12-26). The rules it must keep: an owner's change
// lands at once in the isolate that made it and within CONFIG_CACHE_TTL_MS
// everywhere else; login_required and invite_only never stay open after the
// owner closes them, and a failed read never leaves them open (fail closed).
import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { CONFIG_CACHE_TTL_MS, cachedRawConfig, forgetConfigCache } from "../api/core/config-cache.ts";
import { getSetting, settingStates } from "../api/core/site-settings.ts";
import { isModuleOn } from "../api/core/modules.ts";

async function ownerOf(env: TestEnv): Promise<ForgedSession> {
  const id = await seedUser(env.__sqlite, { username: "boss" + Math.floor(Math.random() * 1e9), role: "admin" });
  return forgeSession(env.__sqlite, id);
}
const put = (env: TestEnv, session: ForgedSession, body: unknown) => call(env, "/api/admin/settings", { method: "PUT", session, body });
const guestFeed = async (env: TestEnv) => (await call(env, "/api/posts")).status;
// Another isolate's desk write: the row changes, this isolate is not told.
const writeElsewhere = (env: TestEnv, key: string, value: string) => env.__sqlite.prepare(
  "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
).run("setting." + key, value);
// Counts how often the switchboard is read from D1.
function countingReads(env: TestEnv): { reads: () => number } {
  let reads = 0;
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const real = db.prepare.bind(db);
  db.prepare = (sql: string) => {
    if (/FROM site_settings WHERE key LIKE 'setting\.%'/.test(sql)) reads += 1;
    return real(sql);
  };
  return { reads: () => reads };
}

test("settings and modules are read once per isolate, not on every request", async () => {
  const env = makeEnv();
  const { reads } = countingReads(env);
  for (let i = 0; i < 5; i += 1) assert.equal(await guestFeed(env), 200);
  assert.equal(reads(), 1);
});

test("the owner closing login_required shuts guests out at once in the same isolate", async () => {
  const env = makeEnv();
  const boss = await ownerOf(env);
  assert.equal(await guestFeed(env), 200, "open, and now cached");
  assert.equal((await put(env, boss, { key: "login_required", value: true })).status, 200);
  assert.equal(await guestFeed(env), 403, "closed on the very next request");
  assert.equal((await put(env, boss, { key: "login_required", value: false })).status, 200);
  assert.equal(await guestFeed(env), 200, "and open again at once");
});

test("the owner closing invite_only lands at once in the same isolate", async () => {
  const env = makeEnv();
  const boss = await ownerOf(env);
  assert.equal(await getSetting(env, "invite_only"), false);
  assert.equal((await put(env, boss, { key: "invite_only", value: true })).status, 200);
  assert.equal(await getSetting(env, "invite_only"), true);
});

test("a change made in another isolate lands here within the TTL, never later", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const env = makeEnv();
  assert.equal(await guestFeed(env), 200);
  writeElsewhere(env, "login_required", "true");
  writeElsewhere(env, "invite_only", "true");
  t.mock.timers.tick(CONFIG_CACHE_TTL_MS);
  assert.equal(await guestFeed(env), 403, "login_required closed after the TTL");
  assert.equal(await getSetting(env, "invite_only"), true, "invite_only closed after the TTL");
});

test("a failed read is never cached: the access switches read closed, and an old open copy is not reused", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const env = makeEnv();
  assert.equal(await guestFeed(env), 200, "an open copy is cached");
  t.mock.timers.tick(CONFIG_CACHE_TTL_MS);
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const real = db.prepare.bind(db);
  let broken = true;
  db.prepare = (sql: string) => {
    if (broken && /site_settings WHERE key LIKE 'setting\./.test(sql)) throw new Error("D1 is having a moment");
    return real(sql);
  };
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal(await guestFeed(env), 403, "the expired open copy is not served; the failure reads closed");
    assert.equal(await getSetting(env, "invite_only"), true);
    assert.equal(await guestFeed(env), 403, "still closed while D1 fails");
  } finally {
    console.error = quiet;
  }
  broken = false;
  assert.equal(await guestFeed(env), 200, "the closed fallback was not cached either");
});

test("a read still in flight when the owner writes is never served afterwards", async () => {
  let release: (rows: unknown[]) => void = () => {};
  let reads = 0;
  const env = {
    FORUM_DB: {
      prepare: () => ({
        all: () => {
          reads += 1;
          if (reads === 1) return new Promise((resolve) => { release = (rows) => resolve({ results: rows }); });
          return Promise.resolve({ results: [{ kind: "s", k: "setting.login_required", v: "true" }] });
        },
      }),
    },
  } as unknown as Parameters<typeof cachedRawConfig>[0];
  const stale = cachedRawConfig(env);
  forgetConfigCache(); // the owner's write lands while the first read is out
  release([]);
  await stale;
  const states = await settingStates(env);
  assert.equal(states.get("login_required")?.value, true, "the pre-write copy is dropped");
  assert.equal(reads, 2);
});

test("two requests never wait on the same running read, but one request reads only once", async () => {
  let reads = 0;
  const releases: (() => void)[] = [];
  const env = {
    FORUM_DB: {
      prepare: () => ({
        all: () => {
          reads += 1;
          return new Promise((resolve) => { releases.push(() => resolve({ results: [] })); });
        },
      }),
    },
  } as unknown as Parameters<typeof cachedRawConfig>[0];
  const first = new Request("https://forum.test/a");
  const second = new Request("https://forum.test/b");
  void cachedRawConfig(env, first); // its request is cancelled: this read never ends
  const twin = [cachedRawConfig(env, second), cachedRawConfig(env, second)];
  assert.equal(reads, 2, "one read per request");
  releases[1]?.();
  await Promise.all(twin);
  await cachedRawConfig(env, new Request("https://forum.test/c"));
  assert.equal(reads, 2, "the finished copy serves the next request");
});

test("modules: an owner's switch lands at once in the same isolate", async () => {
  const env = makeEnv();
  const boss = await ownerOf(env);
  assert.equal(await isModuleOn(env, "polls"), true);
  assert.equal((await call(env, "/api/admin/modules", { method: "PUT", session: boss, body: { id: "polls", enabled: false } })).status, 200);
  assert.equal(await isModuleOn(env, "polls"), false);
});

test("separate databases never share a copy", async () => {
  const one = makeEnv();
  const two = makeEnv();
  writeElsewhere(two, "login_required", "true");
  assert.equal(await getSetting(one, "login_required"), false);
  assert.equal(await getSetting(two, "login_required"), true);
});

mock.reset();
