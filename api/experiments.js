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

// A/B experiments (the rules are in api/core/experiments.js).
//
//   GET  /api/experiments            the member's groups, or the visitor's
//   POST /api/experiments/<id>/seen  the member saw their group
//   POST /api/experiments/<id>/vote  { vote: "up" | "down" }
//   GET  /api/admin/experiments      the owner's list, with results
//   PUT  /api/admin/experiments/<id> { on?, share?, restart? }
//
// Experiments are blind: members only get a group letter, never what it means.
// Only the owner sees results, and only as totals. Once a run has started its
// split is locked; a restart begins a new run with new groups.
import { assertNotBanned, readSession, requestIpHash, requireAdmin, requireUser } from "./core/auth.js";
import { isoTime, nowSeconds } from "./core/db.js";
import { MIN_EXPOSED_PER_ARM, results } from "./core/experiment-results.js";
import {
  ARMS, BUCKETS, VOTES, armFor, armsForUser, armsForVisitor, clearRunMarkers, experimentById, experimentsFor, experimentsLive, readState,
  recordExposure, recordVote, splitsVisitors, writeState,
} from "./core/experiments.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { startWith } from "./core/writers.js";

const startOwnerWrite = startWith(requireAdmin);

function knownExperiment(env, id) {
  const experiment = /^[a-z0-9-]{1,40}$/.test(id) ? experimentById(env, id) : null;
  if (!experiment) throw new HttpError(404, "couldn't find that experiment.");
  return experiment;
}

// ---- members ---------------------------------------------------------------

async function myArms(request, env) {
  const session = await readSession(request, env);
  const userId = session?.user?.id;
  return json({ arms: userId ? await armsForUser(env, userId) : await armsForVisitor(env, await requestIpHash(request, env)) });
}

async function myRun(env, experiment, userId) {
  const state = await readState(env, experiment.id);
  if (!experimentsLive(env) || !experiment.ready || splitsVisitors(experiment) || !state.on) throw new HttpError(409, "that's not running right now.");
  return { state, arm: await armFor(experiment.id, state, userId) };
}

async function seen(request, env, ctx, id) {
  const experiment = knownExperiment(env, id);
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", "experiment-seen:" + user.id);
  const { state, arm } = await myRun(env, experiment, user.id);
  return json({ ok: true, counted: await recordExposure(env, experiment.id, state, user.id, arm) });
}

async function vote(request, env, ctx, id) {
  const experiment = knownExperiment(env, id);
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", "experiment-vote:" + user.id);
  const choice = (await readJson(request))?.vote;
  if (!VOTES.includes(choice)) throw new HttpError(400, "pick thumbs up or thumbs down.");
  const { state, arm } = await myRun(env, experiment, user.id);
  return json({ ok: true, counted: await recordVote(env, experiment.id, state, user.id, arm, choice) });
}

// ---- the owner ---------------------------------------------------------------

async function describe(env, { id, labelKey, descriptionKey, ready }) {
  const state = await readState(env, id);
  return {
    id, labelKey, descriptionKey, ready, on: state.on, share: state.share,
    startedAt: isoTime(state.started),
    results: await results(env, id, state),
  };
}

async function list(request, env) {
  await requireAdmin(request, env, false);
  const experiments = [];
  for (const experiment of experimentsFor(env)) experiments.push(await describe(env, experiment));
  return json({ live: experimentsLive(env), arms: ARMS, minExposed: MIN_EXPOSED_PER_ARM, experiments });
}

function assertChange({ on, share, restart }, experiment, state) {
  if (share !== undefined && !(Number.isInteger(share) && share >= 0 && share <= BUCKETS)) {
    throw new HttpError(400, `pick a share from 0 to ${BUCKETS}.`);
  }
  if (share !== undefined && share !== state.share && state.started !== null && restart !== true) {
    throw new HttpError(409, "the split is locked while a run is going. start over to change it.");
  }
  if (on !== undefined && typeof on !== "boolean") throw new HttpError(400, "on has to be true or false.");
  if (on && !experiment.ready) throw new HttpError(409, "this one isn't ready to run yet.");
}

async function update(request, env, ctx, id) {
  const experiment = knownExperiment(env, id);
  await startOwnerWrite(request, env, "experiments:");
  const change = (await readJson(request)) ?? {};
  const state = await readState(env, experiment.id);
  assertChange(change, experiment, state);
  const next = { ...state, on: change.on ?? state.on, share: change.share ?? state.share };
  // A run starts when it is first switched on. Off and on again picks the same
  // run up; a restart while it's off leaves the start to the next switch-on.
  const isNewRun = change.restart === true || (next.on && state.started === null);
  if (isNewRun) await clearRunMarkers(env, experiment.id);
  await writeState(env, experiment.id, isNewRun ? { ...next, started: next.on ? nowSeconds() : null } : next);
  return json({ experiment: await describe(env, experiment) });
}

export const handleExperimentRoutes = routesFrom([
  { path: /^\/api\/experiments$/, GET: myArms, strict: true },
  { path: /^\/api\/experiments\/([^/]+)\/seen$/, POST: seen, strict: true },
  { path: /^\/api\/experiments\/([^/]+)\/vote$/, POST: vote, strict: true },
  { path: /^\/api\/admin\/experiments$/, GET: list, strict: true },
  { path: /^\/api\/admin\/experiments\/([^/]+)$/, PUT: update, strict: true },
]);
