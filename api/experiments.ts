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

// A/B experiment routes (api/core/experiments.ts has the rules).
//   GET  /api/experiments               the signed-in member's arms; {} for guests
//   POST /api/experiments/:id/seen      the member saw their group (exposure), once per run
//   POST /api/experiments/:id/vote      {vote: "up"|"down"}, once per run
//   GET  /api/admin/experiments         owner: every experiment, state, results
//   PUT  /api/admin/experiments/:id     owner: {on?, share?, restart?}
// Results are owner-only and aggregate-only (no per-account export). Once a
// run has started its split is locked: pause/resume keep it, and only
// "restart" (a fresh run, fresh groups) may change it.
// Experiments are blind: member-facing answers carry only opaque arm letters,
// never a set name, and the vote is the same question in every arm.
import { assertNotBanned, readSession, requireAdmin, requireUser } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import {
  ARMS, BUCKETS, VOTES, armFor, armsForUser, clearRunMarkers, experimentById,
  experimentsFor, experimentsLive, readState, recordExposure, recordVote, writeState,
  type ExperimentEntry, type Vote,
} from "./core/experiments.ts";
import { MIN_EXPOSED_PER_ARM, results } from "./core/experiment-results.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";

const ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const NO_STORE = { "Cache-Control": "no-store" };

const isVote = (value: unknown): value is Vote => typeof value === "string" && VOTES.includes(value as Vote);

function knownExperiment(env: Env, id: string): ExperimentEntry {
  const experiment = ID_PATTERN.test(id) ? experimentById(env, id) : null;
  if (!experiment) throw new HttpError(404, "couldn't find that experiment.");
  return experiment;
}

async function myArms(request: Request, env: Env) {
  const session = await readSession(request, env);
  const userId = session?.user?.id ?? null;
  return json({ arms: await armsForUser(env, userId) }, 200, NO_STORE);
}

// The experiment must be running here for a member to see it or vote on it.
async function runningState(env: Env, experiment: ExperimentEntry) {
  const state = await readState(env, experiment.id);
  if (!experimentsLive(env) || !experiment.ready || !state.on) throw new HttpError(409, "that's not running right now.");
  return state;
}

async function seen(request: Request, env: Env, experiment: ExperimentEntry): Promise<Response> {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", "experiment-seen:" + session.user.id);
  const state = await runningState(env, experiment);
  const arm = await armFor(experiment.id, state, session.user.id);
  const counted = await recordExposure(env, experiment.id, state, session.user.id, arm);
  return json({ ok: true, counted });
}

async function vote(request: Request, env: Env, experiment: ExperimentEntry): Promise<Response> {
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "experiment-vote:" + session.user.id);
  const body = await readJson(request);
  const choice = body && typeof body === "object" ? body.vote : undefined;
  if (!isVote(choice)) throw new HttpError(400, "pick thumbs up or thumbs down.");
  const state = await runningState(env, experiment);
  const arm = await armFor(experiment.id, state, session.user.id);
  const counted = await recordVote(env, experiment.id, state, session.user.id, arm, choice);
  return json({ ok: true, counted });
}

async function describe(env: Env, experiment: ExperimentEntry) {
  const state = await readState(env, experiment.id);
  return {
    id: experiment.id,
    labelKey: experiment.labelKey,
    descriptionKey: experiment.descriptionKey,
    ready: experiment.ready,
    on: state.on,
    share: state.share,
    startedAt: state.started === null ? null : new Date(state.started * 1000).toISOString(),
    results: await results(env, experiment.id, state),
  };
}

async function listExperiments(request: Request, env: Env) {
  await requireAdmin(request, env, false);
  const experiments = [];
  for (const experiment of experimentsFor(env)) experiments.push(await describe(env, experiment));
  return json({ live: experimentsLive(env), arms: ARMS, minExposed: MIN_EXPOSED_PER_ARM, experiments }, 200, NO_STORE);
}

async function updateExperiment(request: Request, env: Env, experiment: ExperimentEntry): Promise<Response> {
  const session = await requireAdmin(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "experiments:" + session.user.id);
  const body = await readJson(request);
  const fields = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const state = await readState(env, experiment.id);
  const next = { ...state };
  const share = fields.share;
  if (share !== undefined) {
    if (typeof share !== "number" || !Number.isInteger(share) || share < 0 || share > BUCKETS) {
      throw new HttpError(400, `pick a share from 0 to ${BUCKETS}.`);
    }
    next.share = share;
  }
  const restart = fields.restart === true;
  if (next.share !== state.share && state.started !== null && !restart) {
    throw new HttpError(409, "the split is locked while a run is going. start over to change it.");
  }
  if (fields.on !== undefined) {
    if (typeof fields.on !== "boolean") throw new HttpError(400, "on has to be true or false.");
    if (fields.on && !experiment.ready) throw new HttpError(409, "this one isn't ready to run yet.");
    next.on = fields.on;
  }
  // A run starts when it is first switched on, or on restart. Turning it off
  // keeps the start, so switching back on picks the same groups up again.
  // Restarting while off clears the run; the next switch-on starts a new one.
  if (restart || (next.on && state.started === null)) {
    next.started = next.on ? nowSeconds() : null;
    await clearRunMarkers(env, experiment.id);
  }
  await writeState(env, experiment.id, next);
  return json({ experiment: await describe(env, experiment) });
}

export async function handleExperimentRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/experiments") {
    if (method === "GET") return myArms(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  if (path === "/api/admin/experiments") {
    if (method === "GET") return listExperiments(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  const memberMatch = path.match(/^\/api\/experiments\/([^/]+)\/(vote|seen)$/);
  if (memberMatch) {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    const experiment = knownExperiment(env, memberMatch[1] ?? "");
    return memberMatch[2] === "vote" ? vote(request, env, experiment) : seen(request, env, experiment);
  }
  const adminMatch = path.match(/^\/api\/admin\/experiments\/([^/]+)$/);
  if (!adminMatch) return null;
  if (method === "PUT") return updateExperiment(request, env, knownExperiment(env, adminMatch[1] ?? ""));
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
