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
import { isRecord, list } from "./api.js";
import { appliedMigrationTag, latestDeployment, requireVersionId, versionInfo } from "./shapes.js";

const DEFAULT_DETAILS = 10;
const PAGE = 100;

function messageOf(annotations) {
  if (!isRecord(annotations)) return "";
  const message = annotations["workers/message"];
  if (typeof message === "string" && message !== "") return message;
  // Changing a secret makes a new version with the same code.
  return annotations["workers/triggered_by"] === "secret" ? "(a secret was changed)" : "";
}

// Deployments that gave one version 100%, newest first, without repeats of
// the same version in a row. Splits in between don't count.
function fullDeployments(result) {
  const found = [];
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

function deployableVersions(result) {
  const found = new Map();
  for (const item of list(isRecord(result) ? result.items : undefined).filter(isRecord)) {
    if (typeof item.id !== "string" || typeof item.number !== "number") continue;
    found.set(item.id, { number: item.number, message: messageOf(item.annotations) });
  }
  return found;
}

function migrationTagOf(result) {
  const resources = isRecord(result) ? result.resources : undefined;
  const runtime = isRecord(resources) ? resources.script_runtime : undefined;
  const tag = isRecord(runtime) ? runtime.migration_tag : undefined;
  return typeof tag === "string" && tag !== "" ? tag : null;
}

async function readDetails({ api, script }, versionId, applied) {
  const result = await api.repeat("GET", `${script}/versions/${requireVersionId(versionId)}`, "read version");
  const tag = migrationTagOf(result);
  // "Rollbacks cannot take place to any version prior to" a Durable Object
  // migration (docs, gradual deployments with Durable Objects, 2026-12-26).
  const blocked = tag === applied ? null
    : `a Durable Object migration lies in between (that version: ${tag ?? "none"}, now: ${applied ?? "none"})`;
  return { info: versionInfo(result), blocked };
}

export async function readHistory(ctx, options = {}) {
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
  const age = (versionId) => uploaded.get(versionId)?.number ?? 0;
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
  const versions = await Promise.all(newest.map(async (entry, index) => {
    if (!entry.deployable) return { ...entry, details: null };
    if (entry.versionId === options.include) return { ...entry, details: await readDetails(ctx, entry.versionId, applied) };
    if (index >= (options.details ?? DEFAULT_DETAILS)) return { ...entry, details: null };
    // One unreadable old version must not stop a rollback to another.
    return { ...entry, details: await readDetails(ctx, entry.versionId, applied).catch(() => null) };
  }));
  return { live: latestDeployment(deployments).shares, versions };
}
