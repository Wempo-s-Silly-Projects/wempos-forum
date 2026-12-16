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

// A/B experiment routes (api/core/experiments.mjs has the rules).
//   GET  /api/experiments               the signed-in member's arms; {} for guests
//   POST /api/experiments/:id/vote      {vote: "up"|"down"}, once per run
//   GET  /api/admin/experiments         staff: every experiment, state, results
//   PUT  /api/admin/experiments/:id     owner: {on?, share?, restart?}
// Experiments are blind: member-facing answers carry only opaque arm letters,
// never a set name, and the vote is the same question in every arm.
import { assertNotBanned, readSession, requireAdmin, requireStaff, requireUser } from "./core/auth.mjs";
import { ERROR_CODES } from "./core/error-codes.mjs";
import {
  ARMS, BUCKETS, EXPERIMENTS, VOTES, armFor, armsForUser, clearVoteMarkers, experimentById,
  experimentsLive, readState, recordVote, results, writeState,
} from "./core/experiments.mjs";
import { HttpError, json, rateLimit, readJson } from "./core/http.mjs";
import { nowSeconds } from "./core/crypto.mjs";

const ID_PATTERN = /^[a-z0-9-]{1,40}$/;
const NO_STORE = { "Cache-Control": "no-store" };

function knownExperiment(id) {
  const experiment = ID_PATTERN.test(id) ? experimentById(id) : null;
  if (!experiment) throw new HttpError(404, "couldn't find that experiment.");
  return experiment;
}

async function myArms(request, env) {
  const session = await readSession(request, env);
  const userId = session?.user?.id ?? null;
  return json({ arms: await armsForUser(env, userId) }, 200, NO_STORE);
}

async function vote(request, env, experiment) {
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "experiment-vote:" + session.user.id);
  const body = await readJson(request);
  const choice = body && typeof body === "object" ? body.vote : undefined;
  if (!VOTES.includes(choice)) throw new HttpError(400, "pick thumbs up or thumbs down.");
  const state = await readState(env, experiment.id);
  if (!experimentsLive(env) || !experiment.ready || !state.on) throw new HttpError(409, "that's not running right now.");
  const arm = await armFor(experiment.id, state, session.user.id);
  const counted = await recordVote(env, experiment.id, state, session.user.id, arm, choice);
  return json({ ok: true, counted });
}

async function describe(env, experiment) {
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

async function listExperiments(request, env) {
  await requireStaff(request, env, false);
  const experiments = [];
  for (const experiment of EXPERIMENTS) experiments.push(await describe(env, experiment));
  return json({ live: experimentsLive(env), arms: ARMS, experiments }, 200, NO_STORE);
}

async function updateExperiment(request, env, experiment) {
  const session = await requireAdmin(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "experiments:" + session.user.id);
  const body = await readJson(request);
  const fields = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const state = await readState(env, experiment.id);
  const next = { ...state };
  if (fields.share !== undefined) {
    if (!Number.isInteger(fields.share) || fields.share < 0 || fields.share > BUCKETS) {
      throw new HttpError(400, `pick a share from 0 to ${BUCKETS}.`);
    }
    next.share = fields.share;
  }
  if (fields.on !== undefined) {
    if (typeof fields.on !== "boolean") throw new HttpError(400, "on has to be true or false.");
    if (fields.on && !experiment.ready) throw new HttpError(409, "this one isn't ready to run yet.");
    next.on = fields.on;
  }
  const restart = fields.restart === true;
  // A run starts when it is first switched on, or on restart. Turning it off
  // keeps the start, so switching back on picks the same groups up again.
  if (next.on && (state.started === null || restart)) {
    next.started = nowSeconds();
    await clearVoteMarkers(env, experiment.id);
  }
  await writeState(env, experiment.id, next);
  return json({ experiment: await describe(env, experiment) });
}

export async function handleExperimentRoutes(request, env, url, path, method) {
  if (path === "/api/experiments") {
    if (method === "GET") return myArms(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  if (path === "/api/admin/experiments") {
    if (method === "GET") return listExperiments(request, env);
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  const voteMatch = path.match(/^\/api\/experiments\/([^/]+)\/vote$/);
  if (voteMatch) {
    if (method === "POST") return vote(request, env, knownExperiment(voteMatch[1]));
    throw new HttpError(405, ERROR_CODES.method_not_supported);
  }
  const adminMatch = path.match(/^\/api\/admin\/experiments\/([^/]+)$/);
  if (!adminMatch) return null;
  if (method === "PUT") return updateExperiment(request, env, knownExperiment(adminMatch[1]));
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
