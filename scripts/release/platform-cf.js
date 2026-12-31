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

// Platform on Cloudflare. Reads and traffic changes go through the REST API;
// uploads, crons and routes through the repository's own wrangler.
//
// Build whatever the bundle needs first (the forum: scripts/build-anubis.js);
// upload() only bundles and uploads what is in `root`.
//
// Docs, read 2026-12-26:
// https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/
// https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/
// https://developers.cloudflare.com/workers/versions-and-deployments/deployment-management/
import { setTimeout as delay } from "node:timers/promises";
import { createApi } from "./cloudflare/api.js";
import { migrationBlock, readWorkerConfig, slotBlock, UNKNOWN_MIGRATION } from "./cloudflare/config.js";
import { createDeployment, readDeployment } from "./cloudflare/deploy.js";
import { examine } from "./cloudflare/doctor.js";
import { readErrorRate } from "./cloudflare/error-rate.js";
import { readHistory } from "./cloudflare/history.js";
import { runChild } from "./cloudflare/run.js";
import { createScrubber } from "./cloudflare/scrub.js";
import { appliedMigrationTag, requireVersionId, requireWorkerName, versionInfo } from "./cloudflare/shapes.js";
import { buildOnly, deployTriggers, uploadVersion } from "./cloudflare/wrangler.js";

const STAMP_VAR = "COMMIT_SHA";
const COMMIT = /^[0-9a-f]{7,40}$/;
const ACCOUNT_ID = /^[0-9a-f]{32}$/;

function contextFor(options) {
  if (!ACCOUNT_ID.test(options.accountId)) throw new Error("the Cloudflare account id is missing or malformed");
  const scrubber = createScrubber(options.processEnv ?? process.env);
  const sleep = options.sleep ?? (async (ms) => { await delay(ms); });
  const fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  const account = `/accounts/${options.accountId}`;
  return {
    options, scrubber, sleep, account,
    api: createApi({ token: options.token, fetch: fetcher, sleep, scrubber }),
    script: `${account}/workers/scripts/${requireWorkerName(options.worker)}`,
    now: options.now ?? Date.now,
    note: (text) => options.note?.(scrubber.clean(text)),
  };
}

function wranglerContext({ options, scrubber }) {
  return {
    root: options.root, accountId: options.accountId, env: options.env, token: options.token,
    run: options.run ?? runChild, scrubber, processEnv: options.processEnv ?? process.env,
  };
}

async function readVersion({ api, script }, versionId) {
  return versionInfo(await api.repeat("GET", `${script}/versions/${requireVersionId(versionId)}`, "read version"));
}

async function upload(ctx, request) {
  const stamp = request.vars[STAMP_VAR] ?? "";
  // An empty stamp is how seven bad deploys went out on 2026-11-17.
  if (!COMMIT.test(request.commit) || !COMMIT.test(stamp) || !request.commit.startsWith(stamp)) {
    throw new Error(`${STAMP_VAR} has to be the commit that is being uploaded`);
  }
  // Also checks that this environment really is this Worker.
  await readWorkerConfig(ctx.options.root, ctx.options.worker, ctx.options.env);
  const versionId = await uploadVersion(wranglerContext(ctx), request);
  // Waits until the version can be read, so the deployment after it can find it.
  const info = await readVersion(ctx, versionId);
  const wrong = Object.keys(request.vars).filter((name) => info.vars[name] !== request.vars[name]);
  if (wrong.length > 0) throw new Error(`the uploaded version doesn't have the right ${wrong.join(", ")}`);
  return versionId;
}

// Uploading a version leaves out crons, routes and the settings that belong
// to the whole Worker (logs, traces, tail consumers). wrangler syncs those
// settings when it deploys; the REST deployment in deploy.js does not.
async function applyTriggers(ctx) {
  const { settings } = await readWorkerConfig(ctx.options.root, ctx.options.worker, ctx.options.env);
  await deployTriggers(wranglerContext(ctx));
  if (Object.keys(settings).length === 0) return;
  await ctx.api.repeat("PATCH", `${ctx.script}/script-settings`, "sync Worker settings", settings);
}

async function blockedBy(ctx) {
  const config = await readWorkerConfig(ctx.options.root, ctx.options.worker, ctx.options.env);
  const scripts = await ctx.api.repeat("GET", `${ctx.account}/workers/scripts`, "list Workers");
  const { worker } = ctx.options;
  const applied = appliedMigrationTag(scripts, worker);
  const blocked = migrationBlock(config, applied);
  if (!blocked || blocked.includes(UNKNOWN_MIGRATION)) return blocked;
  try {
    return await slotBlock(ctx.api, ctx.account, worker, config, applied) ?? blocked;
  } catch (error) {
    // Cloudflare refuses the deploy by itself then; nobody gets a broken site.
    ctx.note(`couldn't count the account's Durable Objects: ${error instanceof Error ? error.message : "unknown error"}`);
    return blocked;
  }
}

async function errorRate(ctx, versionId, since) {
  const { accountId, worker } = ctx.options;
  const reading = await readErrorRate(ctx.api, {
    accountId, worker, versionId: requireVersionId(versionId), since, now: new Date(ctx.now()),
  });
  if ("rate" in reading) return reading.rate;
  ctx.note(reading.problem);
  return null;
}

export function cloudflarePlatform(options) {
  const ctx = contextFor(options);
  const uploaded = new Set();
  return {
    live: async () => (await readDeployment(ctx.api, ctx.script)).shares,
    version: (versionId) => readVersion(ctx, versionId),
    upload: async (request) => {
      const versionId = await upload(ctx, request);
      uploaded.add(versionId);
      return versionId;
    },
    deploy: async (shares, message) => {
      // Going back must work even when a secret changed meanwhile. A version
      // from this release never gets visitors that way.
      const mayForce = shares.every(({ versionId, percentage }) => percentage === 0 || !uploaded.has(versionId));
      await createDeployment(ctx, { shares, message, mayForce });
    },
    applyTriggers: () => applyTriggers(ctx),
    blockedBy: () => blockedBy(ctx),
    // A Worker name is a valid key in this header (RFC 8941) when it starts
    // with a letter, which the forum's and Accounts' do.
    overrideHeaders: (versionId) => ({
      "Cloudflare-Workers-Version-Overrides": `${options.worker}="${requireVersionId(versionId)}"`,
    }),
    errorRate: (versionId, since) => errorRate(ctx, versionId, since),
  };
}

// For a dry run: the bundle upload() would send, sent nowhere.
export async function practiseUpload(options, request) {
  await readWorkerConfig(options.root, options.worker, options.env);
  return await buildOnly(wranglerContext({ options, scrubber: createScrubber(options.processEnv ?? process.env) }), request);
}

// Read-only checks of what this token can do. A missing permission is a
// result here, not an exception.
export async function doctor(options) {
  const ctx = contextFor(options);
  return await examine({
    api: ctx.api, account: ctx.account, script: ctx.script, accountId: options.accountId, worker: options.worker,
    root: options.root, env: options.env, now: ctx.now, clean: ctx.scrubber.clean,
  });
}

// Read-only: the versions that had every visitor, newest first.
export async function history(options, wanted = {}) {
  const { api, account, script } = contextFor(options);
  return await readHistory({ api, account, script, worker: options.worker }, wanted);
}
