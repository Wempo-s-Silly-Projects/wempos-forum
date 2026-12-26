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

// Runs the real deploy script of a community copy against a stand-in for
// wrangler, to pin the order of its steps and every case where it must stop
// before touching a running forum. Nothing here reaches Cloudflare.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listHashes } from "../scripts/community-rules.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";
const REAL_ID = "11111111-2222-3333-4444-555555555555";

interface Cloud {
  databases?: { name: string; uuid: string }[];
  // null: the Worker doesn't exist yet. "down": the call fails.
  secrets?: string[] | null | "down";
  members?: number;
  applied?: string[];
  // What another build changes while this one is migrating.
  meanwhile?: Partial<Cloud>;
}

// Answers like `pnpm exec wrangler ...`, from cloud.json, and logs each call.
const STAND_IN = `#!${process.execPath}
const fs = require("node:fs"), path = require("node:path");
const dir = process.env.STAND_IN_DIR, file = path.join(dir, "cloud.json");
const cloud = JSON.parse(fs.readFileSync(file, "utf8")), args = process.argv.slice(2);
const secrets = args.indexOf("--secrets-file");
const pepper = secrets < 0 ? undefined : JSON.parse(fs.readFileSync(args[secrets + 1], "utf8")).PASSWORD_PEPPER;
fs.appendFileSync(path.join(dir, "calls.jsonl"), JSON.stringify({ args: args.slice(2), pepper }) + "\\n");
const say = (value) => console.log(" banner\\n" + JSON.stringify(value, null, 2));
const call = args.slice(2).join(" "), rows = (results) => say([{ results, success: true }]);
if (call.startsWith("d1 list")) say(cloud.databases);
else if (call.startsWith("d1 create")) { cloud.databases.push({ name: args[4], uuid: "${REAL_ID}" }); fs.writeFileSync(file, JSON.stringify(cloud)); }
else if (call.includes("sqlite_master") && call.includes("'users'")) rows(cloud.members ? [{ name: "users" }] : []);
else if (call.includes("sqlite_master")) rows(cloud.applied.length ? [{ name: "d1_migrations" }] : []);
else if (call.includes("FROM d1_migrations")) rows(cloud.applied.map((name) => ({ name })));
else if (call.includes("FROM users")) rows([{ members: cloud.members }]);
else if (call.startsWith("d1 migrations")) fs.writeFileSync(file, JSON.stringify({ ...cloud, ...cloud.meanwhile }));
else if (call.startsWith("secret list")) {
  if (!Array.isArray(cloud.secrets)) { console.error(cloud.secrets === null ? 'Worker "' + args[args.indexOf("--name") + 1] + '" not found.' : "server error [code: 10013]"); process.exit(1); }
  say(cloud.secrets.map((name) => ({ name, type: "secret_text" })));
}
`;

// The part of a community copy that the deploy script reads.
function writeTemplate(root: string, commit: string, files: Record<string, string> = {}): void {
  for (const path of ["scripts", "migrations"]) mkdirSync(join(root, path), { recursive: true });
  for (const name of ["community-deploy.ts", "community-rules.ts"]) copyFileSync(join(ROOT, "scripts", name), join(root, "scripts", name));
  const tracked: Record<string, string> = { "scripts/build-anubis.ts": "", "migrations/0001_first.sql": "", ...files };
  for (const [path, text] of Object.entries(tracked)) writeFileSync(join(root, path), text);
  const settings = {
    "package.json": { type: "module" },
    "wrangler.jsonc": { name: "my-forum", d1_databases: [{ binding: "FORUM_DB", database_name: "cat-data", database_id: EMPTY_ID }] },
  };
  for (const [path, value] of Object.entries(settings)) writeFileSync(join(root, path), JSON.stringify(value));
  writeFileSync(join(root, "community.json"), JSON.stringify({
    branch: "community", commit, version: commit.slice(0, 1), settings,
    files: listHashes(Object.fromEntries(Object.entries(tracked).map(([path, text]) => [path, createHash("sha256").update(text).digest("hex")]))),
  }));
}

interface Call { args: string[]; pepper?: string }
interface Outcome { status: number | null; output: string; calls: Call[]; did: string[]; config: string }

// prepare changes the copy first and returns extra environment variables.
// Without it, the run skips fetching an update.
function deployCopy(
  cloud: Cloud, databaseId = EMPTY_ID,
  prepare: (base: string, copy: string) => Record<string, string> = () => ({ FORUM_JUST_UPDATED: "1" }),
): Outcome {
  const base = mkdtempSync(join(tmpdir(), "community-deploy-"));
  try {
    const copy = join(base, "copy");
    mkdirSync(join(copy, "bin"), { recursive: true });
    writeTemplate(copy, "abcdef0123");
    writeFileSync(join(copy, "wrangler.jsonc"), JSON.stringify({
      name: "cat-club", d1_databases: [{ binding: "FORUM_DB", database_name: "cat-data", database_id: databaseId }],
    }));
    symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"), "dir");
    writeFileSync(join(base, "cloud.json"), JSON.stringify({ databases: [], secrets: null, members: 0, applied: [], ...cloud }));
    writeFileSync(join(copy, "bin/package.json"), '{ "type": "commonjs" }');
    writeFileSync(join(copy, "bin/pnpm"), STAND_IN);
    chmodSync(join(copy, "bin/pnpm"), 0o755);
    const extra = prepare(base, copy);
    const run = spawnSync(process.execPath, [join(copy, "scripts/community-deploy.ts")], {
      encoding: "utf8",
      // Only these, so a real Cloudflare token in the environment can't get in.
      // The compile cache is there because every run loads all of wrangler.
      env: { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE || join(tmpdir(), "community-deploy-compiled"), PATH: join(copy, "bin") + delimiter + (process.env.PATH ?? ""), STAND_IN_DIR: base, HOME: base, ...extra } as unknown as NodeJS.ProcessEnv,
    });
    const log = join(base, "calls.jsonl");
    const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Call) : [];
    const did = calls.map(({ args }) => args.slice(0, args[0] === "d1" ? 2 : 1).join(" ")).filter((name) => name !== "d1 execute" && name !== "");
    return { status: run.status, output: run.stdout + run.stderr, calls, did, config: readFileSync(join(copy, "wrangler.jsonc"), "utf8") };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
const windows = process.platform === "win32" && "the stand-in is a shell script";

test("an empty account: makes the database, migrates, then deploys with a new pepper and a build stamp", { skip: windows }, () => {
  const { status, output, calls, did, config } = deployCopy({});
  assert.equal(status, 0, output);
  assert.deepEqual(did, ["d1 list", "d1 create", "d1 list", "secret", "d1 migrations", "secret", "deploy"]);
  assert.ok(config.includes(REAL_ID));
  const last = calls.at(-1);
  assert.match(last?.pepper ?? "", /^[0-9a-f]{64}$/);
  assert.ok(last?.args.includes("COMMIT_SHA:abcdef0"));
  assert.ok(!output.includes(last?.pepper ?? "?"), "the pepper is never printed");
});

test("a database that is already there is reused, by ID or by name", { skip: windows }, () => {
  assert.deepEqual(deployCopy({}, REAL_ID).did, ["secret", "d1 migrations", "secret", "deploy"]);
  const byName = deployCopy({ databases: [{ name: "cat-data", uuid: REAL_ID }] });
  assert.ok(!byName.did.includes("d1 create"));
  assert.ok(byName.config.includes(REAL_ID));
});

test("a running forum keeps its pepper", { skip: windows }, () => {
  const { status, calls } = deployCopy({ secrets: ["PASSWORD_PEPPER", "SETUP_SECRET"], members: 9, applied: ["0001_first.sql"] }, REAL_ID);
  assert.equal(status, 0);
  assert.ok(!calls.at(-1)?.args.includes("--secrets-file"));
});

for (const [name, cloud, words] of [
  ["the pepper is missing but people have joined", { secrets: ["SETUP_SECRET"], members: 3 }, /PASSWORD_PEPPER is missing/],
  ["Cloudflare can't say which secrets exist", { secrets: "down", members: 0 }, /10013/],
  ["the database is newer than the code", { secrets: [], applied: ["0001_first.sql", "0002_later.sql"] }, /0002_later\.sql/],
] as const) {
  test("changes nothing when " + name, { skip: windows }, () => {
    const { status, output, did } = deployCopy({ ...cloud, ...("applied" in cloud ? { applied: [...cloud.applied] } : {}) } as Cloud, REAL_ID);
    assert.equal(status, 1);
    assert.match(output, words);
    assert.ok(!did.includes("deploy"));
    assert.ok(!did.includes("d1 migrations"));
  });
}

test("a pepper made by another build in the meantime is kept", { skip: windows }, () => {
  const { status, output, calls } = deployCopy({ meanwhile: { secrets: ["PASSWORD_PEPPER"], members: 1 } }, REAL_ID);
  assert.equal(status, 0, output);
  assert.ok(!calls.at(-1)?.args.includes("--secrets-file"));
});

test("a newer build that migrated in the meantime isn't replaced", { skip: windows }, () => {
  const { status, output, did } = deployCopy({ meanwhile: { applied: ["0001_first.sql", "0002_later.sql"] } }, REAL_ID);
  assert.equal(status, 1);
  assert.match(output, /0002_later\.sql/);
  assert.ok(!did.includes("deploy"));
});

// Upstream with two releases on its community branch; returns their commits.
function publishTwo(base: string): { upstream: string; first: string; second: string } {
  const upstream = join(base, "upstream");
  mkdirSync(upstream);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", upstream, "-c", "user.name=t", "-c", "user.email=t@example.org", ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet", "--initial-branch=community");
  const publish = (commit: string, files: Record<string, string>) => {
    writeTemplate(upstream, commit, files);
    git("add", "--all");
    git("commit", "--quiet", "-m", commit);
    return git("rev-parse", "HEAD");
  };
  const first = publish("1111111111", { "migrations/0002_one.sql": "" });
  const second = publish("2222222222", { "migrations/0002_one.sql": "", "migrations/0003_two.sql": "" });
  return { upstream, first, second };
}

test("a build brings the newest version in, keeps the database, and says how to stay on it", { skip: windows }, () => {
  let second = "";
  const { status, output, calls, did, config } = deployCopy({ secrets: ["PASSWORD_PEPPER"], members: 9, applied: ["0001_first.sql"] }, REAL_ID, (base) => {
    const published = publishTwo(base);
    second = published.second;
    return { FORUM_UPSTREAM: published.upstream };
  });
  assert.equal(status, 0, output);
  assert.equal(did.filter((name) => name === "deploy").length, 1);
  assert.ok(calls.at(-1)?.args.includes("COMMIT_SHA:2222222"));
  assert.ok(output.includes("FORUM_VERSION with the value " + second));
  assert.ok(config.includes(REAL_ID));
  assert.equal(JSON.parse(config).name, "cat-club");
});

test("FORUM_VERSION stays on that version, not on the repository's older one", { skip: windows }, () => {
  const { status, output, calls } = deployCopy({ secrets: ["PASSWORD_PEPPER"], members: 9 }, REAL_ID, (base) => {
    const { upstream, first } = publishTwo(base);
    return { FORUM_UPSTREAM: upstream, FORUM_VERSION: first };
  });
  assert.equal(status, 0, output);
  assert.ok(calls.at(-1)?.args.includes("COMMIT_SHA:1111111"));
  const bad = deployCopy({}, REAL_ID, () => ({ FORUM_VERSION: "off" }));
  assert.equal(bad.status, 1);
  assert.deepEqual(bad.did, []);
});

test("a version from before self-updating is refused, not run", { skip: windows }, () => {
  const { status, did } = deployCopy({ secrets: ["PASSWORD_PEPPER"], members: 9 }, REAL_ID, (base) => {
    const { upstream } = publishTwo(base);
    const git = (...args: string[]) => execFileSync("git", ["-C", upstream, "-c", "user.name=t", "-c", "user.email=t@example.org", ...args]);
    const path = join(upstream, "community.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"branch":"community",', ""));
    git("commit", "--quiet", "-am", "old");
    return { FORUM_UPSTREAM: upstream };
  });
  assert.equal(status, 1);
  assert.deepEqual(did, []);
});

test("the update script imports only what every older copy already has installed", () => {
  for (const name of ["community-deploy.ts", "community-rules.ts"]) {
    const sources = [...readFileSync(join(ROOT, "scripts", name), "utf8").matchAll(/^(?:import|export) .*?from "([^"]+)"/gms)].map(([, from]) => from);
    for (const from of sources) assert.match(from ?? "", /^node:|^wrangler$|^\.\/community-rules\.ts$/, `${name} imports ${from}`);
  }
});

test("an owner's own edit changes the version stamp, so browsers fetch it", { skip: windows }, () => {
  const stamp = (text: string) => deployCopy({}, REAL_ID, (_base, copy) => {
    writeFileSync(join(copy, "migrations/0001_first.sql"), text);
    return { FORUM_JUST_UPDATED: "1" };
  }).calls.at(-1)?.args.find((arg) => arg.startsWith("VERSION:"));
  assert.equal(stamp(""), undefined);
  assert.match(stamp("-- mine") ?? "", /^VERSION:a\+my\.[0-9a-f]{8}$/);
  assert.notEqual(stamp("-- mine"), stamp("-- mine too"));
});
