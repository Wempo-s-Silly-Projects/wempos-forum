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

// The Worker's side of the live connection (api/live/live.ts): who may open
// one, what the hub is told, and that a missing or broken hub never costs a
// member anything but the liveness.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeHubRuntime, liveBinding } from "./helpers/live.ts";
import { e2eConfigText } from "./e2e/server.ts";

async function world() {
  const env = makeEnv();
  const db = env.__sqlite;
  const ana = await seedUser(db, { username: "ana" });
  const ben = await seedUser(db, { username: "ben" });
  const runtime = new FakeHubRuntime(env);
  const hub = liveBinding(runtime);
  (env as unknown as Record<string, unknown>).LIVE_HUB = hub.binding;
  const tasks: Promise<unknown>[] = [];
  const context = { waitUntil: (task: Promise<unknown>) => { tasks.push(task); } } as unknown as ExecutionContext;
  return { env, db, ana, ben, runtime, hub, context, settled: () => Promise.all(tasks) };
}

const open = (env: Awaited<ReturnType<typeof world>>["env"], { session, origin = ORIGIN, headers = {} }:
{ session?: ForgedSession; origin?: string | null; headers?: Record<string, string> } = {}) =>
  call(env, "/api/live", {
    headers: { Upgrade: "websocket", ...(origin ? { Origin: origin } : {}), ...headers },
    ...(session ? { session } : {}),
  });

test("a member's connection tells the hub who they are, whom they block and their unread count", async () => {
  const { env, db, ana, ben, hub } = await world();
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(ben, ana, now());
  const answer = await open(env, { session: forgeSession(db, ana), headers: { "X-Live-Visitor": '{"userId":1,"staff":true}' } });
  assert.equal(answer.status, 101);
  assert.deepEqual(hub.visitors, [{ userId: ana, staff: false, key: "member:" + ana, blocked: [ben], unread: 0 }]);
  assert.equal(hub.connectHeaders[0]?.get("Cookie"), null, "the session cookie stays in the Worker");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM presence WHERE user_id = ?").get(ana)?.n, 1);
});

test("a guest connects as nobody, and their address is not passed on", async () => {
  const { env, hub } = await world();
  assert.equal((await open(env, { headers: { "CF-Connecting-IP": "203.0.113.7" } })).status, 101);
  assert.equal(hub.visitors[0]?.userId, 0);
  assert.equal(hub.visitors[0]?.staff, false);
  assert.doesNotMatch(JSON.stringify(hub.visitors), /203\.0\.113/);
});

test("another site can't open one with a member's cookie, and neither can a request with no Origin", async () => {
  const { env, db, ana, hub } = await world();
  const session = forgeSession(db, ana);
  assert.equal((await open(env, { session, origin: "https://evil.example" })).status, 403);
  assert.equal((await open(env, { session, origin: null })).status, 403);
  assert.deepEqual(hub.visitors, []);
});

test("a plain GET, a missing hub and a full hub each get a clear refusal", async () => {
  const { env, hub } = await world();
  assert.equal((await call(env, "/api/live", { headers: { Origin: ORIGIN } })).status, 426);
  hub.control.connectStatus = 503;
  assert.equal((await open(env)).status, 503);
  hub.control.connectStatus = 429;
  assert.equal((await open(env)).status, 429);
  delete (env as unknown as Record<string, unknown>).LIVE_HUB;
  assert.equal((await open(env)).status, 404);
});

test("login_required keeps guests off the live connection too", async () => {
  const { env, db, hub } = await world();
  db.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', ?)").run(now());
  assert.equal((await open(env)).status, 403);
  assert.deepEqual(hub.visitors, []);
});

test("a banned member gets no presence row from connecting", async () => {
  const { env, db, ana } = await world();
  seedBan(db, ana);
  await open(env, { session: forgeSession(db, ana) });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM presence").get()?.n, 0);
});

test("posting a reply reaches a tab that watches the post, through the real routes", async () => {
  const { env, db, ana, ben, runtime, context, settled } = await world();
  const root = seedPost(db, { authorId: ana, body: "root" });
  const tab = await runtime.join({ userId: ana, key: "member:" + ana });
  await runtime.say(tab, { watch: root });
  const answer = await call(env, `/api/posts/${root}/replies`, { method: "POST", body: { body: "hello!" }, session: forgeSession(db, ben), context });
  assert.equal(answer.status, 201);
  await settled();
  assert.equal(tab.of("reply").length, 1);
  assert.deepEqual(tab.of("unread").map((message) => message.count), [1]);
});

test("reads and refused writes never wake the hub", async () => {
  const { env, db, ana, hub, context } = await world();
  seedPost(db, { authorId: ana, body: "root" });
  await call(env, "/api/posts", { context });
  await call(env, "/api/posts", { method: "POST", body: { body: "no session" }, context });
  await call(env, "/api/presence", { method: "POST", body: {}, session: forgeSession(db, ana), context });
  assert.deepEqual(hub.calls.filter((path) => path.startsWith("/poke")), []);
});

test("a broken hub never fails a write, and is then left alone for a while", async () => {
  const { env, db, ana, ben, hub, context, settled } = await world();
  const root = seedPost(db, { authorId: ana, body: "root" });
  const session = forgeSession(db, ben);
  hub.control.broken = true;
  for (const body of ["one", "two"]) {
    assert.equal((await call(env, `/api/posts/${root}/replies`, { method: "POST", body: { body }, session, context })).status, 201);
    await settled();
  }
  assert.equal(hub.calls.length, 1);
  assert.equal((await open(env)).status, 503);
  assert.equal((await call(env, "/api/presence")).status, 200);
});

test("connected members are listed as online without a fresh heartbeat; invisible, banned and blocked ones aren't", async () => {
  const { env, db, ana, ben, runtime } = await world();
  const old = now() - 7_200;
  const people = [ana, ben];
  for (const username of ["cat", "dan"]) people.push(await seedUser(db, { username }));
  const [, , cat, dan] = people as [number, number, number, number];
  for (const id of people) {
    db.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, ?)").run(id, old, id === cat ? 1 : 0);
    await runtime.join({ userId: id, key: "member:" + id });
  }
  seedBan(db, dan);
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(ben, ana, now());
  const names = async (session?: ForgedSession) => {
    const answer = await call(env, "/api/presence", session ? { session } : {});
    return (await answer.json<{ online: { username: string }[] }>()).online.map((member) => member.username).sort();
  };
  assert.deepEqual(await names(), ["ana", "ben"]);
  assert.deepEqual(await names(forgeSession(db, ana)), ["ana"]);
});

test("the page is told about live connections only where the hub exists", async () => {
  const { env } = await world();
  assert.match(await (await call(env, "/")).text(), /<meta name="live-connection" content="1">/);
  assert.doesNotMatch(await (await call(makeEnv(), "/")).text(), /live-connection/);
});

test("beta has the live connection; the live site polls and needs no new Durable Object class", async () => {
  const { unstable_readConfig: readConfig } = await import("wrangler");
  const config = join(import.meta.dirname, "..", "wrangler.toml");
  const settings = (env: string) => readConfig({ config, env }, { hideWarnings: true });
  const names = (env: string) => settings(env).durable_objects.bindings.map(({ name }) => name);
  const tags = (env: string) => settings(env).migrations.map(({ tag }) => tag);
  // "" is the live site. Its Worker is at v1, so only v1 can be tested before anybody gets it.
  assert.deepEqual([names(""), tags("")], [["ANUBIS"], ["v1"]]);
  assert.deepEqual([names("beta"), tags("beta")], [["ANUBIS", "LIVE_HUB"], ["v1", "v2"]]);
});

test("the browser check's forum has the live connection, whatever the live site has", async () => {
  const { unstable_readConfig: readConfig } = await import("wrangler");
  const dir = mkdtempSync(join(tmpdir(), "e2e-config-"));
  try {
    const config = join(dir, "wrangler.toml");
    const once = e2eConfigText(readFileSync(join(import.meta.dirname, "..", "wrangler.toml"), "utf8"));
    writeFileSync(config, once);
    const settings = readConfig({ config, env: "" }, { hideWarnings: true });
    assert.deepEqual(settings.durable_objects.bindings.map(({ name }) => name), ["ANUBIS", "LIVE_HUB"]);
    assert.deepEqual(settings.migrations.map(({ tag }) => tag), ["v1", "v2"]);
    assert.equal(e2eConfigText(once), once, "never added twice");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
