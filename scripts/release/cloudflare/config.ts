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
import { isRecord } from "./api.ts";

export interface WorkerConfig {
  readonly migrationTags: readonly string[];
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
    migrationTags: config.migrations.map(({ tag }) => tag),
    hasDurableExports: isRecord(exported)
      && Object.values(exported).some((entry) => isRecord(entry) && entry.type === "durable-object"),
    databaseIds: config.d1_databases.map((database) => database.database_id).filter((id) => typeof id === "string"),
    settings: Object.fromEntries(UNVERSIONED
      .map((key): [string, unknown] => [key, Reflect.get(config, key)])
      .filter(([, value]) => value !== undefined)),
  };
}

// The one block an ordinary deploy can't get past either.
export const UNKNOWN_MIGRATION = "which this build doesn't know";

// Why this build needs an ordinary deploy, or null. `applied` is the tag the
// Worker is at (null: none, undefined: no such Worker yet).
export function migrationBlock(config: WorkerConfig, applied: string | null | undefined): string | null {
  if (applied === undefined) return "this Worker doesn't exist yet; its first version needs an ordinary deploy";
  if (config.hasDurableExports) return "it declares Durable Object classes in `exports`, which only an ordinary deploy applies";
  const tags = config.migrationTags;
  const at = applied === null ? -1 : tags.indexOf(applied);
  if (applied !== null && at === -1) return `the live Worker is at Durable Object migration ${applied}, ${UNKNOWN_MIGRATION}`;
  const pending = tags.slice(at + 1);
  return pending.length === 0 ? null : `Durable Object migrations not applied yet: ${pending.join(", ")}`;
}
