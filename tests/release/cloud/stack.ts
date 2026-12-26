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

// One `wrangler dev --local` that runs several versions of the Worker at once,
// all on one D1 database, behind a tiny router Worker.
//
// Why not one process per version: two workerd processes on one persist
// directory answered 154 of 2,000 concurrent writes with "database is locked:
// SQLITE_BUSY" (measured 2026-12-26). Hosted D1 never says that, so a healthy
// build would have looked broken. In one process every version talks to the
// same D1 object, as in production: the same test had 0 errors.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Build, type D1Entry, type LocalRules, localConfig, runtimeVars } from "./builds.ts";
import { call, freePort } from "./http.ts";
import { type Running, startWrangler } from "./processes.ts";

export const VERSION_HEADER = "x-rehearsal-version";
export const CRON_HEADER = "x-rehearsal-cron";
export const EXCEPTION_HEADER = "x-rehearsal-exception";
export const SQL_TARGET = "sql";
const ROUTER = "rehearsal-router";
const START_TIMEOUT_MS = 90_000;
const POLL_MS = 50;

// wrangler dev answers an uncaught exception with its stack trace and a
// marker header; Cloudflare answers "error code: 1101".
const ROUTER_CODE = `import { WorkerEntrypoint } from "cloudflare:workers";
export class AiStub extends WorkerEntrypoint {
  async run() { throw new Error("Workers AI isn't available in the rehearsal"); }
}
const thrown = () => new Response("error code: 1101", { status: 500, headers: { "${EXCEPTION_HEADER}": "1" } });
export default {
  async fetch(request, env) {
    const headers = new Headers(request.headers);
    const target = headers.get("${VERSION_HEADER}") ?? "";
    const cron = headers.get("${CRON_HEADER}");
    headers.delete("${VERSION_HEADER}");
    headers.delete("${CRON_HEADER}");
    if (target === "${SQL_TARGET}") {
      const { database, query } = await request.json();
      try { return Response.json(await env[database].prepare(query).all()); }
      catch (error) { return new Response(String(error?.message), { status: 400 }); }
    }
    const version = env["V_" + target.replaceAll("-", "_")];
    if (!version) return new Response("no such version here", { status: 421 });
    try {
      if (cron) return Response.json(await version.scheduled({ cron, scheduledTime: new Date() }));
      const answer = await version.fetch(new Request(request, { headers, redirect: "manual" }));
      return answer.headers.has("MF-Experimental-Error-Stack") ? thrown() : answer;
    } catch { return thrown(); }
  },
};
`;

export interface StackVersion {
  readonly versionId: string;
  // The Worker name others bind to, for an app that isn't being released.
  readonly worker?: string;
  readonly build: Build;
  readonly vars: Readonly<Record<string, string>>;
  readonly secrets: Readonly<Record<string, string>>;
}

export interface StackPlaces {
  readonly workDir: string;
  readonly persistDir: string;
}

export interface Stack {
  readonly port: number;
  readonly versionIds: ReadonlySet<string>;
  // What the Workers logged, secret values hidden.
  log(): string;
  stop(): Promise<void>;
}

const workerName = ({ versionId, worker }: StackVersion): string => worker ?? `rehearsal-${versionId}`;

async function writeConfigs(versions: readonly StackVersion[], rules: LocalRules, workDir: string): Promise<string[]> {
  const paths: string[] = [];
  const databases = new Map<string, D1Entry>();
  for (const version of versions) {
    const { versionId, build, vars, secrets } = version;
    if (build.kind !== "directory") throw new Error("a function can't run in wrangler dev");
    const env = { ...runtimeVars(vars, rules), ...secrets };
    const config = localConfig(build.config, workerName(version), env, { service: ROUTER, entrypoint: "AiStub" }, rules);
    const path = join(build.dir, `wrangler.rehearsal-${versionId}.json`);
    await writeFile(path, JSON.stringify(config), { mode: 0o600 });
    paths.push(path);
    for (const entry of build.config.d1_databases ?? []) databases.set(entry.binding, entry);
  }
  const routerDir = join(workDir, "router");
  await mkdir(routerDir, { recursive: true });
  await writeFile(join(routerDir, "router.js"), ROUTER_CODE);
  await writeFile(join(routerDir, "wrangler.json"), JSON.stringify({
    name: ROUTER, main: "router.js", compatibility_date: "2026-12-08",
    compatibility_flags: ["service_binding_extra_handlers"],
    services: versions.map((version) => ({ binding: `V_${version.versionId.replaceAll("-", "_")}`, service: workerName(version) })),
    d1_databases: [...databases.values()].map(({ binding, database_name, database_id }) => ({ binding, database_name, database_id })),
  }));
  return [join(routerDir, "wrangler.json"), ...paths];
}

// Vars and secrets are in wrangler's start-up listing: never repeat them.
function hideSecrets(text: string, versions: readonly StackVersion[]): string {
  const secrets = versions.flatMap((version) => Object.values(version.secrets)).filter(Boolean);
  return secrets.reduce((clean, secret) => clean.replaceAll(secret, "(hidden)"), text);
}

function failureText(output: string, versions: readonly StackVersion[]): string {
  const from = output.search(/\[ERROR\]|\bError:/);
  const text = from >= 0 ? output.slice(from, from + 1500) : output.slice(-1500);
  return hideSecrets(text, versions).trim();
}

async function untilReady(running: Running, port: number): Promise<boolean> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && running.child.exitCode === null) {
    const output = running.output();
    if (/runtime failed to start|Build failed/i.test(output)) return false;
    if (/Ready on/.test(output)) {
      const answer = await call(port, "/", { headers: { [VERSION_HEADER]: "none" }, timeoutMs: 5000 }).catch(() => null);
      if (answer?.status === 421) return true;
    }
    await new Promise((wake) => setTimeout(wake, POLL_MS));
  }
  return false;
}

export async function startStack(versions: readonly StackVersion[], rules: LocalRules, places: StackPlaces): Promise<Stack> {
  const configs = await writeConfigs(versions, rules, places.workDir);
  const port = await freePort();
  const inspector = await freePort();
  const running = startWrangler([
    "dev", "--local", ...configs.flatMap((path) => ["--config", path]), "--persist-to", places.persistDir,
    "--port", String(port), "--inspector-port", String(inspector), "--ip", "127.0.0.1",
    "--infer-origin-from-routes=false", "--show-interactive-dev-session=false",
  ], places.workDir, join(places.workDir, "registry"));
  if (!(await untilReady(running, port))) {
    await running.stop();
    throw new Error(failureText(running.output(), versions) || "wrangler dev did not start");
  }
  return {
    port, versionIds: new Set(versions.map(({ versionId }) => versionId)), log: () => hideSecrets(running.output(), versions), stop: running.stop,
  };
}
