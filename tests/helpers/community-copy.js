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


// A community copy in a temporary folder, deployed by the real script against
// a stand-in for wrangler. Nothing here reaches Cloudflare.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listHashes } from "../../scripts/community-rules.js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const EMPTY_ID = "00000000-0000-0000-0000-000000000000";
export const REAL_ID = "11111111-2222-3333-4444-555555555555";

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
function writeTemplate(root, commit, files = {}) {
  for (const path of ["scripts", "migrations"]) mkdirSync(join(root, path), { recursive: true });
  for (const name of ["community-deploy.js", "community-rules.js"]) copyFileSync(join(ROOT, "scripts", name), join(root, "scripts", name));
  const tracked = { "scripts/build-anubis.js": "", "migrations/0001_first.sql": "", ...files };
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

// prepare changes the copy first and returns extra environment variables.
// Without it, the run skips fetching an update.
export function deployCopy(
  cloud, databaseId = EMPTY_ID,
  prepare = () => ({ FORUM_JUST_UPDATED: "1" }),
) {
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
    const run = spawnSync(process.execPath, [join(copy, "scripts/community-deploy.js")], {
      encoding: "utf8",
      // Only these, so a real Cloudflare token in the environment can't get in.
      env: { PATH: join(copy, "bin") + delimiter + (process.env.PATH ?? ""), STAND_IN_DIR: base, HOME: base, ...extra },
    });
    const log = join(base, "calls.jsonl");
    const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
    const did = calls.map(({ args }) => args.slice(0, args[0] === "d1" ? 2 : 1).join(" ")).filter((name) => name !== "d1 execute" && name !== "");
    return { status: run.status, output: run.stdout + run.stderr, calls, did, config: readFileSync(join(copy, "wrangler.jsonc"), "utf8") };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
export const windows = process.platform === "win32" && "the stand-in is a shell script";

// Upstream with two releases on its community branch; returns their commits.
export function publishTwo(base) {
  const upstream = join(base, "upstream");
  mkdirSync(upstream);
  const git = (...args) =>
    execFileSync("git", ["-C", upstream, "-c", "user.name=t", "-c", "user.email=t@example.org", ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet", "--initial-branch=community");
  const publish = (commit, files) => {
    writeTemplate(upstream, commit, files);
    git("add", "--all");
    git("commit", "--quiet", "-m", commit);
    return git("rev-parse", "HEAD");
  };
  const first = publish("1111111111", { "migrations/0002_one.sql": "" });
  const second = publish("2222222222", { "migrations/0002_one.sql": "", "migrations/0003_two.sql": "" });
  return { upstream, first, second };
}
