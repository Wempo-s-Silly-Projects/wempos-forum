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

// Which way does `pnpm run deploy` go? Our own two sites ride the train.
// Everyone who hosts this forum themselves, and the `preview` environment,
// gets a plain deploy with the build stamped, like before.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { AppName } from "./types.ts";

export interface Site {
  readonly app: AppName;
  readonly worker: string;
  readonly origin: string;
  readonly databases: readonly string[];
  readonly beta: boolean;
  // The branch Workers Builds ships to production from.
  readonly branch: string;
}

export const SITES: Readonly<Record<"production" | "beta" | "accounts", Site>> = {
  production: {
    app: "forum", worker: "wempos-forum", origin: "https://wempos-forum.com", beta: false, branch: "production",
    databases: ["e648d306-2c2b-4ddc-aaf1-cef2e023a88c", "ecf80a34-60c5-4151-94c5-b6490cdd7de2"],
  },
  beta: {
    app: "forum", worker: "wempos-forum-beta", origin: "https://beta.wempos-forum.com", beta: true, branch: "production",
    databases: ["f823b616-2352-4e14-8298-d98e64097574", "f5cb9645-e8bb-475b-bb23-5642f6b00ee9"],
  },
  // On the forum's own database. release.mjs in that repository runs this.
  accounts: {
    app: "accounts", worker: "accounts", origin: "https://accounts.wempos-forum.com", beta: false, branch: "main",
    databases: ["e648d306-2c2b-4ddc-aaf1-cef2e023a88c"],
  },
};

// The part of the Wrangler configuration that says whose forum this is.
export interface Identity {
  readonly name: string | undefined;
  readonly origin: string | undefined;
  readonly databases: readonly string[];
}

export async function readIdentity(root: string, env: string | undefined): Promise<Identity> {
  const { unstable_readConfig: readConfig } = await import("wrangler");
  const config = readConfig({ config: join(root, "wrangler.toml"), env: env ?? "" }, { hideWarnings: true });
  const origin = config.vars["SITE_ORIGIN"];
  return {
    name: config.name, origin: typeof origin === "string" ? origin : undefined,
    databases: config.d1_databases.flatMap(({ database_id: id }) => (typeof id === "string" ? [id] : [])),
  };
}

// One thing of ours is enough for the train: a mistake in our own config must
// end at the gate, not go around it as "somebody else's forum".
export function isOurs({ name, origin, databases }: Identity): boolean {
  return Object.values(SITES).some((site) =>
    site.worker === name || site.origin === origin || databases.some((id) => site.databases.includes(id)));
}

// "immediate" as in cloudflare/deploy.ts: Wrangler's own default leaves a busy
// Anubis on its old code for up to 5 minutes, and nobody can reach it then.
export function plainArguments(stamp: string, env: string | undefined, vars: Readonly<Record<string, string>> = {}): readonly string[] {
  return ["deploy", "--keep-vars", "--durable-objects-code-update-mode", "immediate", ...Object.entries({ COMMIT_SHA: stamp, ...vars }).flatMap(([name, value]) => ["--var", `${name}:${value}`]), ...(env ? ["--env", env] : [])];
}

// Everything to 100% at once, with Wrangler talking to the person directly.
export function plainDeploy(root: string, stamp: string, env: string | undefined, vars?: Readonly<Record<string, string>>): boolean {
  const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
  return spawnSync(process.execPath, [wrangler, ...plainArguments(stamp, env, vars)], { cwd: root, stdio: "inherit" }).status === 0;
}

function trailer(message: string, key: string): string | null {
  const lastParagraph = message.trim().split(/\n\s*\n/).at(-1) ?? "";
  const line = lastParagraph.split("\n").find((text) => text.startsWith(`${key}:`));
  return line?.slice(key.length + 1).trim() || null;
}

// A commit that says `Release-Direct: <why>` may skip the steps. It's for what
// Cloudflare refuses to release in steps (new Durable Object classes) and for
// repairing a site that is too broken to test on. It stands in the commit
// Wempo approves.
export const directReason = (message: string): string | null => trailer(message, "Release-Direct");

// `Release-Ack: name, routes, d1`: these settings change on purpose.
export const acknowledged = (message: string): string | undefined => trailer(message, "Release-Ack") ?? undefined;
