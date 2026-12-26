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

// Which versions had every visitor, newest first, and whether going back to
// one can work. Reads only.
import type { Share, VersionInfo } from "../types.ts";
import { isRecord, list, type Api } from "./api.ts";
import { appliedMigrationTag, latestDeployment, requireVersionId, versionInfo } from "./shapes.ts";

export interface PastVersion {
  readonly versionId: string;
  // When it last got every visitor.
  readonly deployedOn: string;
  readonly message: string;
  // Cloudflare only deploys the newest 100 versions.
  readonly deployable: boolean;
  // The version after it was an older one: somebody took this one back.
  readonly rolledBack: boolean;
  // null: not read (past the first few, too old), or it couldn't be read.
  readonly details: VersionDetails | null;
}

export interface VersionDetails {
  readonly info: VersionInfo;
  // Why Cloudflare can't go back to it, or null.
  readonly blocked: string | null;
}

export interface History {
  readonly live: readonly Share[];
  // Each version once, by the last time it had every visitor.
  readonly versions: readonly PastVersion[];
}

export interface HistoryOptions {
  // How many versions to read in full (one request each).
  readonly details?: number;
  // One more version to read in full, wherever it is in the list.
  readonly include?: string | undefined;
}

export interface HistoryContext {
  readonly api: Api;
  // /accounts/<id>, and the same plus /workers/scripts/<name>
  readonly account: string;
  readonly script: string;
  readonly worker: string;
}

interface Full {
  readonly versionId: string;
  readonly deployedOn: string;
  readonly message: string;
}

const DEFAULT_DETAILS = 10;
const PAGE = 100;

function messageOf(annotations: unknown): string {
  if (!isRecord(annotations)) return "";
  const message = annotations["workers/message"];
  if (typeof message === "string" && message !== "") return message;
  // Changing a secret makes a new version with the same code.
  return annotations["workers/triggered_by"] === "secret" ? "(a secret was changed)" : "";
}

// Deployments that gave one version 100%, newest first, without repeats of
// the same version in a row. Splits in between don't count.
function fullDeployments(result: unknown): Full[] {
  const found: Full[] = [];
  for (const entry of list(isRecord(result) ? result.deployments : undefined).filter(isRecord)) {
    const full = list(entry.versions).filter(isRecord).find(({ percentage }) => percentage === 100);
    if (!full || typeof full.version_id !== "string" || typeof entry.created_on !== "string") continue;
    const next = { versionId: requireVersionId(full.version_id), deployedOn: entry.created_on, message: messageOf(entry.annotations) };
    // Going back in time, the older of two in a row is when it really started.
    if (found.at(-1)?.versionId === next.versionId) found.pop();
    found.push(next);
  }
  return found;
}

interface Uploaded {
  readonly number: number;
  readonly message: string;
}

function deployableVersions(result: unknown): Map<string, Uploaded> {
  const found = new Map<string, Uploaded>();
  for (const item of list(isRecord(result) ? result.items : undefined).filter(isRecord)) {
    if (typeof item.id !== "string" || typeof item.number !== "number") continue;
    found.set(item.id, { number: item.number, message: messageOf(item.annotations) });
  }
  return found;
}

function migrationTagOf(result: unknown): string | null {
  const resources = isRecord(result) ? result.resources : undefined;
  const runtime = isRecord(resources) ? resources.script_runtime : undefined;
  const tag = isRecord(runtime) ? runtime.migration_tag : undefined;
  return typeof tag === "string" && tag !== "" ? tag : null;
}

async function readDetails({ api, script }: HistoryContext, versionId: string, applied: string | null): Promise<VersionDetails> {
  const result = await api.repeat("GET", `${script}/versions/${requireVersionId(versionId)}`, "read version");
  const tag = migrationTagOf(result);
  // "Rollbacks cannot take place to any version prior to" a Durable Object
  // migration (docs, gradual deployments with Durable Objects, 2026-12-26).
  const blocked = tag === applied ? null
    : `a Durable Object migration lies in between (that version: ${tag ?? "none"}, now: ${applied ?? "none"})`;
  return { info: versionInfo(result), blocked };
}

export async function readHistory(ctx: HistoryContext, options: HistoryOptions = {}): Promise<History> {
  const { api, script } = ctx;
  const [deployments, uploads, scripts] = await Promise.all([
    api.repeat("GET", `${script}/deployments?per_page=${PAGE}`, "read deployments"),
    api.repeat("GET", `${script}/versions?deployable=true`, "read versions"),
    api.repeat("GET", `${ctx.account}/workers/scripts`, "list Workers"),
  ]);
  const applied = appliedMigrationTag(scripts, ctx.worker);
  if (applied === undefined) throw new Error(`there is no Worker called ${ctx.worker} on this account`);
  const uploaded = deployableVersions(uploads);
  // Versions too old to deploy are older than every numbered one.
  const age = (versionId: string): number => uploaded.get(versionId)?.number ?? 0;
  const full = fullDeployments(deployments);
  const newest = full.flatMap((entry, index) => {
    if (full.findIndex(({ versionId }) => versionId === entry.versionId) !== index) return [];
    const after = full[index - 1];
    return [{
      ...entry,
      message: entry.message || (uploaded.get(entry.versionId)?.message ?? ""),
      deployable: uploaded.has(entry.versionId),
      rolledBack: after !== undefined && age(after.versionId) < age(entry.versionId),
    }];
  });
  const versions = await Promise.all(newest.map(async (entry, index): Promise<PastVersion> => {
    if (!entry.deployable) return { ...entry, details: null };
    if (entry.versionId === options.include) return { ...entry, details: await readDetails(ctx, entry.versionId, applied) };
    if (index >= (options.details ?? DEFAULT_DETAILS)) return { ...entry, details: null };
    // One unreadable old version must not stop a rollback to another.
    return { ...entry, details: await readDetails(ctx, entry.versionId, applied).catch(() => null) };
  }));
  return { live: latestDeployment(deployments).shares, versions };
}
