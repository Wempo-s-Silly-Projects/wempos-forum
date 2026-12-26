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

// Turns Cloudflare's answers into the train's own shapes, and refuses answers
// that don't look right instead of guessing. Shapes checked against the live
// API on 2026-12-26.
import type { Share, VersionInfo } from "../types.ts";
import { isRecord, list } from "./api.ts";

export interface Deployment {
  readonly id: string;
  readonly shares: readonly Share[];
}

const VERSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const WORKER_NAME = /^[a-z0-9][a-z0-9_-]{0,62}$/;
// Bindings whose value Cloudflare keeps secret.
const SECRET_TYPES = new Set(["secret_text", "secret_key"]);

export function requireVersionId(id: string): string {
  if (!VERSION_ID.test(id)) throw new Error("that isn't a version id");
  return id;
}

export function requireWorkerName(name: string): string {
  if (!WORKER_NAME.test(name)) throw new Error("that isn't a Worker name");
  return name;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`Cloudflare's answer has no ${what}`);
  return value;
}

function share(value: unknown): Share {
  const versionId = requireVersionId(text(isRecord(value) ? value.version_id : undefined, "version id"));
  const percentage = isRecord(value) ? value.percentage : undefined;
  if (typeof percentage !== "number" || !Number.isFinite(percentage)) throw new Error("Cloudflare's answer has no percentage");
  return { versionId, percentage };
}

// "The first deployment in the list is the latest deployment actively serving
// traffic" (API docs, list deployments).
export function latestDeployment(result: unknown): Deployment {
  const [latest] = list(isRecord(result) ? result.deployments : undefined);
  if (!isRecord(latest)) throw new Error("this Worker has no deployment");
  const shares = list(latest.versions).map(share);
  const total = shares.reduce((sum, { percentage }) => sum + percentage, 0);
  if (shares.length === 0 || Math.abs(total - 100) > 0.01) throw new Error("the live deployment doesn't add up to 100%");
  return { id: text(latest.id, "deployment id"), shares };
}

// Reads names and plain vars only. The API leaves secret values out already;
// if that ever changed, they would still stop here.
export function versionInfo(result: unknown): VersionInfo {
  const version = isRecord(result) ? result : {};
  const metadata = isRecord(version.metadata) ? version.metadata : {};
  const resources = isRecord(version.resources) ? version.resources : {};
  if (!Array.isArray(resources.bindings)) throw new Error("Cloudflare's answer has no list of bindings");
  const vars: Record<string, string> = {};
  const secretNames: string[] = [];
  const bindings: string[] = [];
  for (const binding of resources.bindings.filter(isRecord)) {
    const type = text(binding.type, "binding type");
    const name = text(binding.name, "binding name");
    if (SECRET_TYPES.has(type)) secretNames.push(name);
    else if (type === "plain_text") vars[name] = typeof binding.text === "string" ? binding.text : "";
    else if (type === "json") vars[name] = JSON.stringify(binding.json) ?? "";
    else bindings.push(`${type}:${name}`);
  }
  return {
    versionId: requireVersionId(text(version.id, "version id")),
    createdOn: text(metadata.created_on, "creation time"),
    vars,
    secretNames: secretNames.sort(),
    bindings: bindings.sort(),
  };
}

// The Durable Object migration tag last applied to a Worker, from the list of
// scripts. null: applied none. undefined: there is no such Worker.
export function appliedMigrationTag(result: unknown, worker: string): string | null | undefined {
  const script = list(result).filter(isRecord).find((entry) => entry.id === worker);
  if (!script) return undefined;
  return typeof script.migration_tag === "string" && script.migration_tag !== "" ? script.migration_tag : null;
}
