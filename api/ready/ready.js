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

// The Worker's side of the ready-made files (hub.js is the other side): telling
// the publisher that something was written, and the every-minute check that a
// removal really went through (docs/ready-pages.md).
//
// All of it is off until READY, FILES_ACCOUNT_ID, FILES_SCRIPT and the secret
// FILES_TOKEN are there. A self-hosted forum has a folder instead of the last
// three (READY_TARGET, deploy/host/) and switches it on with READY_PAGES=on.
import { db, nowSeconds } from "../core/db.js";
import { cloudflareTarget } from "./cloudflare-target.js";

// Something hidden has to be gone from every copy within 60 seconds. Past
// this, everything goes: the forum's own Worker then answers every address.
export const TOO_LATE_SECONDS = 40;
const ASK_TIMEOUT_MS = 10_000;
const LOOK = "https://ready.internal/look";

export const isReadyOn = (env) => Boolean(env.READY && (env.READY_TARGET ? env.READY_PAGES === "on" : env.FILES_ACCOUNT_ID && env.FILES_SCRIPT && env.FILES_TOKEN));

// A removal waits for the upload that's running, so none may take long. What
// didn't fit goes up with the next one.
const UPLOAD_LIMIT_MS = 25_000;

export function readyTarget(env) {
  if (env.READY_TARGET) return env.READY_TARGET;
  const place = cloudflareTarget({ accountId: env.FILES_ACCOUNT_ID, scriptName: env.FILES_SCRIPT, token: env.FILES_TOKEN });
  return { publish: (files, readBody, options) => place.publish(files, readBody, { ...options, timeLimitMs: UPLOAD_LIMIT_MS }) };
}

const askPublisher = (env) => env.READY.getByName("publisher").fetch(LOOK, { method: "POST", signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });

async function whatIsDone(env) {
  try {
    const answer = await askPublisher(env);
    if (answer.ok) return await answer.json();
  } catch (error) {
    console.error("ready pages: the publisher doesn't answer:", error instanceof Error ? error.message : "unknown");
  }
  return null;
}

/**
 * After a write and every minute: makes sure the publisher looks. When it
 * can't be reached, or a change that could hide something has waited too long,
 * this takes every file away without it.
 */
export async function checkReady(env, { target = readyTarget, isWrite = false } = {}) {
  if (!isReadyOn(env)) return;
  const done = await whatIsDone(env);
  // It answered, so it's looking right now. The minute check sees to the rest.
  if (done && isWrite) return;
  const { since } = await db(env).prepare(
    `SELECT MIN(at) AS since FROM page_changes WHERE kind NOT IN ('fresh', 'presence')
     AND id > MAX(?, COALESCE((SELECT MAX(id) FROM page_changes WHERE kind = 'lost'), 0))`,
  ).bind(done?.seen ?? 0).first();
  if (since === null || (done && nowSeconds() - Number(since) <= TOO_LATE_SECONDS)) return;
  // The publisher doesn't know these kinds of change, so it starts from
  // nothing. "losing" stops an upload of its that's still on the way.
  const note = (kind) => db(env).prepare("INSERT INTO page_changes (kind, bumps, at) VALUES (?, 0, ?)").bind(kind, nowSeconds()).run();
  await note("losing");
  await target(env).publish(new Map(), async () => null);
  await note("lost");
}

/** After a write: a promise that never rejects, or null when there are no ready files. */
export function pokeReady(env) {
  if (!isReadyOn(env)) return null;
  return checkReady(env, { isWrite: true }).catch((error) => console.error("ready pages: couldn't take the files away:", error instanceof Error ? error.message : "unknown"));
}
