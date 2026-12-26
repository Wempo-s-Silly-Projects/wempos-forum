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

// What the release needs from the Wrangler configuration, read by wrangler
// itself so environments inherit exactly the way an upload sees them.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isRecord, list, type Api } from "./api.ts";

interface Migration {
  readonly tag: string;
  readonly newClasses: readonly string[];
}

export interface WorkerConfig {
  readonly migrations: readonly Migration[];
  // Declarative Durable Object lifecycle (`exports`); can't be released gradually.
  readonly hasDurableExports: boolean;
  readonly databaseIds: readonly string[];
  // Settings that belong to the Worker, not to a version of it.
  readonly settings: Readonly<Record<string, unknown>>;
}

// The order wrangler looks for them in.
const FILES = ["wrangler.json", "wrangler.jsonc", "wrangler.toml"];
const UNVERSIONED = ["logpush", "tail_consumers", "streaming_tail_consumers", "observability"];

export async function readWorkerConfig(root: string, worker: string, env: string | undefined): Promise<WorkerConfig> {
  const file = FILES.map((name) => join(root, name)).find((path) => existsSync(path));
  if (!file) throw new Error("no Wrangler configuration file here");
  const { unstable_readConfig: readConfig } = await import("wrangler");
  // "" means the top level; undefined would let CLOUDFLARE_ENV choose.
  const config = readConfig({ config: file, env: env ?? "" }, { hideWarnings: true });
  // The one mix-up that would send beta's code to the live site.
  if (config.name !== worker) {
    throw new Error(`the Wrangler configuration for ${env ?? "production"} names ${config.name ?? "no Worker"}, not ${worker}`);
  }
  const exported: unknown = Reflect.get(config, "exports");
  return {
    migrations: config.migrations.map((step) => ({
      tag: step.tag, newClasses: [...(step.new_classes ?? []), ...(step.new_sqlite_classes ?? [])],
    })),
    hasDurableExports: isRecord(exported)
      && Object.values(exported).some((entry) => isRecord(entry) && entry.type === "durable-object"),
    databaseIds: config.d1_databases.map((database) => database.database_id).filter((id) => typeof id === "string"),
    settings: Object.fromEntries(UNVERSIONED
      .map((key): [string, unknown] => [key, Reflect.get(config, key)])
      .filter(([, value]) => value !== undefined)),
  };
}

// The blocks an ordinary deploy can't get past either.
export const UNKNOWN_MIGRATION = "which this build doesn't know";
export const NO_FREE_SLOT = "no free Durable Object slot";

// Why this build needs an ordinary deploy, or null. `applied` is the tag the
// Worker is at (null: none, undefined: no such Worker yet).
export function migrationBlock(config: WorkerConfig, applied: string | null | undefined): string | null {
  if (applied === undefined) return "this Worker doesn't exist yet; its first version needs an ordinary deploy";
  if (config.hasDurableExports) return "it declares Durable Object classes in `exports`, which only an ordinary deploy applies";
  const tags = config.migrations.map(({ tag }) => tag);
  const at = applied === null ? -1 : tags.indexOf(applied);
  if (applied !== null && at === -1) return `the live Worker is at Durable Object migration ${applied}, ${UNKNOWN_MIGRATION}`;
  const pending = tags.slice(at + 1);
  return pending.length === 0 ? null : `Durable Object migrations not applied yet: ${pending.join(", ")}`;
}

// The free plan's Durable Object classes for the whole account, previews
// included (https://developers.cloudflare.com/durable-objects/platform/limits/,
// read 2026-12-26). At the limit a deploy fails with error 10067.
const ACCOUNT_SLOTS = 100;
const PAGE = 100;
const MAX_PAGES = 10;

async function takenSlots(api: Api, account: string): Promise<readonly Record<string, unknown>[]> {
  let taken: readonly Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const found = list(await api.repeat(
      "GET", `${account}/workers/durable_objects/namespaces?per_page=${PAGE}&page=${page}`, "count Durable Objects",
    )).filter(isRecord);
    taken = [...taken, ...found];
    if (found.length < PAGE) break;
  }
  return taken;
}

// Why the classes this build adds don't fit in the account, or null.
export async function slotBlock(
  api: Api, account: string, worker: string, config: WorkerConfig, applied: string | null | undefined,
): Promise<string | null> {
  const at = config.migrations.findIndex(({ tag }) => tag === applied);
  const added = config.migrations.slice(at + 1).flatMap(({ newClasses }) => newClasses);
  if (added.length === 0) return null;
  const taken = await takenSlots(api, account);
  const missing = added.filter((name) => !taken.some((slot) => slot.script === worker && slot.class === name));
  if (missing.length === 0 || taken.length + missing.length <= ACCOUNT_SLOTS) return null;
  return `${NO_FREE_SLOT} for ${missing.join(", ")}: the account uses ${taken.length} of ${ACCOUNT_SLOTS}. Delete branch previews nobody uses`;
}
