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

// What one upload is made of: a snapshot of a source directory, or in cheap
// mode a plain function. Also the config each version runs with locally.
import { cp, mkdir, mkdtemp, realpath, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const RAISED_LIMIT = 100_000;

// A build is a directory with a wrangler.toml, or for cheap tests just a
// function. Throwing in it means what it means on Cloudflare: a 500.

export async function readConfig(dir) {
  // Wrangler's own parser. Loaded late: it takes a second, and cheap mode
  // never needs it.
  const { experimental_readRawConfig: read } = await import("wrangler");
  const { rawConfig } = read({ config: join(dir, "wrangler.toml") });
  return JSON.parse(JSON.stringify(rawConfig));
}

// Names as in Cloudflare's API: "type:name".
function bindingsOf(config) {
  const all = (type, entries) =>
    (entries ?? []).map((entry) => `${type}:${entry.binding ?? entry.name ?? ""}`);
  return [
    ...all("assets", config.assets?.binding ? [config.assets] : []),
    ...all("ai", config.ai ? [config.ai] : []),
    ...all("d1", config.d1_databases),
    ...all("durable_object_namespace", config.durable_objects?.bindings),
    ...all("kv_namespace", config.kv_namespaces),
    ...all("r2_bucket", config.r2_buckets),
    ...all("ratelimit", config.ratelimits),
    ...all("service", config.services),
  ].sort();
}

function settingsOf(config) {
  const text = (value) => (typeof value === "string" ? value : JSON.stringify(value) ?? "");
  return {
    worker: config.name ?? null,
    vars: Object.fromEntries(Object.entries(config.vars ?? {}).map(([name, value]) => [name, text(value)])),
    bindings: bindingsOf(config),
    migrationTags: (config.migrations ?? []).map(({ tag }) => tag),
    crons: config.triggers?.crons ?? [],
    routes: (config.routes ?? []).map((route) => (typeof route === "string" ? route : route.pattern)),
    workerFirst: config.assets ? config.assets.run_worker_first ?? [] : undefined,
  };
}

function functionSettings(source) {
  return {
    worker: null, vars: source.vars ?? {}, bindings: [...(source.bindings ?? [])].sort(),
    migrationTags: source.migrationTags ?? [], crons: source.crons ?? [], routes: source.routes ?? [], workerFirst: undefined,
  };
}

export async function readSettings(source) {
  return typeof source === "string" ? settingsOf(await readConfig(source)) : functionSettings(source);
}

const LEFT_OUT = new Set([".git", "node_modules", ".wrangler", ".tsbuild", ".team", "coverage"]);

// Local secrets (.dev.vars, .env) never leave the source directory: wrangler
// would load them, and a real upload doesn't.
function belongsInSnapshot(root, path) {
  const name = basename(path);
  if (/^\.(?:dev\.vars|env)(?:\.|$)/.test(name)) return false;
  const [top = ""] = relative(root, path).split(sep);
  // .wrangler-*.toml: scratch configs of other local tools.
  return !LEFT_OUT.has(top) && !top.startsWith(".wrangler-");
}

async function addAnubis(dir, captcha) {
  if (!existsSync(join(dir, "anubis")) || existsSync(join(dir, "anubis", "build", "anubis.wasm"))) return;
  const ours = join(ROOT, "anubis", "build");
  if (existsSync(join(ours, "anubis.wasm"))) return cp(ours, join(dir, "anubis", "build"), { recursive: true });
  if (captcha) throw new Error("anubis/build is missing: run `node scripts/build-anubis.js` first");
  // The placeholders of `build-anubis.js --optional`: the Worker bundles.
  await mkdir(join(dir, "anubis", "build"), { recursive: true });
  await writeFile(join(dir, "anubis", "build", "anubis.wasm"), Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0));
  await writeFile(join(dir, "anubis", "build", "wasm_exec.js"), "");
}

// Takes the source as it is on disk right now, uncommitted edits included.
export async function takeBuild(source, workDir, captcha) {
  if (typeof source !== "string") {
    if (source.uploadError) throw new Error(source.uploadError);
    return { kind: "function", source, settings: functionSettings(source) };
  }
  const root = resolve(source);
  const dir = await mkdtemp(join(workDir, "build-"));
  await cp(root, dir, { recursive: true, verbatimSymlinks: true, filter: (path) => belongsInSnapshot(root, path) });
  const modules = [join(root, "node_modules"), join(ROOT, "node_modules")].find((path) => existsSync(path));
  if (modules) await symlink(await realpath(modules), join(dir, "node_modules"));
  await addAnubis(dir, captcha);
  const config = await readConfig(dir);
  return { kind: "directory", dir, config, settings: settingsOf(config) };
}

// The vars a version runs with. Only values that would point the local copy
// at the real site change; anything else, wrong values too, stays.
export function runtimeVars(vars, rules) {
  const local = Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, rules.origins[value] ?? value]));
  return !rules.captcha && local.CAPTCHA !== undefined ? { ...local, CAPTCHA: "off" } : local;
}

// The config one version runs with in `wrangler dev`: its own file, minus what
// would reach Cloudflare (Workers AI is remote even with --local, so it gets a
// stub that fails) and minus routes and other environments.
export function localConfig(
  config, name, env, stub, rules,
) {
  const dropped = new Set(["env", "routes", "route", "ai", "triggers", "vars", "workers_dev"]);
  const kept = Object.fromEntries(Object.entries(config).filter(([key]) => !dropped.has(key)));
  const ai = config.ai?.binding ? [{ binding: config.ai.binding, ...stub }] : [];
  const limits = (config.ratelimits ?? []).map((entry) =>
    (rules.raiseRateLimits ? { ...entry, simple: { ...entry.simple, limit: RAISED_LIMIT } } : entry));
  return {
    ...kept, name, vars: env, services: [...(config.services ?? []), ...ai],
    ...(limits.length > 0 ? { ratelimits: limits } : {}),
  };
}
