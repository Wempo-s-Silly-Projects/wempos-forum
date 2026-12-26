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

// NodeBB import, wired end to end (api/import/jobs-nodebb.ts + routes.ts):
// the owner gives an address, the cron reads the old forum as a guest,
// writes it in, and cleans its topic pieces up. Count law: every post a
// guest could read is either here or listed.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { fakeNodebb, loadFixture, type FakeNodebb, type Fixture } from "./fixtures/import-nodebb/fake-nodebb.ts";
import { runImportTick } from "../api/import/jobs.ts";
import { newScanCursor, scanStep, takeFound } from "../api/import/nodebb/scan.ts";
import { NodebbClient } from "../api/import/nodebb/client.ts";
import { importRedirectLocation } from "../api/import/redirects.ts";

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const DAY = 86_400_000;
// The fixture's own host ends in .invalid, which is never a real forum.
const HOST = "https://waffles.example.com";
const ADDRESS = HOST + "/community";
const CONSENT = { ownerOfForum: true, membersTold: true };
/** Readable posts in the fixture that come over, and what's listed. */
const COMES = ["100", "101", "102", "110", "111", "112", "113", "131", "132", "200", "300", "301"];

interface World { env: TestEnv; fake: FakeNodebb; owner: ReturnType<typeof forgeSession>; fetchImpl: FakeNodebb["fetchImpl"] }

async function world(t: TestContext, fx: Fixture = loadFixture()): Promise<World> {
  const env = makeEnv();
  const owner = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "owner", role: "admin" }));
  const fake = fakeNodebb(fx);
  const fetchImpl: FakeNodebb["fetchImpl"] = async (url, init) => {
    assert.ok(url.startsWith(ADDRESS), "only the old forum is asked: " + url);
    return url.includes("/assets/") ? new Response("nope", { status: 404 }) : fake.fetchImpl(url, init);
  };
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => fetchImpl(url, init));
  return { env, fake, owner, fetchImpl };
}

const post = (w: World, path: string, body: Record<string, unknown> = {}) => call(w.env, "/api/admin/import/" + path, { method: "POST", session: w.owner, body });
const begin = (w: World, address = ADDRESS) => post(w, "nodebb/start", { address, consent: CONSENT });
const count = (w: World, sql: string) => Number((w.env.__sqlite.prepare(sql).get() as { n: number }).n);
const job = (w: World) => w.env.__sqlite.prepare("SELECT status, last_error, community_name, runner_json, settings_json FROM import_jobs ORDER BY id DESC LIMIT 1").get() as
  { status: string; last_error: string | null; community_name: string; runner_json: string; settings_json: string };
const tick = (w: World, nowMs = NOW, subrequestCap = 45) => runImportTick(w.env, nowMs, { fetchImpl: w.fetchImpl, sleep: async () => {}, subrequestCap });

async function until(w: World, want: string, cap = 45, nowMs = NOW): Promise<number> {
  for (let i = 1; i <= 200; i += 1) if ((await tick(w, nowMs, cap)).status === want) return i;
  throw new Error("never reached " + want + ": " + job(w).status + " " + job(w).last_error);
}

function assertAllHere(w: World): void {
  const here = (w.env.__sqlite.prepare("SELECT source_id FROM import_posts ORDER BY CAST(source_id AS INTEGER)").all() as { source_id: string }[]).map((r) => r.source_id);
  assert.deepEqual(here, COMES);
  const listed = (w.env.__sqlite.prepare("SELECT source_id FROM import_missing WHERE kind IN ('post', 'place') ORDER BY source_id").all() as { source_id: string }[]).map((r) => r.source_id);
  assert.deepEqual(listed, ["114", "130", "3", "6", "topic:12"], "empty, deleted, private boards and a deleted topic, once each");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM posts WHERE body LIKE '%shh%' OR body = 'mods' OR body LIKE '%Mod chat%'"), 0, "nothing private");
}

test("an address is enough: scan, go, every readable post here or listed, pieces cleaned up", async (t) => {
  const w = await world(t);
  assert.equal((await begin(w)).status, 201);
  await until(w, "scanned");
  assert.equal(job(w).community_name, "Waffle Guild");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_posts"), 0, "a scan writes no posts");
  const seen = await (await call(w.env, "/api/admin/import/status", { session: w.owner })).json<{ job: { source: string; scan: { posts: number }; estimate: { days: number } } }>();
  assert.equal(seen.job.source, "nodebb");
  assert.equal(seen.job.scan.posts, 14);
  assert.equal((await post(w, "go")).status, 200);
  await until(w, "done");
  assertAllHere(w);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_stage"), 0);
  assert.equal(w.fake.lastHeaders.Authorization, undefined);
});

test("one request a tick gives the same forum, across many topic pieces", async (t) => {
  const w = await world(t);
  await begin(w);
  assert.ok(await until(w, "scanned", 1) > 5);
  assert.ok(count(w, "SELECT COUNT(*) AS n FROM import_stage") > 2);
  await post(w, "go");
  await until(w, "done", 2);
  assertAllHere(w);
});

test("old topic and post links land on the imported topic", async (t) => {
  const w = await world(t);
  await begin(w);
  await until(w, "scanned");
  await post(w, "go");
  await until(w, "done");
  const at = (path: string) => importRedirectLocation(new Request("https://new.example.com" + path), w.env, new URL("https://new.example.com" + path));
  const root = (w.env.__sqlite.prepare("SELECT post_id FROM import_posts WHERE source_id = '110'").get() as { post_id: number }).post_id;
  const reply = (w.env.__sqlite.prepare("SELECT post_id FROM import_posts WHERE source_id = '111'").get() as { post_id: number }).post_id;
  assert.equal(await at("/community/topic/11/best-syrup"), "/posts/" + root);
  assert.equal(await at("/topic/11/best-syrup/3"), "/posts/" + root);
  assert.equal(await at("/community/post/111"), "/posts/" + root + "#reply-" + reply);
});

test("a small daily budget spreads it over days without losing or doubling anything", async (t) => {
  const w = await world(t);
  await begin(w);
  const settings = JSON.parse(job(w).settings_json) as Record<string, unknown>;
  w.env.__sqlite.prepare("UPDATE import_jobs SET settings_json = ?").run(JSON.stringify({ ...settings, dailyRowBudget: 60 }));
  let days = 0;
  for (; days < 40 && job(w).status !== "done"; days += 1) {
    for (let i = 0; i < 6 && job(w).status !== "done"; i += 1) {
      if (job(w).status === "scanned") await post(w, "go");
      await tick(w, NOW + days * DAY);
    }
  }
  assert.equal(job(w).status, "done");
  assertAllHere(w);
});

test("a slow forum waits, one that refuses pauses, and resume carries on without a token", async (t) => {
  const w = await world(t);
  await begin(w);
  w.fake.queue.push({ status: 503 });
  await tick(w);
  assert.deepEqual([job(w).status, job(w).last_error], ["scanning", "forum_slow"]);
  w.fake.queue.push({ status: 403 });
  await tick(w);
  assert.deepEqual([job(w).status, job(w).last_error], ["paused", "forum_refused"]);
  assert.equal((await post(w, "resume")).status, 200);
  assert.equal(job(w).status, "scanning");
  await until(w, "scanned");
  await post(w, "go");
  await tick(w, NOW, 2);
  assert.equal((await post(w, "pause")).status, 200);
  assert.equal((await tick(w)).ran, false);
  assert.equal((await post(w, "resume")).status, 200);
  assert.equal(job(w).status, "importing");
  await until(w, "done");
  assertAllHere(w);
});

test("cancel drops the topic pieces, and a topic that vanished is listed", async (t) => {
  const w = await world(t);
  await begin(w);
  await until(w, "scanned");
  assert.ok(count(w, "SELECT COUNT(*) AS n FROM import_stage") > 0);
  assert.equal((await post(w, "cancel")).status, 200);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_stage"), 0);
  await begin(w);
  await until(w, "scanned");
  await post(w, "go");
  w.fake.gone.add(20);
  await until(w, "done");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_missing WHERE source_id = 'topic:20'"), 1);
});

test("start says what's wrong with an address, and makes no job", async (t) => {
  const w = await world(t);
  const code = async (address: string): Promise<string> => (await (await begin(w, address)).json<{ code: string }>()).code;
  for (const bad of ["", "waffles", "http://waffles.example.com", "https://127.0.0.1", "https://localhost", "https://forum.internal", "https://a:b@waffles.example.com", "https://waffles.example.com:8443"]) {
    assert.equal(await code(bad), "import_forum_bad_address", bad);
  }
  w.fake.queue.push({ status: 403 });
  assert.equal(await code(ADDRESS), "import_forum_not_allowed");
  w.fake.queue.push({ status: 200, body: { hello: 1 } });
  assert.equal(await code(ADDRESS), "import_forum_not_nodebb");
  w.fake.queue.push({ status: 301, headers: { location: "https://elsewhere.example.com/api/config" } });
  assert.equal(await code(ADDRESS), "import_forum_moved", "never follows to another site");
  w.fake.queue.push({ status: 502 });
  assert.equal(await code(ADDRESS), "import_forum_forum_down");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_jobs"), 0);
});

test("only the owner can start it, with both boxes ticked and no other import going", async (t) => {
  const w = await world(t);
  const member = forgeSession(w.env.__sqlite, await seedUser(w.env.__sqlite, { username: "member" }));
  const body = { address: ADDRESS, consent: CONSENT };
  assert.equal((await call(w.env, "/api/admin/import/nodebb/start", { method: "POST", session: member, body })).status, 403);
  assert.equal((await call(w.env, "/api/admin/import/nodebb/start", { method: "POST", body })).status, 403);
  assert.equal((await post(w, "nodebb/start", { address: ADDRESS, consent: { ownerOfForum: true } })).status, 400);
  assert.equal(w.fake.calls.length, 0, "nobody asks the old forum before that");
  assert.equal((await begin(w)).status, 201);
  assert.equal((await begin(w)).status, 409);
});

test("takeFound empties the cursor's topic list and a topic seen again later is skipped", async () => {
  const fx = loadFixture();
  const fake = fakeNodebb(fx);
  const client = () => new NodebbClient({ baseUrl: ADDRESS, fetchImpl: fake.fetchImpl, forumUrl: "https://new.example.com", requestCap: 1 });
  let cursor = newScanCursor(ADDRESS);
  const tids: number[] = [];
  for (let i = 0; i < 30 && cursor.phase !== "done"; i += 1) {
    const result = await scanStep(client(), cursor);
    const taken = takeFound(result.cursor);
    if (tids.length === 0 && taken.found.units.length > 0) fx.topics[2]?.splice(0, 0, { ...(fx.topics[2][3] as NonNullable<typeof fx.topics[2]>[number]) });
    cursor = taken.cursor;
    assert.deepEqual([cursor.plan.units, cursor.plan.placeMissing], [[], []]);
    tids.push(...taken.found.units.map((u) => u.tid));
  }
  assert.equal(cursor.phase, "done");
  assert.equal(new Set(tids).size, tids.length, "each topic once");
});

test("pausing while a scan tick runs loses nothing, and a finished scan still waits for the go", async (t) => {
  const w = await world(t);
  await begin(w);
  const pausing = async (url: string, init: RequestInit): Promise<Response> => {
    w.env.__sqlite.prepare("UPDATE import_jobs SET status = 'paused' WHERE status = 'scanning'").run();
    return w.fetchImpl(url, init);
  };
  await runImportTick(w.env, NOW, { fetchImpl: pausing, sleep: async () => {} });
  assert.equal(job(w).status, "paused");
  await post(w, "resume");
  assert.equal(job(w).status, "scanned", "the whole scan fit in that tick, so it's the owner's turn");
  await post(w, "go");
  await until(w, "done");
  assertAllHere(w);
});

test("a post with more pictures than a tick can fetch still comes, the rest are listed", async (t) => {
  const fx = loadFixture();
  const first = fx.topics[1]?.[0]?.posts[0];
  assert.ok(first);
  first.content = "<p>party</p>" + Array.from({ length: 60 }, (_, i) => `<img src="/community/assets/uploads/files/${i}.png">`).join("");
  const w = await world(t, fx);
  await begin(w);
  await until(w, "scanned");
  await post(w, "go");
  await until(w, "done");
  assertAllHere(w);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_missing WHERE detail LIKE 'more than 40 pictures%'"), 20);
});

test("a board page or topic page that breaks part way is listed", async (t) => {
  const w = await world(t);
  await begin(w);
  const breaking = async (url: string, init: RequestInit): Promise<Response> => {
    if (/\/category\/2\/.*page=2/.test(url)) return new Response("{}", { status: 403, headers: { "content-type": "application/json" } });
    if (/\/topic\/13\/.*page=2/.test(url)) return Response.json("/topic/13/elsewhere");
    return w.fetchImpl(url, init);
  };
  const go = async (want: string) => { for (let i = 0; i < 50; i += 1) if ((await runImportTick(w.env, NOW, { fetchImpl: breaking, sleep: async () => {} })).status === want) return; throw new Error("stuck"); };
  await go("scanned");
  await post(w, "go");
  await go("done");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_missing WHERE source_id = '2' AND detail = 'the rest of it, from page 2'"), 1);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_missing WHERE source_id = 'topic:13'"), 1);
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_posts WHERE source_id = '131'"), 1, "its first page still came");
});

test("a topic page that answers without posts lists the topic", async (t) => {
  const w = await world(t);
  await begin(w);
  await until(w, "scanned");
  await post(w, "go");
  const blank = async (url: string, init: RequestInit): Promise<Response> =>
    /\/topic\/11\/.*page=2/.test(url) ? Response.json("/topic/11/elsewhere") : w.fetchImpl(url, init);
  for (let i = 0; i < 50 && job(w).status !== "done"; i += 1) await runImportTick(w.env, NOW, { fetchImpl: blank, sleep: async () => {} });
  assert.equal(job(w).status, "done");
  assert.equal(count(w, "SELECT COUNT(*) AS n FROM import_missing WHERE source_id = 'topic:11'"), 1);
});

test("an answer far too big for a real page is refused, and ticks that get killed stop the job", async (t) => {
  const w = await world(t);
  await begin(w);
  const huge = async (url: string, init: RequestInit): Promise<Response> =>
    (url.endsWith("/api/categories") ? Response.json({ categories: [], pad: "x".repeat(2_000_000) }) : w.fetchImpl(url, init));
  await runImportTick(w.env, NOW, { fetchImpl: huge, sleep: async () => {} });
  assert.deepEqual([job(w).status, job(w).last_error], ["paused", "forum_refused"]);
  await post(w, "resume");
  // A killed tick never saves: it leaves its lease behind, and the next one counts it.
  const killed = (before: number) => w.env.__sqlite.prepare("UPDATE import_jobs SET lease_until = 1, runner_json = json_set(runner_json, '$.failures', ?)").run(before);
  killed(0);
  await tick(w, NOW, 1);
  assert.equal(job(w).status, "scanning", "one is forgiven");
  killed(4);
  await tick(w);
  assert.equal(job(w).status, "failed");
});
