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

// Community import, wired end to end (api/import/jobs.ts + routes.ts):
// owner starts a Discord import -> cron ticks scan -> owner says go ->
// ticks import inside the daily budget -> message links fixed -> done.
// Count law: every message the scan counted is either a post or listed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { fakeDiscord, loadFixture, type FakeDiscord, type Fixture } from "./fixtures/import-discord/fake-discord.ts";
import { runImportTick, type TickDeps } from "../api/import/jobs.ts";
import { openBotToken } from "../api/import/jobs-store.ts";
import { replaceTokens } from "../api/import/links.ts";
import { parseOptOut } from "../api/import/routes.ts";

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const DAY = 86_400_000;
const TOKEN = "fake-test-token-one".padEnd(60, "x");
const NEW_TOKEN = "fake-test-token-two".padEnd(60, "y");
const G = "100000000000000000";
const CONSENT = { ownerOfServer: true, membersTold: true, noPrivate: true };

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const ascii = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const u32be = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const pngChunk = (type: string, data: Uint8Array) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
const png = () => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", concat(u32be(4), u32be(4), Uint8Array.from([8, 6, 0, 0, 0]))),
  pngChunk("IDAT", Uint8Array.from([7])),
  pngChunk("IEND", new Uint8Array(0)),
);

/** The Pancake Club fixture with Discord-hosted pictures and three
 *  message links: to an earlier post, to a later one, to one that's gone. */
function fixture(): Fixture {
  const fx = loadFixture();
  for (const list of Object.values(fx.messages)) {
    for (const m of list) {
      for (const a of m.attachments ?? []) a.url = a.url.replace("https://cdn.example.invalid/", "https://cdn.discordapp.com/attachments/");
      if (m.id === "1456180895416320000") m.content = `carol's thoughts on https://discord.com/channels/${G}/301/1456074443980800000`;
      if (m.id === "1456180643758080000") {
        m.content = `see https://discord.com/channels/${G}/401/1456527428812800000 and https://discord.com/channels/${G}/301/999999999999999999`;
      }
    }
  }
  return fx;
}

interface World { env: TestEnv; fake: FakeDiscord; deps: TickDeps; owner: ReturnType<typeof forgeSession>; fx: Fixture }

async function world(): Promise<World> {
  const env = makeEnv();
  const ownerId = await seedUser(env.__sqlite, { username: "owner", role: "admin" });
  const fx = fixture();
  const fake = fakeDiscord(fx);
  const fetchImpl = async (url: string, init: RequestInit): Promise<Response> => {
    if (new URL(url).hostname === "cdn.discordapp.com") return new Response(png(), { status: 200, headers: { "content-type": "image/png" } });
    return fake.fetchImpl(url, init);
  };
  return { env, fake, fx, deps: { fetchImpl, sleep: async () => {} }, owner: forgeSession(env.__sqlite, ownerId) };
}

const startBody = (extra: Record<string, unknown> = {}) => ({ token: TOKEN, guildId: G, gapHours: 6, optOut: "", optOutPolicy: "anonymise", consent: CONSENT, ...extra });
const one = (env: TestEnv, sql: string, ...binds: (string | number)[]) => env.__sqlite.prepare(sql).get(...binds) as Record<string, unknown>;
const count = (env: TestEnv, sql: string, ...binds: (string | number)[]) => Number(one(env, sql, ...binds).n);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test reads a loose JSON shape
type Loose = Record<string, any>;
const status = async (w: World): Promise<{ job: Loose }> => (await call(w.env, "/api/admin/import/status", { session: w.owner })).json<{ job: Loose }>();

async function tickUntil(w: World, want: string, nowMs = NOW, max = 60): Promise<number> {
  for (let i = 0; i < max; i += 1) {
    const out = await runImportTick(w.env, nowMs, w.deps);
    if (out.status === want) return i + 1;
  }
  throw new Error("never reached " + want + ": " + JSON.stringify(one(w.env, "SELECT status, last_error FROM import_jobs ORDER BY id DESC LIMIT 1")));
}

test("start -> scan -> go -> import -> done: every message is a post or listed, links fixed, token wiped", async () => {
  const w = await world();
  const started = await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody({ optOut: "@Bob_B" }) });
  assert.equal(started.status, 201);
  const jobId = Number((await started.json<{ jobId: number }>()).jobId);
  const sealed = one(w.env, "SELECT bot_token_sealed FROM import_jobs WHERE id = ?", jobId).bot_token_sealed;
  assert.ok(typeof sealed === "string" && !sealed.includes(TOKEN), "token is sealed at rest");
  assert.equal(await openBotToken(w.env, jobId, sealed), TOKEN);

  await tickUntil(w, "scanned");
  const scanned = await status(w);
  assert.equal(scanned.job.status, "scanned");
  assert.equal(scanned.job.communityName, "Pancake Club");
  assert.equal(scanned.job.scan.posts, 17);
  assert.ok(scanned.job.estimate.days >= 1 && scanned.job.estimate.fits === true);
  assert.equal(JSON.stringify(scanned).includes(TOKEN), false, "the token never comes back");
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM posts"), 0, "a scan writes nothing");

  assert.equal((await call(w.env, "/api/admin/import/go", { method: "POST", session: w.owner, body: {} })).status, 200);
  await tickUntil(w, "done");

  const imported = count(w.env, "SELECT COUNT(*) AS n FROM import_posts WHERE job_id = ?", jobId);
  const missingPosts = count(w.env, "SELECT COUNT(*) AS n FROM import_missing WHERE job_id = ? AND kind = 'post'", jobId);
  assert.ok(imported > 0);
  assert.equal(imported + missingPosts, 17, "count law");
  assert.ok(count(w.env, "SELECT COUNT(*) AS n FROM attachments a JOIN attachment_chunks c ON c.attachment_id = a.id") >= 1, "pictures stored");
  assert.ok(count(w.env, "SELECT COUNT(*) AS n FROM import_missing WHERE job_id = ? AND reason = 'file_not_image'", jobId) >= 1, "the zip is listed");
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM posts WHERE instr(body, '{{discord-msg:') > 0"), 0, "no tokens left");
  const target = (source: string) => Number(one(w.env, "SELECT post_id FROM import_posts WHERE job_id = ? AND source_id = ?", jobId, source).post_id);
  const body = (source: string) => String(one(w.env, "SELECT p.body FROM import_posts ip JOIN posts p ON p.id = ip.post_id WHERE ip.job_id = ? AND ip.source_id = ?", jobId, source).body);
  assert.match(body("1456180895416320000"), new RegExp(`\\[/posts/${target("1456074443980800000")}\\]\\(/posts/${target("1456074443980800000")}\\)`));
  assert.match(body("1456180643758080000"), new RegExp(`/posts/${target("1456527428812800000")}\\)`));
  assert.match(body("1456180643758080000"), /https:\/\/discord\.com\/channels\/100000000000000000\/301\/999999999999999999/);
  assert.equal(one(w.env, "SELECT bot_token_sealed FROM import_jobs WHERE id = ?", jobId).bot_token_sealed, null, "token wiped");
  assert.equal(one(w.env, "SELECT u.username FROM import_members m JOIN users u ON u.id = m.user_id WHERE m.job_id = ? AND m.source_id = '112'", jobId).username, "former_member", "opt-out by name anonymised");
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM users WHERE username = 'bob_b'"), 0, "the opted-out name isn't used");

  const done = await status(w);
  assert.equal(done.job.progress.linksRewritten, 2);
  assert.equal(done.job.progress.linksOriginal, 1);
  assert.equal(done.job.report.posts, imported);
  const csv = await call(w.env, "/api/admin/import/missing.csv", { session: w.owner });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-disposition") ?? "", /attachment/);
  assert.match(await csv.text(), /^kind,reason,source_id,place,detail\n/);
  assert.equal((await runImportTick(w.env, NOW, w.deps)).ran, false, "nothing left to run");
});

test("search follows a link that was fixed after its post was indexed", async () => {
  const w = await world();
  const index = new Map<number, string>();
  const searchDb = {
    prepare: (sql: string) => ({ bind: (...values: unknown[]) => ({ sql, values }) }),
    batch: (statements: { sql: string; values: unknown[] }[]) => {
      for (const { sql, values } of statements) {
        if (sql.startsWith("DELETE")) { index.delete(Number(values[0])); continue; }
        for (const [id, body] of JSON.parse(String(values[0])) as [number, string][]) {
          assert.ok(!index.has(id), "a post is never indexed twice");
          index.set(id, body);
        }
      }
      return Promise.resolve(statements.map(() => ({ success: true, results: [], meta: { rows_written: 5 } })));
    },
  };
  Object.assign(w.env, { SEARCH_DB: searchDb });
  w.env.__sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES ('search', 1, 1, NULL)").run();
  await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() });
  await tickUntil(w, "scanned");
  await call(w.env, "/api/admin/import/go", { method: "POST", session: w.owner, body: {} });
  await tickUntil(w, "done");
  assert.equal(index.size, count(w.env, "SELECT COUNT(*) AS n FROM import_posts"));
  assert.deepEqual([...index.values()].filter((body) => body.includes("{{discord-msg:")), []);
});

test("a small daily budget spreads the import over UTC days and picks up where it stopped", async () => {
  const w = await world();
  await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() });
  await tickUntil(w, "scanned");
  w.env.__sqlite.prepare("UPDATE import_jobs SET settings_json = json_set(settings_json, '$.dailyRowBudget', 60)").run();
  await call(w.env, "/api/admin/import/go", { method: "POST", session: w.owner, body: {} });
  let day = 0;
  let sawWait = false;
  for (let i = 0; i < 200; i += 1) {
    const out = await runImportTick(w.env, NOW + day * DAY, w.deps);
    if (out.status === "done") break;
    const job = await status(w);
    if (job.job.waitingForBudget) {
      sawWait = true;
      assert.match(String(job.job.resumesAt), /T00:00:00\.000Z$/);
      const again = await runImportTick(w.env, NOW + day * DAY, w.deps);
      assert.equal(again.status, "importing", "same day: still waiting");
      day += 1;
    }
  }
  assert.ok(sawWait && day >= 2, "took more than one day");
  assert.equal(one(w.env, "SELECT status FROM import_jobs").status, "done");
  const imported = count(w.env, "SELECT COUNT(*) AS n FROM import_posts");
  const missingPosts = count(w.env, "SELECT COUNT(*) AS n FROM import_missing WHERE kind = 'post'");
  assert.equal(imported + missingPosts, 17, "count law holds across days");
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM (SELECT source_id FROM import_missing WHERE kind = 'post' GROUP BY source_id HAVING COUNT(*) > 1)"), 0, "nothing listed twice");
});

test("a bad token pauses the job; resuming with a new token carries on", async () => {
  const w = await world();
  await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() });
  w.fake.queue.push({ status: 401, body: { message: "401: Unauthorized" } });
  const out = await runImportTick(w.env, NOW, w.deps);
  assert.equal(out.status, "paused");
  const paused = await status(w);
  assert.equal(paused.job.lastError, "bad_token");
  assert.equal((await call(w.env, "/api/admin/import/resume", { method: "POST", session: w.owner, body: { token: "short" } })).status, 400);
  assert.equal((await call(w.env, "/api/admin/import/resume", { method: "POST", session: w.owner, body: { token: NEW_TOKEN } })).status, 200);
  const row = one(w.env, "SELECT id, status, last_error, bot_token_sealed FROM import_jobs");
  assert.equal(row.status, "scanning");
  assert.equal(row.last_error, null);
  assert.equal(await openBotToken(w.env, Number(row.id), row.bot_token_sealed), NEW_TOKEN);
  await tickUntil(w, "scanned");
  assert.match(w.fake.lastHeaders.Authorization ?? "", /^Bot fake-test-token-two/);
});

test("rate limits just wait for the next tick", async () => {
  const w = await world();
  await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() });
  w.fake.queue.push({ status: 429, body: { retry_after: 30 } });
  const out = await runImportTick(w.env, NOW, w.deps);
  assert.equal(out.status, "scanning");
  assert.equal(one(w.env, "SELECT last_error FROM import_jobs").last_error, "rate_limited");
  await tickUntil(w, "scanned");
});

test("start needs all three consent ticks, a server, and no other import running", async () => {
  const w = await world();
  const noConsent = await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody({ consent: { ownerOfServer: true, membersTold: true } }) });
  assert.equal(noConsent.status, 400);
  assert.equal((await noConsent.json<{ code: string }>()).code, "consent_required");
  assert.equal((await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody({ guildId: "nope" }) })).status, 400);
  assert.equal((await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody({ gapHours: 100 }) })).status, 400);
  assert.equal((await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() })).status, 201);
  assert.equal((await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() })).status, 409);
  assert.equal((await call(w.env, "/api/admin/import/go", { method: "POST", session: w.owner, body: {} })).status, 409, "go waits for the scan");
  assert.equal((await call(w.env, "/api/admin/import/cancel", { method: "POST", session: w.owner, body: {} })).status, 200);
  const row = one(w.env, "SELECT status, bot_token_sealed FROM import_jobs");
  assert.equal(row.status, "cancelled");
  assert.equal(row.bot_token_sealed, null);
  assert.equal((await runImportTick(w.env, NOW, w.deps)).ran, false);
});

test("two starts at the same moment make one import", async () => {
  const w = await world();
  const press = () => call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() });
  const answers = await Promise.all([press(), press(), press()]);
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [201, 409, 409]);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM import_jobs"), 1);
});

test("an import that gives up forgets the bot token", async () => {
  const w = await world();
  assert.equal((await call(w.env, "/api/admin/import/discord/start", { method: "POST", session: w.owner, body: startBody() })).status, 201);
  const refuse = { ...w.deps, fetchImpl: async () => new Response("{}", { status: 400 }) };
  assert.equal((await runImportTick(w.env, NOW, refuse)).status, "failed");
  const row = one(w.env, "SELECT status, bot_token_sealed FROM import_jobs");
  assert.equal(row.status, "failed");
  assert.equal(row.bot_token_sealed, null);
});

test("only the owner gets in: members and admins get 403, guests 401", async () => {
  const w = await world();
  const member = forgeSession(w.env.__sqlite, await seedUser(w.env.__sqlite, { username: "mem", role: "member" }));
  const staff = forgeSession(w.env.__sqlite, await seedUser(w.env.__sqlite, { username: "staffer", role: "moderator" }));
  for (const session of [member, staff]) {
    assert.equal((await call(w.env, "/api/admin/import/status", { session })).status, 403);
    assert.equal((await call(w.env, "/api/admin/import/discord/start", { method: "POST", session, body: startBody() })).status, 403);
    assert.equal((await call(w.env, "/api/admin/import/missing.csv", { session })).status, 403);
  }
  assert.equal((await call(w.env, "/api/admin/import/status", {})).status, 401);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM import_jobs"), 0);
});

test("check asks Discord who the bot is and which servers it's in; a bad token gets a friendly code", async () => {
  const w = await world();
  const realFetch = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(new URL(url).pathname);
    if (url.endsWith("/users/@me")) return Response.json({ id: "42", username: "pancake-mover" });
    return Response.json([{ id: G, name: "Pancake Club" }, { id: "x", name: "junk" }]);
  };
  try {
    const ok = await call(w.env, "/api/admin/import/discord/check", { method: "POST", session: w.owner, body: { token: TOKEN } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { bot: { name: "pancake-mover", id: "42" }, servers: [{ id: G, name: "Pancake Club" }] });
    assert.deepEqual(seen, ["/api/v10/users/@me", "/api/v10/users/@me/guilds"]);
    globalThis.fetch = async () => Response.json({ message: "401: Unauthorized" }, { status: 401 });
    const bad = await call(w.env, "/api/admin/import/discord/check", { method: "POST", session: w.owner, body: { token: TOKEN } });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json<{ code: string }>()).code, "import_bad_token");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("link tokens: in a [label](token) link only the address changes; unknown ones wait, then go back to Discord", () => {
  const known = new Map([["5", 77]]);
  assert.equal(replaceTokens("[here]({{discord-msg:5|https://discord.com/channels/1/2/5}})", known, false).body, "[here](/posts/77)");
  assert.equal(replaceTokens("see {{discord-msg:5|https://discord.com/channels/1/2/5}}", known, false).body, "see [/posts/77](/posts/77)");
  assert.equal(replaceTokens("x {{discord-msg:6|https://discord.com/channels/1/2/6}}", known, false).body, "x {{discord-msg:6|https://discord.com/channels/1/2/6}}");
  assert.equal(replaceTokens("x {{discord-msg:6|https://discord.com/channels/1/2/6}}", known, true).body, "x https://discord.com/channels/1/2/6");
});

test("opt-out list: ids and names, one per line", () => {
  assert.deepEqual(parseOptOut("123456789012345678\n@Carol\n\n  bob  "), { ids: ["123456789012345678"], names: ["carol", "bob"] });
  assert.deepEqual(parseOptOut(undefined), { ids: [], names: [] });
});
