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

// `pnpm import:shelves <how many>`: extra free databases ("shelves") for an old
// forum with more posts than one D1 database holds. The import page says how
// many it needs. For each it makes the database, gives it its tables
// (migrations-packs/) and binds it as PACKS_1, PACKS_2, ... in your Wrangler
// config. The next deploy connects them. `--env <name>` is for a forum in an
// [env.<name>] block. 0 makes none and only sees to it that all have their tables.
//
// Stopped halfway? Run it again: a database that was made already is used.
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { experimental_patchConfig, experimental_readRawConfig } from "wrangler";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: pnpm import:shelves <how many, 0 to 9> [--env <name>]";
const MOST = 9; // a free account has 10 databases, and the forum needs one
export const SHELF_MIGRATIONS = "migrations-packs";
const bindingOf = (shelf) => `PACKS_${shelf}`;

/** { count, env } out of the command line, or null. */
export function readArgs([count, flag, env, ...rest]) {
  const isEnv = flag === undefined || (flag === "--env" && /^[\w-]+$/.test(env ?? ""));
  return /^\d$/.test(count ?? "") && isEnv && !rest.length ? { count: Number(count), env: flag && env } : null;
}

/** The databases this forum has in its config. */
function databasesIn(path, env) {
  const { rawConfig } = experimental_readRawConfig({ config: path });
  const config = env ? rawConfig.env?.[env] : rawConfig;
  const forum = config?.d1_databases?.find(({ binding }) => binding === "FORUM_DB");
  if (!forum) throw new Error(`${path} has no FORUM_DB${env ? ` under env.${env}` : ""}, so this isn't the forum's config.`);
  return { forum, bound: config.d1_databases };
}

/** Writes the binding down. What is in the file already stays, comments too. */
export function addBinding(path, env, entry) {
  if (!path.endsWith(".toml")) {
    const patch = { d1_databases: [entry] };
    experimental_patchConfig(path, env ? { env: { [env]: patch } } : patch);
    return;
  }
  const lines = Object.entries(entry).map(([key, value]) => `${key} = ${JSON.stringify(value)}`);
  const gap = readFileSync(path, "utf8").endsWith("\n") ? "\n" : "\n\n";
  appendFileSync(path, `${gap}[[${env ? `env.${env}.` : ""}d1_databases]]\n${lines.join("\n")}\n`);
}

// Wrangler can print a banner before its JSON.
const listFrom = (text) => JSON.parse(text.slice(text.search(/^\[/m)));

/** `wrangler(args)` runs one command and answers what it printed. */
export function addShelves({ path, count, env, wrangler, say }) {
  const { forum, bound } = databasesIn(path, env);
  const taken = new Set(bound.map(({ binding }) => binding));
  const free = Array.from({ length: MOST }, (_, index) => index + 1).filter((shelf) => !taken.has(bindingOf(shelf)));
  if (count > free.length) throw new Error(`this forum can have ${free.length} more at most: a free account holds ${MOST + 1} databases.`);
  for (const shelf of free.slice(0, count)) {
    const name = `${forum.database_name}-posts-${shelf}`;
    const find = () => listFrom(wrangler(["d1", "list", "--json"])).find((database) => database.name === name);
    let made = find();
    if (!made) {
      say(`making ${name}...`);
      wrangler(["d1", "create", name]);
      made = find();
    }
    if (!made) throw new Error(`${name} didn't show up yet. run this again in a minute.`);
    addBinding(path, env, { binding: bindingOf(shelf), database_name: name, database_id: made.uuid, migrations_dir: SHELF_MIGRATIONS });
  }
  const shelves = databasesIn(path, env).bound.filter(({ binding }) => /^PACKS_[1-9]$/.test(binding));
  for (const { binding } of shelves) {
    say(`checking the tables of ${binding}...`);
    wrangler(["d1", "migrations", "apply", binding, "--remote", ...(env ? ["--env", env] : [])]);
  }
  return shelves.length;
}

function runWrangler(path) {
  return (args) => {
    // CI=1: it asks nothing. The config is read from this very file.
    const result = spawnSync("pnpm", ["exec", "wrangler", ...args, "--config", path], { cwd: ROOT, encoding: "utf8", env: { ...process.env, CI: "1" }, stdio: ["ignore", "pipe", "pipe"] });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed.\n${result.stderr}${result.stdout}`.trim());
    return result.stdout;
  };
}

function main() {
  const args = readArgs(process.argv.slice(2));
  if (!args) {
    process.stderr.write(USAGE + "\n");
    return 2;
  }
  const say = (line) => { process.stdout.write(line + "\n"); };
  try {
    const { configPath } = experimental_readRawConfig({});
    if (!configPath) throw new Error("there's no Wrangler config here. run this in the folder you deploy the forum from.");
    const path = resolve(configPath);
    const shelves = addShelves({ ...args, path, wrangler: runWrangler(path), say });
    say(`done: ${shelves} extra ${shelves === 1 ? "database" : "databases"} for old posts. deploy the forum now (commit the config first if a build deploys it), then pick the backup again on the import page.`);
    return 0;
  } catch (error) {
    process.stderr.write(`it stopped: ${error instanceof Error ? error.message : "unknown problem"}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
