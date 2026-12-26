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

// The Cloudflare side of the release train, against a small fake Cloudflare.
// No network, no wrangler run. Answers copy the shapes of the live API as
// seen on 2026-12-26; every id is made up.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudflarePlatform, doctor, type CloudflareOptions, type Run } from "../../scripts/release/platform-cf.ts";
import { NO_FREE_SLOT, UNKNOWN_MIGRATION } from "../../scripts/release/cloudflare/config.ts";
import { runChild } from "../../scripts/release/cloudflare/run.ts";
import { createScrubber } from "../../scripts/release/cloudflare/scrub.ts";
import { uploadedVersionId } from "../../scripts/release/cloudflare/wrangler.ts";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "made-up-api-token-for-tests";
const SECRET = "made-up-pepper-value";
const STABLE = "11111111-1111-4111-8111-111111111111";
const CANDIDATE = "22222222-2222-4222-8222-222222222222";
const FOREIGN = "33333333-3333-4333-8333-333333333333";
const COMMIT = "abcdef1234567890abcdef1234567890abcdef12";
const STAMP = COMMIT.slice(0, 7);
const SINCE = new Date("2026-12-26T12:00:00Z");

const CONFIG = `name = "shop"
main = "worker.ts"
compatibility_date = "2026-12-08"
[observability]
enabled = true
[[migrations]]
tag = "v1"
new_sqlite_classes = ["Room"]
[[d1_databases]]
binding = "DB"
database_name = "shop"
database_id = "44444444-4444-4444-8444-444444444444"
[env.beta]
name = "shop-beta"
`;

const folders: string[] = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function project(config = CONFIG): string {
  const folder = mkdtempSync(join(tmpdir(), "platform-cf-"));
  folders.push(folder);
  writeFileSync(join(folder, "wrangler.toml"), config);
  return folder;
}

type Answer = Response | Error;
interface Call {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
  readonly auth: string | null;
}
interface Traffic {
  readonly version_id: string;
  readonly percentage: number;
}

const ok = (result: unknown): Response => Response.json({ success: true, errors: [], messages: [], result });
const no = (status: number, code: number, message: string, headers: Record<string, string> = {}): Response =>
  Response.json({ success: false, errors: [{ code, message }], messages: [], result: null }, { status, headers });
const timeout = (): Error => new DOMException("The operation was aborted due to timeout", "TimeoutError");

function versionAnswer(id: string, vars: Readonly<Record<string, string>> = { COMMIT_SHA: STAMP }): unknown {
  return {
    id,
    number: 7,
    metadata: { created_on: "2026-12-26T10:00:00.000000Z", source: "wrangler", author_email: "someone@example.com" },
    resources: {
      script_runtime: { migration_tag: "v1" },
      bindings: [
        ...Object.entries(vars).map(([name, text]) => ({ type: "plain_text", name, text })),
        { type: "json", name: "LIMITS", json: { a: 1 } },
        // The API leaves the value out. If it ever came along, it must not pass.
        { type: "secret_text", name: "PASSWORD_PEPPER", text: SECRET },
        { type: "durable_object_namespace", name: "ROOM", class_name: "Room", namespace_id: "x" },
        { type: "d1", name: "DB", id: "x", database_id: "x" },
      ],
    },
  };
}

// Deployments with state; anything else is answered by `on`, first match wins.
class FakeCloud {
  readonly calls: Call[] = [];
  readonly waits: number[] = [];
  readonly notes: string[] = [];
  deployments = [{ id: "dep-0", versions: [{ version_id: STABLE, percentage: 100 }] as readonly Traffic[] }];
  // Answers for the next POSTs, instead of the normal one. `applies`: it took
  // effect although the caller never heard so.
  posts: { readonly answer: Answer; readonly applies: boolean }[] = [];
  // Reads answered with an older list first.
  staleReads = 0;
  readonly on = new Map<string, (call: Call) => Answer>();

  put(versions: readonly Traffic[]): string {
    const id = `dep-${this.deployments.length}`;
    this.deployments = [{ id, versions }, ...this.deployments];
    return id;
  }

  count(method: string, end: string): number {
    return this.calls.filter((call) => call.method === method && call.path.endsWith(end)).length;
  }

  readonly fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const path = url.replace("https://api.cloudflare.com/client/v4", "").replace(`/accounts/${ACCOUNT}`, "");
    const call: Call = {
      method: init.method ?? "GET", path,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      auth: new Headers(init.headers).get("authorization"),
    };
    this.calls.push(call);
    const answer = this.answer(call);
    if (answer instanceof Error) throw answer;
    return await Promise.resolve(answer);
  };

  answer(call: Call): Answer {
    const special = [...this.on].find(([key]) => `${call.method} ${call.path}`.includes(key));
    if (special) return special[1](call);
    if (call.path.includes("/deployments")) return call.method === "POST" ? this.post(call) : this.read();
    if (call.path.includes("/versions/")) return ok(versionAnswer(call.path.split("/").at(-1) ?? ""));
    if (call.path === "/workers/scripts") return ok([{ id: "other", migration_tag: "v9" }, { id: "shop", migration_tag: "v1" }]);
    if (call.path.startsWith("/d1/database/")) return ok({ name: "shop" });
    if (call.path.endsWith("/script-settings")) return ok({});
    return no(404, 7003, "no such route");
  }

  read(): Answer {
    if (this.staleReads > 0) {
      this.staleReads -= 1;
      return ok({ deployments: this.deployments.slice(1) });
    }
    return ok({ deployments: this.deployments });
  }

  post(call: Call): Answer {
    const versions = (call.body as { versions: Traffic[] }).versions;
    const planned = this.posts.shift();
    if (planned && !planned.applies) return planned.answer;
    const id = this.put(versions);
    return planned ? planned.answer : ok({ id });
  }
}

const neverRun: Run = async () => await Promise.reject(new Error("no child process expected"));

function options(cloud: FakeCloud, extra: Partial<CloudflareOptions> = {}): CloudflareOptions {
  return {
    root: "/nowhere", worker: "shop", accountId: ACCOUNT, token: () => TOKEN, processEnv: { PASSWORD_PEPPER: SECRET },
    fetch: cloud.fetch, run: neverRun, now: () => SINCE.getTime() + 60_000,
    sleep: async (ms) => { cloud.waits.push(ms); await Promise.resolve(); },
    note: (text) => { cloud.notes.push(text); },
    ...extra,
  };
}

const split = (candidate: number): { versionId: string; percentage: number }[] => [
  { versionId: STABLE, percentage: 100 - candidate }, { versionId: CANDIDATE, percentage: candidate },
];
const onlyStable = [{ versionId: STABLE, percentage: 100 }];

// ---- reading ----

test("live() is the first deployment, with both sides of a split", async () => {
  const cloud = new FakeCloud();
  cloud.put([{ version_id: STABLE, percentage: 90 }, { version_id: CANDIDATE, percentage: 10 }]);
  assert.deepEqual(await cloudflarePlatform(options(cloud)).live(), split(10));
  assert.equal(cloud.calls[0]?.auth, `Bearer ${TOKEN}`);
});

test("live() refuses an answer that doesn't add up instead of guessing", async () => {
  const cloud = new FakeCloud();
  const { live } = cloudflarePlatform(options(cloud));
  cloud.put([{ version_id: STABLE, percentage: 40 }]);
  await assert.rejects(live(), /add up/);
  cloud.deployments = [];
  await assert.rejects(live(), /no deployment/);
});

test("version() gives secret names, never values", async () => {
  const cloud = new FakeCloud();
  const info = await cloudflarePlatform(options(cloud)).version(STABLE);
  assert.deepEqual(info, {
    versionId: STABLE,
    createdOn: "2026-12-26T10:00:00.000000Z",
    vars: { COMMIT_SHA: STAMP, LIMITS: '{"a":1}' },
    secretNames: ["PASSWORD_PEPPER"],
    bindings: ["d1:DB", "durable_object_namespace:ROOM"],
  });
  assert.ok(!JSON.stringify(info).includes(SECRET));
});

test("a fresh version that can't be read yet is asked for again; a missing one ends in an error", async () => {
  const cloud = new FakeCloud();
  let missing = 3;
  cloud.on.set("GET /workers/scripts/shop/versions/", () => (missing-- > 0
    ? no(404, 100146, "The requested Worker version could not be found") : ok(versionAnswer(STABLE))));
  const { version } = cloudflarePlatform(options(cloud));
  assert.equal((await version(STABLE)).versionId, STABLE);
  missing = Infinity;
  cloud.calls.length = 0;
  await assert.rejects(version(STABLE), /100146/);
  assert.equal(cloud.calls.length, 6);
});

test("a version id that isn't one never gets into a URL or a header", async () => {
  const cloud = new FakeCloud();
  const platform = cloudflarePlatform(options(cloud));
  await assert.rejects(platform.version("../../secrets"), /isn't a version id/);
  assert.throws(() => platform.overrideHeaders('x", other="y'), /isn't a version id/);
  assert.equal(cloud.calls.length, 0);
});

test("overrideHeaders() names the Worker and the version", () => {
  assert.deepEqual(cloudflarePlatform(options(new FakeCloud())).overrideHeaders(CANDIDATE), {
    "Cloudflare-Workers-Version-Overrides": `shop="${CANDIDATE}"`,
  });
});

for (const [name, answer] of [
  ["429", () => no(429, 10429, "slow down")],
  ["502 with an HTML page", () => new Response("<html>bad gateway</html>", { status: 502 })],
  ["no network", () => new TypeError("fetch failed")],
  ["a timeout", timeout],
] as const) {
  test(`a read is tried again after ${name}, but not forever`, async () => {
    const cloud = new FakeCloud();
    let bad = 2;
    cloud.on.set("GET ", () => (bad-- > 0 ? answer() : cloud.read()));
    const { live } = cloudflarePlatform(options(cloud));
    assert.deepEqual(await live(), onlyStable);
    assert.deepEqual(cloud.waits, [500, 1000]);
    bad = Infinity;
    cloud.calls.length = 0;
    await assert.rejects(live(), (error: Error) => !error.message.includes("<html>"));
    assert.equal(cloud.calls.length, 4);
  });
}

test("Retry-After is respected, up to a limit", async () => {
  const cloud = new FakeCloud();
  const answers = [no(429, 1, "x", { "retry-after": "7" }), no(429, 1, "x", { "retry-after": "9999" })];
  cloud.on.set("GET ", () => answers.shift() ?? cloud.read());
  await cloudflarePlatform(options(cloud)).live();
  assert.deepEqual(cloud.waits, [7000, 30_000]);
});

test("a refusal is not tried again and says what Cloudflare said", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET ", () => no(403, 10000, "Authentication error"));
  await assert.rejects(cloudflarePlatform(options(cloud)).live(), /HTTP 403, 10000: Authentication error/);
  assert.equal(cloud.calls.length, 1);
});

test("without a token nothing is sent", async () => {
  const cloud = new FakeCloud();
  await assert.rejects(cloudflarePlatform(options(cloud, { token: () => "" })).live(), /no API token/);
  assert.equal(cloud.calls.length, 0);
});

test("a malformed account or Worker name is refused up front", () => {
  const cloud = new FakeCloud();
  assert.throws(() => cloudflarePlatform(options(cloud, { accountId: "" })), /account id/);
  assert.throws(() => cloudflarePlatform(options(cloud, { worker: "shop/../x" })), /Worker name/);
});

// ---- deploying ----

test("deploy() sends the split, 0% included, and returns once it reads it back", async () => {
  const cloud = new FakeCloud();
  await cloudflarePlatform(options(cloud)).deploy(split(0), "smoke test");
  const post = cloud.calls.find((call) => call.method === "POST");
  assert.equal(post?.path, "/workers/scripts/shop/deployments");
  assert.deepEqual(post.body, {
    strategy: "percentage",
    versions: [{ version_id: STABLE, percentage: 100 }, { version_id: CANDIDATE, percentage: 0 }],
    annotations: { "workers/message": "smoke test" },
    // Without it Anubis was out of reach for 5 minutes after the switch.
    code_update_strategy: { mode: "immediate" },
  });
  assert.equal(cloud.calls.at(-1)?.method, "GET");
});

test("deploy() waits for a read-back that lags", async () => {
  const cloud = new FakeCloud();
  cloud.put(cloud.deployments[0]?.versions ?? []);
  const { fetch } = cloud;
  const lagging: typeof fetch = async (url, init) => {
    const answer = await fetch(url, init);
    if (init.method === "POST") cloud.staleReads = 3;
    return answer;
  };
  await cloudflarePlatform(options(cloud, { fetch: lagging })).deploy(split(10), "10%");
  assert.equal(cloud.count("POST", "/deployments"), 1);
  assert.equal(cloud.waits.length, 3);
});

for (const [name, answer] of [["a timeout", timeout()], ["a 502", new Response("", { status: 502 })]] as const) {
  test(`deploy() that took effect despite ${name} counts as done, once`, async () => {
    const cloud = new FakeCloud();
    cloud.posts = [{ answer, applies: true }];
    await cloudflarePlatform(options(cloud)).deploy(split(10), "10%");
    assert.equal(cloud.count("POST", "/deployments"), 1);
    assert.match(cloud.notes.join(), /did take effect/);
  });
}

test("deploy() tries again when the lost call had no effect, and gives up after three", async () => {
  const cloud = new FakeCloud();
  cloud.posts = [{ answer: timeout(), applies: false }];
  const { deploy } = cloudflarePlatform(options(cloud));
  await deploy(split(10), "10%");
  assert.equal(cloud.count("POST", "/deployments"), 2);
  cloud.calls.length = 0;
  cloud.posts = Array.from({ length: 9 }, () => ({ answer: timeout(), applies: false }));
  await assert.rejects(deploy(split(50), "50%"), /no answer from Cloudflare/);
  assert.equal(cloud.count("POST", "/deployments"), 3);
});

test("the old deployment looking right already doesn't confirm a call that got lost", async () => {
  const cloud = new FakeCloud();
  cloud.posts = Array.from({ length: 9 }, () => ({ answer: timeout(), applies: false }));
  await assert.rejects(cloudflarePlatform(options(cloud)).deploy(onlyStable, "roll back"), /no answer/);
});

test("deploy() never reports success it can't read back", async () => {
  const cloud = new FakeCloud();
  // Cloudflare says yes, but the deployment never shows up.
  cloud.posts = [{ answer: ok({ id: "dep-lost" }), applies: false }];
  await assert.rejects(cloudflarePlatform(options(cloud)).deploy(split(10), "10%"), /can't be read back/);
  assert.equal(cloud.count("POST", "/deployments"), 1);
  // Reads fail from the moment of the POST on.
  const blind = new FakeCloud();
  let posted = false;
  blind.on.set("GET ", () => (posted ? no(500, 1, "down") : blind.read()));
  const { fetch } = blind;
  const watched: typeof fetch = async (url, init) => {
    posted ||= init.method === "POST";
    return await fetch(url, init);
  };
  await assert.rejects(cloudflarePlatform(options(blind, { fetch: watched })).deploy(split(10), "10%"), /can't be read back/);
});

test("a 0% version missing from the read-back is not a success", async () => {
  const cloud = new FakeCloud();
  const { fetch } = cloud;
  const dropping: typeof fetch = async (url, init) => {
    const answer = await fetch(url, init);
    const [latest, ...rest] = cloud.deployments;
    if (init.method === "POST" && latest) {
      cloud.deployments = [{ ...latest, versions: latest.versions.filter(({ percentage }) => percentage > 0) }, ...rest];
    }
    return answer;
  };
  await assert.rejects(cloudflarePlatform(options(cloud, { fetch: dropping })).deploy(split(0), "0%"), /can't be read back/);
});

test("deploy() doesn't push away somebody else's deployment", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("POST ", () => {
    cloud.put([{ version_id: FOREIGN, percentage: 100 }]);
    return timeout();
  });
  await assert.rejects(cloudflarePlatform(options(cloud)).deploy(split(10), "10%"), /someone else deployed/);
  assert.equal(cloud.count("POST", "/deployments"), 1);
});

test("a rollback is still tried when the live version can't be read first", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET ", () => (cloud.count("POST", "/deployments") > 0 ? cloud.read() : no(503, 1, "down")));
  await cloudflarePlatform(options(cloud)).deploy(onlyStable, "roll back");
  assert.equal(cloud.count("POST", "/deployments"), 1);
});

test("a refused deploy is read back once more, not repeated", async () => {
  const cloud = new FakeCloud();
  cloud.posts = [{ answer: no(400, 10021, "nope"), applies: false }];
  await assert.rejects(cloudflarePlatform(options(cloud)).deploy(split(10), "10%"), /10021: nope/);
  assert.equal(cloud.count("POST", "/deployments"), 1);
  assert.ok(cloud.count("GET", "/deployments") >= 2);
});

test("deploy() checks the shares before it calls anyone", async () => {
  const cloud = new FakeCloud();
  const { deploy } = cloudflarePlatform(options(cloud));
  const share = (versionId: string, percentage: number): { versionId: string; percentage: number } => ({ versionId, percentage });
  for (const bad of [
    [], [share(STABLE, 90)], [share(STABLE, 50), share(STABLE, 50)], [share(STABLE, 110), share(CANDIDATE, -10)],
    [share(STABLE, 50), share(CANDIDATE, 25), share(FOREIGN, 25)], [share("nope", 100)], [share(STABLE, NaN)],
  ]) await assert.rejects(deploy(bad, "x"));
  assert.equal(cloud.calls.length, 0);
});

const secretChanged = (): Response => no(400, 10220, "The following secrets have changed: PASSWORD_PEPPER");

test("going back past a changed secret is forced; the version from this release isn't", async () => {
  const cloud = new FakeCloud();
  const root = project();
  const platform = cloudflarePlatform(options(cloud, { root, run: uploads(CANDIDATE) }));
  await platform.upload({ commit: COMMIT, message: "x", vars: { COMMIT_SHA: STAMP } });
  cloud.posts = [{ answer: secretChanged(), applies: false }];
  await assert.rejects(platform.deploy(split(10), "10%"), /10220/);
  assert.equal(cloud.count("POST", "?force=true"), 0);
  cloud.posts = [{ answer: secretChanged(), applies: false }];
  await platform.deploy(onlyStable, "roll back");
  assert.equal(cloud.count("POST", "?force=true"), 1);
  assert.match(cloud.notes.join(), /secret changed/);
});

// ---- uploading ----

function uploads(versionId: string | null, seen: Parameters<Run>[] = []): Run {
  return async (command, args, runOptions) => {
    seen.push([command, args, runOptions]);
    const path = runOptions.env.WRANGLER_OUTPUT_FILE_PATH ?? "";
    appendFileSync(path, `${JSON.stringify({ type: "wrangler-session", version: 1 })}\n`);
    appendFileSync(path, `${JSON.stringify({ type: "version-upload", version: 1, version_id: versionId })}\n`);
    return await Promise.resolve({ code: 0, output: "Worker Version ID: not read from here", timedOut: false });
  };
}

const request = { commit: COMMIT, message: "release abcdef1", vars: { COMMIT_SHA: STAMP } };

test("upload() runs the repository's wrangler for exactly this environment", async () => {
  const cloud = new FakeCloud();
  const seen: Parameters<Run>[] = [];
  const root = project();
  const processEnv = { CLOUDFLARE_ENV: "beta", WRANGLER_CI_OVERRIDE_NAME: "other", PATH: "/bin" };
  const platform = cloudflarePlatform(options(cloud, { root, run: uploads(CANDIDATE, seen), processEnv }));
  assert.equal(await platform.upload(request), CANDIDATE);
  const [command, args, { env, cwd }] = seen[0] ?? assert.fail("wrangler didn't run");
  assert.equal(command, process.execPath);
  assert.deepEqual(args, [
    join(root, "node_modules/wrangler/bin/wrangler.js"), "versions", "upload", "--keep-vars", `--tag=${COMMIT}`,
    "--message=release abcdef1", `--var=COMMIT_SHA:${STAMP}`, "--env=",
  ]);
  assert.equal(cwd, root);
  assert.equal(env.CLOUDFLARE_API_TOKEN, TOKEN);
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT);
  assert.equal(env.PATH, "/bin");
  assert.equal(env.CLOUDFLARE_ENV, undefined);
  assert.equal(env.WRANGLER_CI_OVERRIDE_NAME, undefined);
  assert.equal(cloud.count("POST", ""), 0);
});

test("beta uploads with --env=beta, and a wrong pair of Worker and environment stops", async () => {
  const seen: Parameters<Run>[] = [];
  const root = project();
  const run = uploads(CANDIDATE, seen);
  await cloudflarePlatform(options(new FakeCloud(), { root, run, worker: "shop-beta", env: "beta" })).upload(request);
  assert.equal(seen[0]?.[1].at(-1), "--env=beta");
  await assert.rejects(cloudflarePlatform(options(new FakeCloud(), { root, run, env: "beta" })).upload(request), /names shop-beta, not shop/);
  await assert.rejects(cloudflarePlatform(options(new FakeCloud(), { root, run, worker: "shop-beta" })).upload(request), /names shop, not/);
  assert.equal(seen.length, 1);
});

test("upload() wants a build stamp that fits the commit", async () => {
  const { upload } = cloudflarePlatform(options(new FakeCloud(), { root: project() }));
  for (const vars of [{}, { COMMIT_SHA: "" }, { COMMIT_SHA: "1234567" }]) {
    await assert.rejects(upload({ ...request, vars }), /COMMIT_SHA/);
  }
  await assert.rejects(upload({ ...request, commit: "" }), /COMMIT_SHA/);
});

test("upload() fails when the version that arrived has other vars", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET /workers/scripts/shop/versions/", () => ok(versionAnswer(CANDIDATE, { COMMIT_SHA: "" })));
  await assert.rejects(cloudflarePlatform(options(cloud, { root: project(), run: uploads(CANDIDATE) })).upload(request), /right COMMIT_SHA/);
});

test("a failed wrangler is quoted without the token, a secret or colours", async () => {
  const run: Run = async () => await Promise.resolve({
    code: 1, timedOut: false,
    output: `${"noise\n".repeat(50)}\u001b[31mERROR\u001b[0m Bearer abc.def ${TOKEN.slice(0, 6)}\u001b[1m${TOKEN.slice(6)} pepper=${SECRET}\n`,
  });
  const failed = cloudflarePlatform(options(new FakeCloud(), { root: project(), run })).upload(request);
  await assert.rejects(failed, (error: Error) => {
    assert.match(error.message, /wrangler versions upload failed \(exit 1\)/);
    assert.match(error.message, /ERROR \[hidden\] \[hidden\] pepper=\[hidden\]/);
    assert.ok(error.message.split("\n").length < 20);
    return true;
  });
});

test("upload() says so when wrangler took too long or named no version", async () => {
  const root = project();
  const slow: Run = async () => await Promise.resolve({ code: null, output: "", timedOut: true });
  await assert.rejects(cloudflarePlatform(options(new FakeCloud(), { root, run: slow })).upload(request), /took longer than/);
  await assert.rejects(cloudflarePlatform(options(new FakeCloud(), { root, run: uploads(null) })).upload(request), /reported 0/);
  const silent: Run = async () => await Promise.resolve({ code: 0, output: "", timedOut: false });
  await assert.rejects(cloudflarePlatform(options(new FakeCloud(), { root, run: silent })).upload(request), /reported 0/);
});

test("wrangler's output file is read line by line, broken lines included", () => {
  const line = (id: string): string => JSON.stringify({ type: "version-upload", version_id: id });
  assert.equal(uploadedVersionId(`not json\n{"type":"wrangler-session"}\n${line(STABLE)}\n`), STABLE);
  assert.throws(() => uploadedVersionId(`${line(STABLE)}\n${line(CANDIDATE)}`), /reported 2/);
  assert.throws(() => uploadedVersionId(line("nope")), /isn't a version id/);
});

// ---- crons, routes, Durable Objects ----

test("applyTriggers() runs wrangler, then syncs the settings a version leaves out", async () => {
  const cloud = new FakeCloud();
  const seen: Parameters<Run>[] = [];
  await cloudflarePlatform(options(cloud, { root: project(), run: uploads(null, seen) })).applyTriggers();
  assert.deepEqual(seen[0]?.[1].slice(1), ["triggers", "deploy", "--env="]);
  const [patch] = cloud.calls;
  assert.equal(`${patch?.method} ${patch?.path}`, "PATCH /workers/scripts/shop/script-settings");
  assert.deepEqual(patch?.body, { observability: { enabled: true } });
});

test("applyTriggers() reports a wrangler that failed", async () => {
  const run: Run = async () => await Promise.resolve({ code: 1, output: "no route permission", timedOut: false });
  await assert.rejects(cloudflarePlatform(options(new FakeCloud(), { root: project(), run })).applyTriggers(), /no route permission/);
});

test("blockedBy() compares the build's Durable Object migrations with the live tag", async () => {
  const cloud = new FakeCloud();
  let scripts: unknown = [{ id: "shop", migration_tag: "v1" }];
  cloud.on.set("GET /workers/scripts", () => ok(scripts));
  const blocked = (config?: string): Promise<string | null> =>
    cloudflarePlatform(options(cloud, { root: project(config) })).blockedBy();
  const v2 = `${CONFIG}\n[[migrations]]\ntag = "v2"\ndeleted_classes = ["Room"]\n`;
  assert.equal(await blocked(), null);
  assert.match(await blocked(v2) ?? "", /not applied yet: v2/);
  scripts = [{ id: "shop", migration_tag: "v7" }];
  assert.match(await blocked() ?? "", /at Durable Object migration v7/);
  assert.ok((await blocked() ?? "").includes(UNKNOWN_MIGRATION));
  scripts = [{ id: "shop" }];
  assert.match(await blocked() ?? "", /not applied yet: v1/);
  assert.equal(await blocked('name = "shop"\n'), null);
  scripts = [];
  assert.match(await blocked() ?? "", /doesn't exist yet/);
});

// 2026-12-26: branch previews had taken all 100, and the next release adds one.
test("blockedBy() says when the account has no room for the build's new Durable Object classes", async () => {
  const cloud = new FakeCloud();
  let taken: { script: string; class: string }[] = [];
  cloud.on.set("GET /workers/durable_objects/namespaces", ({ path }) => {
    const page = Number(new URLSearchParams(path.split("?")[1]).get("page"));
    return ok(taken.slice((page - 1) * 100, page * 100));
  });
  const others = (count: number): typeof taken => Array.from({ length: count }, (_, at) => ({ script: `preview-${at}`, class: "Room" }));
  const blocked = async (change: string): Promise<string> =>
    await cloudflarePlatform(options(cloud, { root: project(`${CONFIG}\n[[migrations]]\ntag = "v2"\n${change}\n`) })).blockedBy() ?? "";
  const adds = 'new_sqlite_classes = ["Hub"]';

  taken = others(99);
  assert.match(await blocked(adds), /not applied yet: v2$/);
  taken = others(100);
  assert.ok((await blocked(adds)).includes(NO_FREE_SLOT));
  taken = others(99);
  assert.ok((await blocked('new_sqlite_classes = ["Hub", "Lobby"]')).includes(NO_FREE_SLOT));
  // A class this Worker already has needs no new slot.
  taken = [...others(99), { script: "shop", class: "Hub" }];
  assert.match(await blocked(adds), /not applied yet: v2$/);
  taken = others(100);
  assert.match(await blocked('deleted_classes = ["Room"]'), /not applied yet: v2$/);
});

test("blockedBy() only mentions it when it can't count the Durable Objects", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET /workers/durable_objects/namespaces", () => no(403, 10000, "Authentication error"));
  const root = project(`${CONFIG}\n[[migrations]]\ntag = "v2"\nnew_sqlite_classes = ["Hub"]\n`);
  const why = await cloudflarePlatform(options(cloud, { root })).blockedBy();
  assert.match(why ?? "", /not applied yet: v2$/);
  assert.match(cloud.notes.join("\n"), /couldn't count/);
});

test("an environment inherits the top level's migrations", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET /workers/scripts", () => ok([{ id: "shop-beta" }]));
  const platform = cloudflarePlatform(options(cloud, { root: project(), worker: "shop-beta", env: "beta" }));
  assert.match(await platform.blockedBy() ?? "", /not applied yet: v1/);
});

test("blockedBy() throws rather than waving a build through when it can't look", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET /workers/scripts", () => no(403, 10000, "Authentication error"));
  await assert.rejects(cloudflarePlatform(options(cloud, { root: project() })).blockedBy(), /403/);
});

// ---- error rate ----

const row = (status: string, httpResponseStatus: number, requests: number, errors = 0): unknown =>
  ({ sum: { requests, errors }, dimensions: { status, httpResponseStatus } });
const analytics = (rows: unknown): Response =>
  Response.json({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: rows }] } }, errors: null });

async function rateFor(answer: () => Answer, cloud = new FakeCloud()): Promise<unknown> {
  cloud.on.set("POST /graphql", answer);
  return await cloudflarePlatform(options(cloud)).errorRate(CANDIDATE, SINCE);
}

test("errorRate() counts crashes, 5xx answers and unknown statuses, not visitors who left", async () => {
  const cloud = new FakeCloud();
  const rate = await rateFor(() => analytics([
    row("success", 200, 100), row("success", 404, 10), row("success", 0, 5), row("success", 500, 3), row("success", 503, 2),
    row("clientDisconnected", 200, 4), row("responseStreamDisconnected", 200, 1),
    row("scriptThrewException", 0, 6, 6), row("exceededResources", 0, 7, 0), row("somethingNew", 200, 8),
  ]), cloud);
  assert.deepEqual(rate, { requests: 146, errors: 26 });
  const { variables, query } = cloud.calls[0]?.body as { variables: unknown; query: string };
  assert.deepEqual(variables, {
    account: ACCOUNT, worker: "shop", version: CANDIDATE, since: "2026-12-26T12:00:00.000Z", until: "2026-12-26T12:01:00.000Z",
  });
  assert.match(query, /scriptVersion: \$version/);
});

test("errorRate() is 0 of 0 when nothing came in yet", async () => {
  assert.deepEqual(await rateFor(() => analytics([])), { requests: 0, errors: 0 });
});

for (const [name, answer] of [
  ["the permission is missing", () => Response.json({ data: null, errors: [{ message: "not authorized for that account", extensions: { code: "authz" } }] })],
  ["the token is refused", () => no(403, 10000, "Authentication error")],
  ["some of the answer failed", () => Response.json({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [] }] } }, errors: [{ message: "partial" }] })],
  ["the account isn't in the answer", () => Response.json({ data: { viewer: { accounts: [] } }, errors: null })],
  ["a row has no numbers", () => analytics([{ sum: {}, dimensions: { status: "success", httpResponseStatus: 200 } }])],
  ["the answer was cut short", () => analytics(Array.from({ length: 1000 }, () => row("success", 200, 1)))],
  ["the network is down", () => new TypeError("fetch failed")],
] as const) {
  test(`errorRate() is null, not 0, when ${name}`, async () => {
    const cloud = new FakeCloud();
    assert.equal(await rateFor(answer, cloud), null);
    assert.equal(cloud.notes.length, 1);
  });
}

// ---- secrets ----

test("an error that echoes the token or a secret is cleaned", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("GET ", () => no(400, 1, `bad header Bearer ${TOKEN} and ${SECRET}`));
  await assert.rejects(cloudflarePlatform(options(cloud)).live(), (error: Error) =>
    !error.message.includes(TOKEN) && !error.message.includes(SECRET) && error.message.includes("[hidden]"));
});

test("the scrubber leaves ordinary words and short values alone", () => {
  const scrubber = createScrubber({ API_TOKEN: "on", PASSWORD: "longer-password", PLAIN: "plain-value-here" });
  assert.equal(scrubber.clean("on longer-password plain-value-here"), "on [hidden] plain-value-here");
  scrubber.add("needs/escaping+here");
  assert.equal(scrubber.clean("?t=needs%2Fescaping%2Bhere"), "?t=[hidden]");
});

// ---- the child process ----

test("runChild collects both streams and the exit code", async () => {
  const result = await runChild(process.execPath, ["-e", "console.log('out'); console.error('err'); process.exitCode = 3"], {
    cwd: tmpdir(), env: process.env, timeoutMs: 20_000,
  });
  assert.equal(result.code, 3);
  assert.match(result.output, /out/);
  assert.match(result.output, /err/);
});

test("runChild stops a process that hangs, and survives one that can't start", async () => {
  const hung = await runChild(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: tmpdir(), env: process.env, timeoutMs: 200 });
  assert.deepEqual({ code: hung.code, timedOut: hung.timedOut }, { code: null, timedOut: true });
  const missing = await runChild("/no/such/program", [], { cwd: tmpdir(), env: {}, timeoutMs: 1000 });
  assert.equal(missing.code, null);
});

// ---- doctor ----

test("doctor() only reads, and says what works", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("POST /graphql", () => analytics([row("success", 200, 12)]));
  const results = await doctor(options(cloud, { root: project() }));
  assert.deepEqual(results.map(({ name, ok: fine }) => [name, fine]), [
    ["configuration", true], ["read deployments", true], ["read versions", true],
    ["read migrations", true], ["read analytics", true], ["read D1", true],
  ]);
  assert.ok(cloud.calls.every(({ method, path }) => method === "GET" || path === "/graphql"));
  assert.ok(!JSON.stringify(results).includes(SECRET));
});

test("doctor() lists missing permissions as results, not exceptions", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("POST /graphql", () => no(403, 10000, "Authentication error"));
  cloud.on.set("GET /d1/", () => no(403, 10000, "Authentication error"));
  const results = await doctor(options(cloud, { root: project() }));
  assert.deepEqual(results.filter(({ ok: fine }) => !fine).map(({ name }) => name), ["read analytics", "read D1"]);
  assert.match(results.find(({ name }) => name === "read D1")?.detail ?? "", /needs D1: Read.*403/);
});

test("doctor() with a token that can do nothing fails every check that needs it", async () => {
  const cloud = new FakeCloud();
  cloud.on.set("", () => no(401, 10001, "Unable to authenticate request"));
  const results = await doctor(options(cloud, { root: project() }));
  assert.deepEqual(results.filter(({ ok: fine }) => fine).map(({ name }) => name), ["configuration"]);
});
