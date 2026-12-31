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

// `pnpm run deploy --dry-run`: everything a release would do, nothing online.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { cloudflarePlatform, practiseUpload } from "../../scripts/release/platform-cf.js";
import { parseRequest } from "../../scripts/release/deploy.js";
import { practise, readOnly } from "../../scripts/release/practice.js";
import { plainArguments } from "../../scripts/release/route.js";

const COMMIT = "abcdef1234567890abcdef1234567890abcdef12";
const LIVE = "1234567890abcdef1234567890abcdef12345678";
const STABLE = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const TOKEN = "made-up-api-token-for-tests";
const PEPPER = "made-up-pepper-value";

const OPTIONS = {
  app: "forum", root: "/nowhere", commit: COMMIT, stamp: COMMIT.slice(0, 7), origin: "https://forum.test",
  steps: [], watchMs: 180_000,
};
const good = (name) => ({ name, ok: true, ms: 0, detail: "fine" });
const bad = (name) => ({ name, ok: false, ms: 0, detail: "why" });

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

// A platform that fails the test when a release step is really taken.
function readOnlyPlatform({ vars = { COMMIT_SHA: LIVE }, blocked = null } = {}) {
  const never = (name) => async () => assert.fail(`${name}() must not run in practice`);
  return {
    live: async () => [{ versionId: STABLE, percentage: 100 }],
    version: async () => ({ versionId: STABLE, vars, secretNames: ["PASSWORD_PEPPER"], bindings: ["DB"] }),
    blockedBy: async () => blocked,
    upload: never("upload"), deploy: never("deploy"), applyTriggers: never("applyTriggers"),
  };
}

async function run({ options = OPTIONS, why = null, ...deps } = {}) {
  const lines = [];
  const uploads = [];
  const gates = [];
  const code = await practise({ options, why }, {
    platform: readOnlyPlatform(), askLive: async () => LIVE,
    gate: async (input) => { gates.push(input); return [good("commit"), good("fast-forward")]; },
    build: async (request) => { uploads.push(request); return "Total Upload: 9 KiB / gzip: 3 KiB"; },
    triggers: async () => ({ crons: ["* * * * *"], routes: ["forum.test"] }),
    print: (text) => { lines.push(text); }, ...deps,
  });
  return { code, text: lines.join("\n"), uploads, gates };
}

test("--dry-run is read wherever it stands, and is off by default", () => {
  assert.equal(parseRequest([]).dryRun, false);
  assert.equal(parseRequest(["--dry-run"]).dryRun, true);
  assert.equal(parseRequest(["--", "--env", "beta", "--dry-run"]).dryRun, true);
  assert.throws(() => parseRequest(["--dryrun"]));
});

test("somebody else's forum gets Wrangler's own dry run", () => {
  assert.equal(plainArguments("abc1234", undefined).includes("--dry-run"), false);
  assert.ok(plainArguments("abc1234", "preview", {}, true).includes("--dry-run"));
});

test("a practice run names every step and takes none of them", async () => {
  const { code, text, uploads, gates } = await run({ options: { ...OPTIONS, steps: [10, 50] } });
  assert.equal(code, 0);
  assert.equal(gates[0].liveCommit, LIVE);
  assert.deepEqual(uploads, [{ commit: COMMIT, message: "release abcdef1", vars: { COMMIT_SHA: "abcdef1" } }]);
  for (const part of [/9 KiB/, /1 secret and 1 binding/, /0%/, /10%, 50%/, /100%/, /180 s/, /\* \* \* \* \*/, /forum\.test/, /NOTHING WENT ONLINE/]) assert.match(text, part);
  assert.match(text, /this build would go out/i);
});

test("a red gate is what the practice run ends with, and the build is still tried", async () => {
  const { code, text, uploads } = await run({ gate: async () => [good("commit"), bad("GitHub: check")] });
  assert.equal(code, 1);
  assert.equal(uploads.length, 1);
  assert.match(text, /FAIL GitHub: check: why/);
  assert.match(text, /WOULD STOP: GitHub: check\nNOTHING WENT ONLINE/);
});

test("a build that doesn't bundle would stop too", async () => {
  const { code, text } = await run({ build: async () => { throw new Error("no such import"); } });
  assert.equal(code, 1);
  assert.match(text, /no such import/);
  assert.match(text, /WOULD STOP: build/);
});

test("without a token it asks the site, and says what it couldn't look at", async () => {
  const { code, text, gates } = await run({ platform: null });
  assert.equal(code, 0);
  assert.equal(gates[0].liveCommit, LIVE);
  assert.match(text, /not checked: .*CLOUDFLARE_API_TOKEN/);
  const blind = await run({
    platform: null, askLive: async () => { throw new Error("/api/version answered 503"); },
    gate: async () => [good("commit"), bad("fast-forward")],
  });
  assert.equal(blind.code, 0);
  assert.match(blind.text, /not checked: .*503/);
  assert.doesNotMatch(blind.text, /FAIL fast-forward/);
  assert.match(blind.text, /as far as this run could look/);
});

test("maintenance is kept, with its extra copy to test on", async () => {
  const platform = readOnlyPlatform({ vars: { COMMIT_SHA: LIVE, MAINTENANCE_MODE: "on" } });
  const { text } = await run({ platform, options: { ...OPTIONS, steps: [10] } });
  assert.match(text, /in maintenance.*stays/);
  assert.doesNotMatch(text, /10%/);
});

test("what can't go out in steps needs Release-Direct, and that path is told apart", async () => {
  const platform = readOnlyPlatform({ blocked: "Durable Object migrations not applied yet: v2" });
  const stopped = await run({ platform });
  assert.equal(stopped.code, 1);
  assert.match(stopped.text, /WOULD STOP: .*v2/);
  const direct = await run({ platform, why: "new class" });
  assert.equal(direct.code, 0);
  assert.match(direct.text, /direct release: new class/);
  assert.match(direct.text, /everybody at once/);
  assert.match(direct.text, /nothing rolls back/i);
});

test("a halfway release stops this one", async () => {
  const platform = { ...readOnlyPlatform(), live: async () => [{ versionId: STABLE, percentage: 90 }, { versionId: "x", percentage: 10 }] };
  const { code, text } = await run({ platform });
  assert.equal(code, 1);
  assert.match(text, /WOULD STOP: .*halfway/);
});

test("the practice run's connection to Cloudflare can only read", async () => {
  const seen = [];
  const fetcher = readOnly(async (url, init = {}) => {
    seen.push(init.method ?? "GET");
    return Response.json({ success: true, errors: [], messages: [], result: {} });
  });
  await fetcher("https://api.cloudflare.com/x");
  for (const method of ["POST", "put", "PATCH", "DELETE"]) await assert.rejects(fetcher("https://api.cloudflare.com/x", { method }), /only reads/);
  assert.deepEqual(seen, ["GET"]);
  const platform = cloudflarePlatform({
    root: "/nowhere", worker: "shop", accountId: ACCOUNT, token: () => TOKEN, processEnv: {}, sleep: async () => {}, fetch: fetcher,
  });
  await assert.rejects(platform.deploy([{ versionId: STABLE, percentage: 100 }], "x"));
  assert.ok(seen.every((method) => method === "GET"));
});

test("Wrangler builds without a real token, and nothing secret comes back", async () => {
  const root = mkdtempSync(join(tmpdir(), "practice-"));
  folders.push(root);
  writeFileSync(join(root, "wrangler.toml"), 'name = "shop"\nmain = "worker.js"\ncompatibility_date = "2026-12-08"\n');
  const seen = [];
  const said = await practiseUpload({
    root, worker: "shop", accountId: ACCOUNT, token: () => TOKEN,
    processEnv: { PASSWORD_PEPPER: PEPPER, CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_API_KEY: "made-up-global-key", CLOUDFLARE_EMAIL: "x@example.com" },
    run: async (command, args, { env }) => {
      seen.push({ args, env });
      return { code: 0, timedOut: false, output: `${PEPPER}\nTotal Upload: 9 KiB / gzip: 3 KiB\nenv.X ("y")\n` };
    },
  }, { commit: COMMIT, message: "release abcdef1", vars: { COMMIT_SHA: "abcdef1" } });
  assert.equal(said, "Total Upload: 9 KiB / gzip: 3 KiB");
  const [{ args, env }] = seen;
  assert.ok(args.includes("--dry-run"));
  assert.equal(Object.values(env).some((value) => value === TOKEN || value === "made-up-global-key"), false);
  assert.equal(env.CLOUDFLARE_API_KEY, undefined);
});
