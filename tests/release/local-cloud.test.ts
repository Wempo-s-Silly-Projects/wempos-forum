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

// The local cloud has to behave like Cloudflare, or a rehearsal proves
// nothing. Cheap mode always runs; the tests on real workerd builds need
//   RELEASE_REHEARSAL=1 node --test tests/release/local-cloud.test.ts
// and compare the commit in RELEASE_REHEARSAL_OLD with this checkout.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, type TestContext } from "node:test";
import { ROOT, runtimeVars } from "./cloud/builds.ts";
import { deploymentProblem, overrideFor, pickByPoint, startsWorker } from "./cloud/routing.ts";
import { type FunctionBuild, type LocalCloud, type LocalCloudOptions, startLocalCloud } from "./local-cloud.ts";

const REAL = process.env.RELEASE_REHEARSAL === "1";
const OLD_COMMIT = process.env.RELEASE_REHEARSAL_OLD ?? "d32ea856";

const says = (text: string, extra: Partial<FunctionBuild> = {}): FunctionBuild => ({ handler: () => new Response(text), ...extra });
const release = (stamp: string) => ({ commit: stamp, message: `release ${stamp}`, vars: { COMMIT_SHA: stamp } });

async function cheap(t: TestContext, options: Partial<LocalCloudOptions> = {}): Promise<LocalCloud> {
  const cloud = await startLocalCloud({ source: says("old"), ...options });
  t.after(() => cloud.stop());
  return cloud;
}

async function uploaded(cloud: LocalCloud, source: FunctionBuild | string, stamp = "new1234"): Promise<{ stable: string; candidate: string }> {
  const stable = (await cloud.live())[0]?.versionId ?? "";
  cloud.setSource(source);
  return { stable, candidate: await cloud.upload(release(stamp)) };
}

const split = (stable: string, candidate: string, percentage: number) => [
  { versionId: stable, percentage: 100 - percentage }, { versionId: candidate, percentage },
];

test("override header: right worker, readable, last one wins", () => {
  assert.equal(overrideFor('forum="a-1"', "forum"), "a-1");
  assert.equal(overrideFor('accounts="b", forum="a"', "forum"), "a");
  assert.equal(overrideFor('accounts="b"', "forum"), null);
  assert.equal(overrideFor("forum=a", "forum"), null);
  assert.equal(overrideFor('forum="a", nonsense', "forum"), null);
  assert.equal(overrideFor(undefined, "forum"), null);
});

test("a growing percentage never takes a visitor off the new version", () => {
  for (let point = 0; point < 100; point += 0.5) {
    const seen = [0, 5, 25, 60, 100].map((percentage) =>
      pickByPoint([{ versionId: "new", percentage }, { versionId: "old", percentage: 100 - percentage }], point));
    assert.deepEqual(seen, [...seen].sort().reverse(), `point ${point} flipped back: ${seen.join()}`);
    assert.equal(seen[0], "old");
    assert.equal(seen[4], "new");
  }
});

test("deployments Cloudflare refuses", () => {
  const known = (id: string): boolean => id !== "ghost";
  const a = { versionId: "a", percentage: 100 };
  assert.equal(deploymentProblem([a], known), null);
  assert.equal(deploymentProblem([a, { versionId: "b", percentage: 0 }], known), null);
  assert.match(deploymentProblem([], known) ?? "", /one or two/);
  assert.match(deploymentProblem([a, { versionId: "b", percentage: 0 }, { versionId: "c", percentage: 0 }], known) ?? "", /one or two/);
  assert.match(deploymentProblem([a, { versionId: "b", percentage: 1 }], known) ?? "", /100/);
  assert.match(deploymentProblem([{ versionId: "ghost", percentage: 100 }], known) ?? "", /no version ghost/);
  assert.match(deploymentProblem([{ versionId: "a", percentage: 50 }, { versionId: "a", percentage: 50 }], known) ?? "", /twice/);
});

test("static assets don't count as Worker requests", () => {
  const rules = ["/*", "!/js/*", "!/og-image.*"];
  assert.equal(startsWorker(rules, "/posts/1"), true);
  assert.equal(startsWorker(rules, "/js/app.js"), false);
  assert.equal(startsWorker(rules, "/og-image.png"), false);
});

test("only the real site's own addresses change locally; wrong values stay wrong", () => {
  const rules = { origins: { "https://real.example": "http://127.0.0.1:1" }, captcha: false, raiseRateLimits: true };
  assert.deepEqual(runtimeVars({ SITE_ORIGIN: "https://real.example", ADMIN_ORIGIN: "https://typo.example", CAPTCHA: "anubis" }, rules),
    { SITE_ORIGIN: "http://127.0.0.1:1", ADMIN_ORIGIN: "https://typo.example", CAPTCHA: "off" });
});

test("an uploaded version is reachable by override only once it is in the deployment", async (t) => {
  const cloud = await cheap(t);
  const { stable, candidate } = await uploaded(cloud, says("new"));
  const headers = cloud.overrideHeaders(candidate);
  assert.equal((await cloud.visitor(["/"], { headers })).sightings[0]?.excerpt, "old", "not deployed: override ignored");
  await cloud.deploy(split(stable, candidate, 0), "0%");
  assert.equal((await cloud.visitor(["/"], { headers })).sightings[0]?.excerpt, "new");
  assert.deepEqual((await cloud.visitor(["/"], { times: 50 })).byVersion, { [stable]: 50 });
  const other = { "Cloudflare-Workers-Version-Overrides": `accounts="${candidate}"` };
  assert.equal((await cloud.visitor(["/"], { headers: other })).sightings[0]?.excerpt, "old");
  assert.deepEqual(cloud.traffic(candidate), { visitors: 0, overrides: 1, ignored: 0, crons: 0, status5xx: 0, exceptions: 0 });
  assert.equal(cloud.traffic(stable).ignored, 2);
});

test("splits by percentage, and a version key sticks", async (t) => {
  let turn = 0;
  const cloud = await cheap(t, { random: () => (turn++ % 100) / 100 });
  const { stable, candidate } = await uploaded(cloud, says("new"));
  await cloud.deploy(split(stable, candidate, 10), "10%");
  assert.deepEqual((await cloud.visitor(["/"], { times: 100 })).byVersion, { [stable]: 90, [candidate]: 10 });
  for (const key of ["ann", "bob", "cleo"]) {
    assert.equal(Object.keys((await cloud.visitor(["/"], { key, times: 10 })).byVersion).length, 1, key);
  }
});

test("vars and secrets are inherited from the newest upload, not from the live version", async (t) => {
  const cloud = await cheap(t, { secrets: { CHAT_LINK_TOKEN: "x" }, commit: "old1234" });
  cloud.setSource(says("new", { vars: { VERSION: "2" } }));
  await cloud.changeSettings({ vars: { MAINTENANCE_MODE: "on" }, secrets: { RELAY_KEYS_ACCOUNTS: null } });
  const unstamped = await cloud.version(await cloud.upload({ commit: "new1234", message: "m", vars: {} }));
  assert.deepEqual(unstamped.vars, { COMMIT_SHA: "old1234", MAINTENANCE_MODE: "on", VERSION: "2" });
  assert.deepEqual(unstamped.secretNames, ["CHAT_LINK_TOKEN", "PASSWORD_PEPPER", "SETUP_SECRET"]);
  const said = await cloud.version(await cloud.upload({ ...release("new1234"), vars: { COMMIT_SHA: "", MAINTENANCE_MODE: "off" } }));
  assert.equal(said.vars.COMMIT_SHA, "");
  assert.equal(said.vars.MAINTENANCE_MODE, "off");
  const live = await cloud.version((await cloud.live())[0]?.versionId ?? "");
  assert.equal(live.vars.MAINTENANCE_MODE, undefined);
  assert.ok(live.secretNames.includes("RELAY_KEYS_ACCOUNTS"));
  await assert.rejects(cloud.changeSettings({ vars: { A: "1" } }, { deploy: true }), /isn't the live one/);
});

test("a direct deploy without keep-vars loses the stamp and dashboard vars", async (t) => {
  const cloud = await cheap(t, { dashboardVars: { TURSO_ORG: "x" } });
  const info = await cloud.version(await cloud.deployDirectly({ commit: "c", message: "bare", vars: {} }, { keepVars: false }));
  assert.deepEqual(info.vars, {});
  assert.deepEqual(await cloud.live(), [{ versionId: info.versionId, percentage: 100 }]);
});

test("error rates: 500s, exceptions, unknown and late numbers", async (t) => {
  const broken: FunctionBuild = {
    handler: (request) => {
      if (request.url.endsWith("/throws")) throw new Error("boom");
      return new Response("", { status: request.url.endsWith("/500") ? 500 : 200 });
    },
  };
  const since = new Date(Date.now() - 1000);
  const cloud = await cheap(t, { source: broken });
  const [live] = await cloud.live();
  const id = live?.versionId ?? "";
  assert.equal((await cloud.visitor(["/", "/500", "/throws", "/"])).broken.length, 2);
  assert.deepEqual(await cloud.errorRate(id, since), { requests: 4, errors: 2 });
  assert.deepEqual(await cloud.errorRate(id, new Date(Date.now() + 1000)), { requests: 0, errors: 0 });
  cloud.inject("error-rate");
  assert.equal(await cloud.errorRate(id, since), null);
  const strict = await cheap(t, { source: broken, errorsAre: "exceptions" });
  await strict.visitor(["/500", "/throws"]);
  assert.deepEqual(await strict.errorRate((await strict.live())[0]?.versionId ?? "", since), { requests: 2, errors: 1 });
  const late = await cheap(t, { source: broken, metricsDelayMs: 60_000 });
  await late.visitor(["/500"]);
  assert.deepEqual(await late.errorRate((await late.live())[0]?.versionId ?? "", since), { requests: 0, errors: 0 });
});

test("platform faults: refused, or done with the answer lost", async (t) => {
  const cloud = await cheap(t);
  const before = cloud.versionIds.length;
  cloud.inject("upload");
  await assert.rejects(cloud.upload(release("a")), /upload failed/);
  assert.equal(cloud.versionIds.length, before);
  cloud.inject("upload-answer-lost");
  await assert.rejects(cloud.upload(release("a")), { name: "TimeoutError" });
  assert.equal(cloud.versionIds.length, before + 1);
  const { stable, candidate } = await uploaded(cloud, says("new"));
  cloud.inject("deploy");
  await assert.rejects(cloud.deploy(split(stable, candidate, 50), "x"), /deployment failed/);
  assert.deepEqual(await cloud.live(), [{ versionId: stable, percentage: 100 }]);
  cloud.inject("rollback");
  cloud.inject("deploy-answer-lost");
  await assert.rejects(cloud.deploy([{ versionId: candidate, percentage: 100 }], "x"), { name: "TimeoutError" });
  assert.deepEqual(await cloud.live(), [{ versionId: candidate, percentage: 100 }]);
  const back = [{ versionId: stable, percentage: 100 }];
  await assert.rejects(cloud.deploy(back, "roll back"), /rollback failed/);
  await cloud.deploy(back, "roll back");
  assert.deepEqual(await cloud.live(), back);
  assert.equal(cloud.deployments.length, 3);
});

test("a new Durable Object migration blocks the upload until a full deploy", async (t) => {
  const cloud = await cheap(t, { source: says("old", { migrationTags: ["v1"] }) });
  assert.equal(await cloud.blockedBy(), null);
  cloud.setSource(says("new", { migrationTags: ["v1", "v2"], crons: ["* * * * *"] }));
  assert.match(await cloud.blockedBy() ?? "", /v2/);
  await assert.rejects(cloud.upload(release("b")), /v2/);
  await cloud.deployDirectly(release("b"));
  assert.equal(await cloud.blockedBy(), null);
  assert.deepEqual(cloud.triggers, { crons: ["* * * * *"], routes: [], runs: 2 });
  cloud.setSource(says("old", { migrationTags: ["v1"] }));
  assert.match(await cloud.blockedBy() ?? "", /doesn't know/);
});

test("an upload doesn't touch the triggers, and a build that can't compile isn't a version", async (t) => {
  const cloud = await cheap(t);
  await uploaded(cloud, says("new", { crons: ["1 * * * *"] }));
  assert.deepEqual(cloud.triggers.crons, []);
  await cloud.applyTriggers();
  assert.deepEqual(cloud.triggers.crons, ["1 * * * *"]);
  cloud.setSource(says("", { uploadError: "Build failed" }));
  await assert.rejects(cloud.upload(release("c")), /Build failed/);
});

test("right after a deploy some requests still meet the old deployment", async (t) => {
  const cloud = await cheap(t, { propagationMs: 60_000 });
  const { stable, candidate } = await uploaded(cloud, says("new"));
  await cloud.deploy([{ versionId: candidate, percentage: 100 }], "100%");
  assert.deepEqual((await cloud.visitor(["/"], { times: 5 })).byVersion, { [stable]: 5 });
});

test("a crowd notices a build that was live only for a moment", async (t) => {
  const cloud = await cheap(t);
  const { stable, candidate } = await uploaded(cloud, says("new"));
  const crowd = cloud.crowd({ paths: ["/a", "/b"], everyMs: 1 });
  const until = async (id: string): Promise<void> => {
    const from = cloud.traffic(id).visitors;
    while (cloud.traffic(id).visitors < from + 3) await new Promise((wake) => setTimeout(wake, 2));
  };
  await until(stable);
  await cloud.deploy([{ versionId: candidate, percentage: 100 }], "100%");
  await until(candidate);
  await cloud.deploy([{ versionId: stable, percentage: 100 }], "back");
  await until(stable);
  const report = await crowd.stop();
  assert.ok((report.byVersion[candidate] ?? 0) >= 3);
  assert.deepEqual(report.broken, []);
});

test("cheap mode can't run a second app beside the source", async () => {
  await assert.rejects(startLocalCloud({ source: says("old"), beside: ROOT }), /cheap mode/);
});

// On real workerd ---------------------------------------------------------

const scratch = REAL ? mkdtempSync(join(tmpdir(), "wempos-cloud-test-")) : "";
after(() => { if (scratch) rmSync(scratch, { recursive: true, force: true }); });

// A commit's files, without touching this checkout or its worktrees.
function checkoutOf(commit: string, name: string): string {
  const dir = mkdtempSync(join(scratch, `${name}-`));
  const tar = execFileSync("git", ["-C", ROOT, "archive", commit], { maxBuffer: 512 * 1024 * 1024 });
  execFileSync("tar", ["-x", "-C", dir], { input: tar });
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  if (existsSync(join(ROOT, "anubis", "build"))) cpSync(join(ROOT, "anubis", "build"), join(dir, "anubis", "build"), { recursive: true });
  return dir;
}

function edited(name: string, file: string, change: (text: string) => string): string {
  const dir = checkoutOf("HEAD", name);
  const text = readFileSync(join(dir, file), "utf8");
  const next = change(text);
  assert.notEqual(next, text, `the edit for ${name} changed nothing`);
  writeFileSync(join(dir, file), next);
  return dir;
}

const overrideSees = async (cloud: LocalCloud, versionId: string, path: string) => {
  const [seen] = (await cloud.visitor([path], { headers: cloud.overrideHeaders(versionId) })).sightings;
  assert.ok(seen);
  return seen;
};

test("two real versions share one database; each keeps its own code and settings", { skip: !REAL }, async (t) => {
  const cloud = await startLocalCloud({ source: checkoutOf(OLD_COMMIT, "old") });
  t.after(() => cloud.stop());
  const world = await cloud.seed();
  const thread = `/api/posts/${world.threads[0]}`;
  const migrations = await cloud.appliedMigrations();
  // /api/session writes a row for every new guest: both versions write at once.
  const crowds = [1, 2, 3, 4].map(() => cloud.crowd({ paths: [thread, "/api/session"], everyMs: 5 }));
  const { stable, candidate } = await uploaded(cloud, checkoutOf("HEAD", "new"));
  await cloud.deploy(split(stable, candidate, 0), "0%");
  assert.deepEqual(await cloud.appliedMigrations(), migrations, "an upload applies no migrations");

  const info = await cloud.version(candidate);
  assert.equal(info.vars.SITE_ORIGIN, "https://wempos-forum.com");
  assert.ok(info.bindings.includes("d1:FORUM_DB") && info.bindings.includes("durable_object_namespace:ANUBIS"));
  assert.match((await overrideSees(cloud, candidate, "/api/version")).excerpt, /new1234/);
  assert.doesNotMatch((await cloud.visitor(["/api/version"])).sightings[0]?.excerpt ?? "", /new1234/);
  assert.equal((await cloud.visitor([thread, `/posts/${world.threads[0]}`, "/js/app.js"])).broken.length, 0);
  const desk = await cloud.visitor(["/"], { headers: { host: new URL(cloud.adminOrigin).host } });
  assert.equal(desk.sightings[0]?.status, 302, "the admin host sends a guest to sign in");

  await cloud.applyMigrations(ROOT);
  assert.ok((await cloud.appliedMigrations()).length > migrations.length);
  const seen = await overrideSees(cloud, candidate, thread);
  assert.equal(seen.status, 200, seen.excerpt);
  assert.match(seen.excerpt, /rehearsal thread 1/);

  await cloud.deploy(split(stable, candidate, 50), "50%");
  const both = await cloud.visitor([thread], { times: 40 });
  assert.equal(both.broken.length, 0);
  assert.equal(Object.keys(both.byVersion).length, 2);
  assert.equal((await cloud.runCron("* * * * *")).ok, true);
  await cloud.deploy([{ versionId: stable, percentage: 100 }], "roll back");
  assert.deepEqual((await cloud.visitor([thread], { times: 5 })).byVersion, { [stable]: 5 });
  for (const crowd of crowds) {
    const report = await crowd.stop();
    assert.deepEqual(report.broken, [], "restarts, migrations and splits are invisible to visitors");
    assert.ok(report.sightings.length > 50);
  }
});

test("broken real builds: refused at upload, or broken only where they answer", { skip: !REAL }, async (t) => {
  const cloud = await startLocalCloud({ source: checkoutOf("HEAD", "stable") });
  t.after(() => cloud.stop());
  const [live] = await cloud.live();
  const stable = live?.versionId ?? "";
  cloud.setSource(edited("syntax", "worker.ts", (text) => `${text}\nconst = 1;\n`));
  await assert.rejects(cloud.upload(release("bad1")), /ERROR/);
  cloud.setSource(edited("startup", "worker.ts", (text) => `${text}\nthrow new Error("cannot start");\n`));
  await assert.rejects(cloud.upload(release("bad2")), /cannot start/);
  assert.deepEqual(cloud.versionIds, [stable]);

  const fetchStart = /( {2}async fetch\(request: Request, sharedEnv: Env, ctx: ExecutionContext\): Promise<Response> \{\n)/;
  cloud.setSource(edited("throws", "worker.ts", (text) => text.replace(fetchStart, '$1    if (request.url.includes("/api/posts")) throw new Error("boom");\n')));
  const throwing = await cloud.upload(release("bad3"));
  await cloud.deploy(split(stable, throwing, 0), "0%");
  const since = new Date(Date.now() - 1000);
  const seen = await overrideSees(cloud, throwing, "/api/posts");
  assert.deepEqual([seen.status, seen.excerpt], [500, "error code: 1101"]);
  assert.equal(cloud.traffic(throwing).exceptions, 1);
  assert.deepEqual(await cloud.errorRate(throwing, since), { requests: 1, errors: 1 });
  assert.equal((await cloud.visitor(["/api/posts", "/"], { times: 3 })).broken.length, 0);

  cloud.setSource(checkoutOf("HEAD", "good"));
  await cloud.changeSettings({ vars: { MAINTENANCE_MODE: "on" } });
  const maintained = await cloud.upload(release("good123"));
  await cloud.deploy(split(stable, maintained, 0), "0%");
  assert.equal((await overrideSees(cloud, maintained, "/")).status, 503);
  assert.equal((await cloud.visitor(["/"])).sightings[0]?.status, 200);
});

test("with the CAPTCHA on, a visitor meets Anubis and seeding still works", { skip: !REAL }, async (t) => {
  const cloud = await startLocalCloud({ source: checkoutOf("HEAD", "captcha"), captcha: true });
  t.after(() => cloud.stop());
  const world = await cloud.seed({ threads: 1, repliesPerThread: 1 });
  const paths = [`/posts/${world.threads[0]}`, `/api/posts/${world.threads[0]}`];
  const { sightings: [page, api] } = await cloud.visitor(paths);
  assert.equal(page?.status, 307, "sent to the challenge");
  assert.deepEqual([api?.status, api?.excerpt], [401, '{"error":"captcha required"}']);
  assert.doesNotMatch(cloud.log(), /Anubis could not be reached/);
});

// Stands in for Accounts: asks the forum over its binding, reads its own table.
const RELAY_USER = `export default { async fetch(request, env) {
  const answer = await env.FORUM_WORKER.fetch("https://relay.internal/password-verify", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Relay-Key": env.RELAY_KEY }, body: "{}",
  });
  const { rows } = await env.FORUM_DB.prepare("SELECT count(*) AS rows FROM wa_little").first();
  return Response.json({ relay: answer.status, rows });
} };`;

function relayUser(): string {
  const dir = mkdtempSync(join(scratch, "little-"));
  const databaseId = /database_name = "wempo-forum-data"\ndatabase_id = "([^"]+)"/.exec(readFileSync(join(ROOT, "wrangler.toml"), "utf8"))?.[1];
  mkdirSync(join(dir, "migrations"));
  writeFileSync(join(dir, "migrations", "0001_wa_little.sql"), "CREATE TABLE wa_little (user_id INTEGER REFERENCES users(id));");
  writeFileSync(join(dir, "worker.mjs"), RELAY_USER);
  writeFileSync(join(dir, "wrangler.toml"), `name = "little"
main = "worker.mjs"
compatibility_date = "2026-10-13"
[[d1_databases]]
binding = "FORUM_DB"
database_name = "wempo-forum-data"
database_id = "${databaseId}"
[[services]]
binding = "FORUM_WORKER"
service = "wempos-forum"
entrypoint = "SignInRelay"
props = { caller = "accounts" }
`);
  return dir;
}

test("an app with the forum beside it reaches the forum over its binding, on one database", { skip: !REAL }, async (t) => {
  const cloud = await startLocalCloud({ source: relayUser(), beside: checkoutOf("HEAD", "beside") });
  t.after(() => cloud.stop());
  const [live] = await cloud.live();
  const stable = live?.versionId ?? "";
  // 400: the forum took the key and refused the empty body.
  assert.equal((await cloud.visitor(["/"])).sightings[0]?.excerpt, '{"relay":400,"rows":0}');
  assert.deepEqual((await cloud.version(stable)).secretNames, ["RELAY_KEY"]);
  const migrations = await cloud.appliedMigrations();
  assert.equal(migrations.at(-1), "0001_wa_little.sql");
  assert.ok(migrations.length > 1, "the forum's are there too");

  await cloud.changeSettings({ secrets: { RELAY_KEY: "wrong" } });
  const candidate = await cloud.upload(release("new1234"));
  await cloud.deploy(split(stable, candidate, 0), "0%");
  assert.equal((await overrideSees(cloud, candidate, "/")).excerpt, '{"relay":403,"rows":0}');
  assert.equal((await cloud.visitor(["/"])).sightings[0]?.excerpt, '{"relay":400,"rows":0}');
});
