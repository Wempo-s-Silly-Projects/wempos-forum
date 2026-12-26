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

export interface HandlerEnv {
  readonly vars: Readonly<Record<string, string>>;
  readonly secrets: Readonly<Record<string, string>>;
}

// Cheap mode: a version that is just a function. Throwing means what it means
// on Cloudflare: an uncaught exception, answered with a 500.
export interface FunctionBuild {
  readonly handler: (request: Request, env: HandlerEnv) => Response | Promise<Response>;
  readonly vars?: Readonly<Record<string, string>>;
  readonly bindings?: readonly string[];
  // Durable Object migration tags, oldest first.
  readonly migrationTags?: readonly string[];
  readonly crons?: readonly string[];
  readonly routes?: readonly string[];
  // This build doesn't compile: every upload of it fails with this text.
  readonly uploadError?: string;
}

// A directory with a wrangler.toml, or a function.
export type Source = string | FunctionBuild;

interface Named { readonly binding?: string; readonly name?: string }
export interface D1Entry {
  readonly binding: string;
  readonly database_name: string;
  readonly database_id: string;
  readonly migrations_dir?: string;
}
interface RateLimit { readonly simple: { readonly limit: number; readonly period: number } }

export interface WorkerConfig {
  readonly name?: string;
  readonly compatibility_date?: string;
  readonly vars?: Readonly<Record<string, unknown>>;
  readonly migrations?: ReadonlyArray<{ readonly tag: string }>;
  readonly triggers?: { readonly crons?: readonly string[] };
  readonly routes?: ReadonlyArray<string | { readonly pattern: string }>;
  readonly assets?: Named & { readonly run_worker_first?: boolean | readonly string[] };
  readonly durable_objects?: { readonly bindings?: readonly Named[] };
  readonly d1_databases?: readonly D1Entry[];
  readonly r2_buckets?: readonly Named[];
  readonly kv_namespaces?: readonly Named[];
  readonly services?: readonly Named[];
  readonly ratelimits?: ReadonlyArray<Named & RateLimit>;
  readonly ai?: Named;
  readonly [key: string]: unknown;
}

// The settings in the source: what Cloudflare reads from wrangler.toml.
export interface SourceSettings {
  readonly worker: string | null;
  readonly vars: Readonly<Record<string, string>>;
  readonly bindings: readonly string[];
  readonly migrationTags: readonly string[];
  readonly crons: readonly string[];
  readonly routes: readonly string[];
  readonly workerFirst: boolean | readonly string[] | undefined;
}

export type Build = { readonly settings: SourceSettings } & (
  | { readonly kind: "directory"; readonly dir: string; readonly config: WorkerConfig }
  | { readonly kind: "function"; readonly source: FunctionBuild }
);

export async function readConfig(dir: string): Promise<WorkerConfig> {
  // Wrangler's own parser. Loaded late: it takes a second, and cheap mode
  // never needs it.
  const { experimental_readRawConfig: read } = await import("wrangler");
  const { rawConfig } = read({ config: join(dir, "wrangler.toml") });
  return JSON.parse(JSON.stringify(rawConfig)) as WorkerConfig;
}

// Names as in Cloudflare's API: "type:name".
function bindingsOf(config: WorkerConfig): string[] {
  const all = (type: string, entries: readonly Named[] | undefined): string[] =>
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

function settingsOf(config: WorkerConfig): SourceSettings {
  const text = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value) ?? "");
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

function functionSettings(source: FunctionBuild): SourceSettings {
  return {
    worker: null, vars: source.vars ?? {}, bindings: [...(source.bindings ?? [])].sort(),
    migrationTags: source.migrationTags ?? [], crons: source.crons ?? [], routes: source.routes ?? [], workerFirst: undefined,
  };
}

export async function readSettings(source: Source): Promise<SourceSettings> {
  return typeof source === "string" ? settingsOf(await readConfig(source)) : functionSettings(source);
}

const LEFT_OUT = new Set([".git", "node_modules", ".wrangler", ".tsbuild", ".team", "coverage"]);

// Local secrets (.dev.vars, .env) never leave the source directory: wrangler
// would load them, and a real upload doesn't.
function belongsInSnapshot(root: string, path: string): boolean {
  const name = basename(path);
  if (/^\.(?:dev\.vars|env)(?:\.|$)/.test(name)) return false;
  const [top = ""] = relative(root, path).split(sep);
  // .wrangler-*.toml: scratch configs of other local tools.
  return !LEFT_OUT.has(top) && !top.startsWith(".wrangler-");
}

async function addAnubis(dir: string, captcha: boolean): Promise<void> {
  if (!existsSync(join(dir, "anubis")) || existsSync(join(dir, "anubis", "build", "anubis.wasm"))) return;
  const ours = join(ROOT, "anubis", "build");
  if (existsSync(join(ours, "anubis.wasm"))) return cp(ours, join(dir, "anubis", "build"), { recursive: true });
  if (captcha) throw new Error("anubis/build is missing: run `node scripts/build-anubis.ts` first");
  // The placeholders of `build-anubis.ts --optional`: the Worker bundles.
  await mkdir(join(dir, "anubis", "build"), { recursive: true });
  await writeFile(join(dir, "anubis", "build", "anubis.wasm"), Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0));
  await writeFile(join(dir, "anubis", "build", "wasm_exec.js"), "");
}

// Takes the source as it is on disk right now, uncommitted edits included.
export async function takeBuild(source: Source, workDir: string, captcha: boolean): Promise<Build> {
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

export interface LocalRules {
  // Production origins and what they are called on this machine.
  readonly origins: Readonly<Record<string, string>>;
  readonly captcha: boolean;
  readonly raiseRateLimits: boolean;
}

// The vars a version runs with. Only values that would point the local copy
// at the real site change; anything else, wrong values too, stays.
export function runtimeVars(vars: Readonly<Record<string, string>>, rules: LocalRules): Record<string, string> {
  const local = Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, rules.origins[value] ?? value]));
  return !rules.captcha && local.CAPTCHA !== undefined ? { ...local, CAPTCHA: "off" } : local;
}

// The config one version runs with in `wrangler dev`: its own file, minus what
// would reach Cloudflare (Workers AI is remote even with --local, so it gets a
// stub that fails) and minus routes and other environments.
export function localConfig(
  config: WorkerConfig, name: string, env: Readonly<Record<string, string>>, stub: { service: string; entrypoint: string }, rules: LocalRules,
): Record<string, unknown> {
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
