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

// Moves traffic, and only believes it after reading the deployment back.
//
// The REST API and not `wrangler versions deploy`: one POST with a clear
// error code, a deployment id to look for afterwards, and `force`, which
// wrangler offers only as a question to a person.
import type { Share } from "../types.ts";
import { ApiError, SECRET_CHANGED, backoff, isRecord, type Api, type Sleep } from "./api.ts";
import { latestDeployment, requireVersionId, type Deployment } from "./shapes.ts";

export interface DeployContext {
  readonly api: Api;
  // /accounts/<id>/workers/scripts/<name>
  readonly script: string;
  readonly sleep: Sleep;
  readonly note: (text: string) => void;
}

export interface DeployRequest {
  readonly shares: readonly Share[];
  readonly message: string;
  // May Cloudflare's "a secret changed since that version" be overruled?
  readonly mayForce: boolean;
}

type Sent = { readonly id: string | null } | { readonly error: ApiError };
type Seen = "ours" | "someone else's" | "not yet";

// Durable Objects take the new code at once. By default a busy one keeps its
// old code for up to 5 minutes, and Anubis is always busy. On 2026-12-26 the
// smoke test at 0% had started it on the new version; after the switch nobody
// could reach it, not even after the rollback, until the 5 minutes were over.
// https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/
const CODE_UPDATE = { mode: "immediate" } as const;
const POST_ATTEMPTS = 3;
const POLL_MS = 1_000;
const POLLS_AFTER_SUCCESS = 8;
const POLLS_AFTER_FAILURE = 3;
const MAX_MESSAGE_CHARS = 200;

export function checkShares(shares: readonly Share[]): void {
  const ids = new Set(shares.map((share) => requireVersionId(share.versionId)));
  const total = shares.reduce((sum, share) => sum + share.percentage, 0);
  const inRange = shares.every(({ percentage }) => percentage >= 0 && percentage <= 100);
  if (shares.length < 1 || shares.length > 2 || ids.size !== shares.length) throw new Error("a deployment has one or two different versions");
  if (!inRange || Math.abs(total - 100) > 1e-6) throw new Error("the shares of a deployment must add up to 100");
}

export async function readDeployment(api: Api, script: string): Promise<Deployment> {
  return latestDeployment(await api.repeat("GET", `${script}/deployments`, "read deployments"));
}

// A version at 0% has to be there too: without it, overrides are ignored.
function sameShares(a: readonly Share[], b: readonly Share[]): boolean {
  return a.length === b.length
    && a.every((one) => b.some((two) => two.versionId === one.versionId && Math.abs(two.percentage - one.percentage) < 0.005));
}

function describe(shares: readonly Share[]): string {
  return shares.map(({ versionId, percentage }) => `${versionId.slice(0, 8)} at ${percentage}%`).join(" and ");
}

async function post(ctx: DeployContext, { shares, message }: DeployRequest, force: boolean): Promise<Sent> {
  try {
    const result = await ctx.api.send("POST", `${ctx.script}/deployments${force ? "?force=true" : ""}`, "deploy", {
      strategy: "percentage",
      versions: shares.map(({ versionId, percentage }) => ({ version_id: versionId, percentage })),
      annotations: { "workers/message": message.slice(0, MAX_MESSAGE_CHARS) },
      code_update_strategy: CODE_UPDATE,
    });
    return { id: isRecord(result) && typeof result.id === "string" ? result.id : null };
  } catch (error) {
    if (error instanceof ApiError) return { error };
    throw error;
  }
}

function judge(now: Deployment, shares: readonly Share[], before: Deployment | null, id: string | null): Seen {
  const isNew = now.id === id || now.id !== before?.id;
  if (!isNew) return "not yet";
  if (sameShares(now.shares, shares)) return "ours";
  // Without `before` this may just be the old deployment.
  return before && now.id !== id ? "someone else's" : "not yet";
}

async function look(ctx: DeployContext, shares: readonly Share[], before: Deployment | null, id: string | null, polls: number): Promise<Seen> {
  let seen: Seen = "not yet";
  for (let poll = 1; poll <= polls; poll += 1) {
    try {
      // One attempt each: the polling is the retry.
      const now = latestDeployment(await ctx.api.send("GET", `${ctx.script}/deployments`, "read deployments"));
      seen = judge(now, shares, before, id);
    } catch {
      seen = "not yet";
    }
    if (seen === "ours") return seen;
    if (poll < polls) await ctx.sleep(POLL_MS);
  }
  return seen;
}

export async function createDeployment(ctx: DeployContext, request: DeployRequest): Promise<void> {
  const { shares, mayForce } = request;
  checkShares(shares);
  // Knowing the deployment from before tells a new one from an old one that
  // looks the same. If it can't be read, still try: this may be a rollback.
  const before = await readDeployment(ctx.api, ctx.script).catch(() => null);
  let force = false;
  for (let attempt = 1; ; attempt += 1) {
    const sent = await post(ctx, request, force);
    const failed = "error" in sent ? sent.error : null;
    const seen = await look(ctx, shares, before, "id" in sent ? sent.id : null, failed ? POLLS_AFTER_FAILURE : POLLS_AFTER_SUCCESS);
    if (seen === "ours") {
      if (failed) ctx.note(`the deploy call failed but it did take effect: ${failed.message}`);
      return;
    }
    // Trying again would push away what somebody else just put live.
    if (seen === "someone else's") throw new Error("someone else deployed at the same moment; not trying again");
    if (!failed) throw new Error(`Cloudflare accepted the deployment (${describe(shares)}) but it can't be read back`);
    if (failed.codes.includes(SECRET_CHANGED) && mayForce && !force) {
      ctx.note("a secret changed since that version was made; it goes back to its own, older values");
      force = true;
      continue;
    }
    if (!failed.retryable || attempt >= POST_ATTEMPTS) throw failed;
    await ctx.sleep(backoff(attempt, failed));
  }
}
