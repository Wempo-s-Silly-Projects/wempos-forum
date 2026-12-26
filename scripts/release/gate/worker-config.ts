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

// The top level of wrangler.toml is the live site (AGENTS.md). These checks
// notice when it stops being that: another worker name, address or database,
// beta's settings on top, or maintenance mode left on.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isTable, type Table } from "./toml.ts";

// What may only change when whoever runs the gate says so by name.
export const IDENTITY = ["name", "routes", "d1"] as const;
export type Identity = (typeof IDENTITY)[number];

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isTable(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]));
}

function tables(value: unknown): readonly Table[] {
  return Array.isArray(value) ? value.filter(isTable) : [];
}

function routeTables(config: Table): readonly Table[] {
  const all = [config.route, ...(Array.isArray(config.routes) ? config.routes as readonly unknown[] : [])];
  return all.filter((route) => route !== undefined).map((route) => (isTable(route) ? route : { pattern: route }));
}

function patterns(config: Table): readonly string[] {
  return routeTables(config).map((route) => String(route.pattern));
}

function databaseIds(config: Table): readonly string[] {
  return tables(config.d1_databases).map((db) => String(db.database_id));
}

function fingerprint(entries: readonly Table[]): readonly string[] {
  return entries.map((entry) => JSON.stringify(sorted(entry))).sort();
}

const READERS: Readonly<Record<Identity, (config: Table) => unknown>> = {
  name: (config) => [config.name, config.account_id],
  routes: (config) => fingerprint(routeTables(config)),
  d1: (config) => fingerprint(tables(config.d1_databases)),
};

export function identityProblems(candidate: Table, live: Table, acknowledged: readonly Identity[] = []): readonly string[] {
  const missing = [
    ...(typeof candidate.name === "string" && candidate.name ? [] : ["no worker name"]),
    ...(patterns(candidate).length ? [] : ["no route"]),
    ...(databaseIds(candidate).length ? [] : ["no D1 database"]),
  ];
  const changed = IDENTITY.filter((key) => !acknowledged.includes(key)
    && JSON.stringify(READERS[key](candidate)) !== JSON.stringify(READERS[key](live)));
  return [...missing, ...changed.map((key) => `top-level ${key} isn't what's live; if that's on purpose, acknowledge "${key}"`)];
}

// Does a named environment's name, address or database sit at the top level?
function mixedUp(config: Table): readonly string[] {
  if (!isTable(config.env)) return [];
  return Object.entries(config.env).flatMap(([env, section]) => {
    if (!isTable(section)) return [];
    return [
      ...(section.name !== undefined && section.name === config.name ? [`the top level has [env.${env}]'s worker name`] : []),
      ...(patterns(section).some((pattern) => patterns(config).includes(pattern)) ? [`the top level has [env.${env}]'s route`] : []),
      ...(databaseIds(section).some((id) => databaseIds(config).includes(id)) ? [`the top level has [env.${env}]'s database`] : []),
    ];
  });
}

// One page of the forum loads about 150 scripts. Sent through the Worker they
// eat the free plan's 100,000 requests a day: that and a crawler took the site
// down on 2026-12-16. Wempo Accounts has only a handful of files.
function scriptsThroughWorker(config: Table): readonly string[] {
  if (config.name !== "wempos-forum") return [];
  const first = isTable(config.assets) ? config.assets.run_worker_first : undefined;
  const all = first === true || (Array.isArray(first) && first.includes("/*") && !first.includes("!/js/*"));
  return all ? ["run_worker_first sends every script through the Worker; keep \"!/js/*\" in it"] : [];
}

export function settingsProblems(config: Table): readonly string[] {
  const vars = isTable(config.vars) ? config.vars : {};
  const version = vars.VERSION;
  return [
    ...(typeof version === "string" && version.trim() ? [] : ["top-level VERSION is empty"]),
    ...(vars.MAINTENANCE_MODE === undefined ? [] : ["MAINTENANCE_MODE is set; the site would ship closed"]),
    ...scriptsThroughWorker(config),
    ...mixedUp(config),
  ];
}

const DOTENV = [".env", ".env.local"];

function namesEnvironment(path: string): boolean {
  try {
    return /^\s*(?:export\s+)?CLOUDFLARE_ENV\s*=/m.test(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

// wrangler picks an environment from CLOUDFLARE_ENV, also when it's in .env.
// Only the variable's name is looked for; nothing in the file is printed.
export function environmentProblems(root: string, env: Readonly<Record<string, string | undefined>>): readonly string[] {
  const files = DOTENV.filter((file) => namesEnvironment(join(root, file)));
  return [...(env.CLOUDFLARE_ENV ? ["the environment"] : []), ...files]
    .map((where) => `CLOUDFLARE_ENV is set in ${where}, so wrangler wouldn't ship the top level`);
}

// Migration folders of the databases this config ships to.
export function migrationFolders(config: Table): readonly string[] {
  const folders = tables(config.d1_databases).map((db) => (typeof db.migrations_dir === "string" ? db.migrations_dir : "migrations"));
  return [...new Set(folders.map((folder) => folder.replace(/^\.\//, "").replace(/\/+$/, "")))];
}
