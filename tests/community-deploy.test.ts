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
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";
const REAL_ID = "11111111-2222-3333-4444-555555555555";

interface Cloud {
  databases?: { name: string; uuid: string }[];
  // null: the Worker doesn't exist yet. "down": the call fails.
  secrets?: string[] | null | "down";
  members?: number;
  applied?: string[];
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
else if (call.includes("sqlite_master")) rows(cloud.applied.length ? [{ name: "d1_migrations" }] : []);
else if (call.includes("FROM d1_migrations")) rows(cloud.applied.map((name) => ({ name })));
else if (call.includes("FROM users")) rows([{ members: cloud.members }]);
else if (call.startsWith("secret list")) {
  if (!Array.isArray(cloud.secrets)) { console.error(cloud.secrets === null ? "not found [code: 10007]" : "server error [code: 10013]"); process.exit(1); }
  say(cloud.secrets.map((name) => ({ name, type: "secret_text" })));
}
`;

interface Call { args: string[]; pepper?: string }
interface Outcome { status: number | null; output: string; calls: Call[]; did: string[]; config: string }

function deployCopy(cloud: Cloud, databaseId = EMPTY_ID): Outcome {
  const base = mkdtempSync(join(tmpdir(), "community-deploy-"));
  try {
    const copy = join(base, "copy");
    for (const path of ["scripts", "migrations", "bin"]) mkdirSync(join(copy, path), { recursive: true });
    for (const name of ["community-deploy.ts", "community-rules.ts"]) copyFileSync(join(ROOT, "scripts", name), join(copy, "scripts", name));
    writeFileSync(join(copy, "scripts/build-anubis.ts"), "");
    writeFileSync(join(copy, "package.json"), '{ "type": "module" }');
    writeFileSync(join(copy, "migrations/0001_first.sql"), "");
    writeFileSync(join(copy, "community.json"), JSON.stringify({ commit: "abcdef0123", version: "1", files: {}, settings: {} }));
    writeFileSync(join(copy, "wrangler.jsonc"), JSON.stringify({
      name: "cat-club", d1_databases: [{ binding: "FORUM_DB", database_name: "cat-data", database_id: databaseId }],
    }));
    symlinkSync(join(ROOT, "node_modules"), join(copy, "node_modules"), "dir");
    writeFileSync(join(base, "cloud.json"), JSON.stringify({ databases: [], secrets: null, members: 0, applied: [], ...cloud }));
    writeFileSync(join(copy, "bin/package.json"), '{ "type": "commonjs" }');
    writeFileSync(join(copy, "bin/pnpm"), STAND_IN);
    chmodSync(join(copy, "bin/pnpm"), 0o755);
    const run = spawnSync(process.execPath, [join(copy, "scripts/community-deploy.ts")], {
      encoding: "utf8",
      // Only these, so a real Cloudflare token in the environment can't get in.
      env: { PATH: join(copy, "bin") + delimiter + (process.env.PATH ?? ""), STAND_IN_DIR: base, FORUM_UPDATES: "off", HOME: base } as unknown as NodeJS.ProcessEnv,
    });
    const log = join(base, "calls.jsonl");
    const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Call) : [];
    const did = calls.map(({ args }) => args.slice(0, args[0] === "d1" ? 2 : 1).join(" ")).filter((name) => name !== "d1 execute");
    return { status: run.status, output: run.stdout + run.stderr, calls, did, config: readFileSync(join(copy, "wrangler.jsonc"), "utf8") };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
const windows = process.platform === "win32" && "the stand-in is a shell script";

test("an empty account: makes the database, migrates, then deploys with a new pepper and a build stamp", { skip: windows }, () => {
  const { status, output, calls, did, config } = deployCopy({});
  assert.equal(status, 0, output);
  assert.deepEqual(did, ["d1 list", "d1 create", "d1 list", "d1 migrations", "secret", "deploy"]);
  assert.ok(config.includes(REAL_ID));
  const last = calls.at(-1);
  assert.match(last?.pepper ?? "", /^[0-9a-f]{64}$/);
  assert.ok(last?.args.includes("COMMIT_SHA:abcdef0"));
  assert.ok(!output.includes(last?.pepper ?? "?"), "the pepper is never printed");
});

test("a database that is already there is reused, by ID or by name", { skip: windows }, () => {
  assert.deepEqual(deployCopy({}, REAL_ID).did, ["d1 migrations", "secret", "deploy"]);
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
  test("stops without deploying when " + name, { skip: windows }, () => {
    const { status, output, did } = deployCopy({ ...cloud, ...("applied" in cloud ? { applied: [...cloud.applied] } : {}) } as Cloud, REAL_ID);
    assert.equal(status, 1);
    assert.match(output, words);
    assert.ok(!did.includes("deploy"));
  });
}
