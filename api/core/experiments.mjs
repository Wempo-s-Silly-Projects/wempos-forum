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

// A/B experiments (owner ask 2026-12-16: "we should start having A/B
// experiments! (only on release though)"). One frozen registry of
// experiments; each splits signed-in members into arm "a" (today's forum)
// and arm "b" (the change being tried).
//
// Privacy: nothing is stored per member. A member's arm is worked out every
// time from a hash of (experiment id, start time, user id), so it is sticky
// for as long as the experiment runs and reshuffles when it is restarted.
// Results are counts only. A vote is added to a per-arm tally; the "already
// voted" marker is an HMAC of the user id under PASSWORD_PEPPER and holds no
// vote, so no one can read back who voted what. Guests always get arm "a".
//
// Live only on release: EXPERIMENTS=on|off forces it; unset, experiments run
// only when SITE_ORIGIN is the production origin. On beta every member gets
// arm "a" and the desk says why.
import { nowSeconds, hex } from "./crypto.mjs";

export const PRODUCTION_ORIGIN = "https://wempos-forum.com";
export const EXPERIMENT_PREFIX = "experiment.";
export const EXPERIMENT_TALLY_PREFIX = "experiment_tally.";
export const EXPERIMENT_VOTED_PREFIX = "experiment_voted.";
export const ARM_A = "a";
export const ARM_B = "b";
export const ARMS = Object.freeze([ARM_A, ARM_B]);
export const VOTES = Object.freeze(["up", "down"]);
export const BUCKETS = 100;
export const DEFAULT_SHARE = 50;
// Results read at most this many active members per kind of activity.
export const RESULTS_MEMBER_CAP = 5000;

const entry = (fields) => Object.freeze({ ready: false, ...fields });

// ready: the change exists and can be served. An experiment that is not
// ready can't be switched on.
export const EXPERIMENTS = Object.freeze([
  entry({
    id: "flatmoji-v2",
    labelKey: "experiments.flatmojiV2.label",
    descriptionKey: "experiments.flatmojiV2.description",
  }),
]);

export const experimentById = (id) => EXPERIMENTS.find((experiment) => experiment.id === id) || null;

export function experimentsLive(env) {
  const forced = String(env?.EXPERIMENTS ?? "").trim().toLowerCase();
  if (forced === "on") return true;
  if (forced === "off") return false;
  return String(env?.SITE_ORIGIN ?? "").replace(/\/+$/, "") === PRODUCTION_ORIGIN;
}

// A missing or broken row reads as null (the defaults apply).
function parseRow(row) {
  if (!row) return null;
  try {
    const data = JSON.parse(row.value);
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

const clampShare = (value) => Math.min(BUCKETS, Math.max(0, Math.trunc(Number(value) || 0)));

// readState(env, id) -> { on, share, started } (off with the default share
// when the owner never touched it).
export async function readState(env, id) {
  const row = await env.FORUM_DB.prepare("SELECT value FROM site_settings WHERE key = ?")
    .bind(EXPERIMENT_PREFIX + id).first();
  const data = parseRow(row) || {};
  return {
    on: data.on === true,
    share: data.share === undefined ? DEFAULT_SHARE : clampShare(data.share),
    started: Number.isInteger(data.started) ? data.started : null,
  };
}

export async function writeState(env, id, state) {
  const value = JSON.stringify({ on: state.on, share: clampShare(state.share), started: state.started });
  await env.FORUM_DB.prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(EXPERIMENT_PREFIX + id, value, nowSeconds()).run();
}

// bucketFor(id, started, userId) -> 0..99, the same every time.
export async function bucketFor(id, started, userId) {
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(`${id}:${started}:${userId}`)));
  return new DataView(digest.buffer).getUint32(0) % BUCKETS;
}

export async function armFor(id, state, userId) {
  if (!state.on || state.started === null || !Number.isInteger(Number(userId)) || Number(userId) <= 0) return ARM_A;
  return (await bucketFor(id, state.started, Number(userId))) < state.share ? ARM_B : ARM_A;
}

// armsForUser(env, userId) -> { [id]: "a" | "b" } for every running
// experiment; empty when experiments are not live here or for guests.
export async function armsForUser(env, userId) {
  if (!experimentsLive(env) || !userId) return {};
  const arms = {};
  for (const experiment of EXPERIMENTS) {
    const state = await readState(env, experiment.id);
    if (state.on && experiment.ready) arms[experiment.id] = await armFor(experiment.id, state, userId);
  }
  return arms;
}

async function voterKey(env, id, started, userId) {
  const pepper = String(env?.PASSWORD_PEPPER ?? "");
  if (!pepper) throw new Error("PASSWORD_PEPPER missing: can't record experiment votes");
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`experiment-vote:${id}:${started}:${userId}`));
  return EXPERIMENT_VOTED_PREFIX + id + "." + hex(new Uint8Array(mac));
}

const emptyTally = (started) => ({ started, a: { up: 0, down: 0 }, b: { up: 0, down: 0 } });

export async function readTally(env, id, started) {
  const row = await env.FORUM_DB.prepare("SELECT value FROM site_settings WHERE key = ?")
    .bind(EXPERIMENT_TALLY_PREFIX + id).first();
  const data = parseRow(row);
  return data && data.started === started ? data : emptyTally(started);
}

// recordVote -> true when counted, false when this member already voted in
// this run. The marker insert is the dedupe: it fails on a second vote.
export async function recordVote(env, id, state, userId, arm, vote) {
  const marker = await voterKey(env, id, state.started, userId);
  const now = nowSeconds();
  const inserted = await env.FORUM_DB.prepare(
    "INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, '1', ?)",
  ).bind(marker, now).run();
  if (Number(inserted.meta?.changes) !== 1) return false;
  const tally = await readTally(env, id, state.started);
  const next = { ...tally, [arm]: { ...tally[arm], [vote]: Number(tally[arm][vote]) + 1 } };
  // One statement: a fresh run's first vote replaces the old run's tally;
  // later votes bump the counter in place, so parallel votes don't race.
  await env.FORUM_DB.prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET updated_at = excluded.updated_at, value = CASE " +
      "WHEN json_extract(site_settings.value, '$.started') = ? " +
      "THEN json_set(site_settings.value, ?, json_extract(site_settings.value, ?) + 1) " +
      "ELSE excluded.value END",
  ).bind(EXPERIMENT_TALLY_PREFIX + id, JSON.stringify(next), now, state.started, `$.${arm}.${vote}`, `$.${arm}.${vote}`).run();
  return true;
}

// Old run markers are useless after a restart; drop them so the table stays small.
export async function clearVoteMarkers(env, id) {
  const prefix = EXPERIMENT_VOTED_PREFIX + id + ".";
  await env.FORUM_DB.prepare("DELETE FROM site_settings WHERE substr(key, 1, ?) = ?").bind(prefix.length, prefix).run();
}

// results(env, id, state) -> per-arm activity since the run started:
// members who posted, replied or reacted, and how much. Counts only.
export async function results(env, id, state) {
  const arms = { a: { members: 0, posts: 0, replies: 0, reactions: 0 }, b: { members: 0, posts: 0, replies: 0, reactions: 0 } };
  if (state.started === null) return { arms, votes: emptyTally(null), capped: false };
  const [posts, reactions] = await Promise.all([
    env.FORUM_DB.prepare(
      "SELECT author_id AS id, SUM(parent_id IS NULL) AS posts, SUM(parent_id IS NOT NULL) AS replies " +
        "FROM posts WHERE created_at >= ? GROUP BY author_id LIMIT " + RESULTS_MEMBER_CAP,
    ).bind(state.started).all(),
    env.FORUM_DB.prepare(
      "SELECT user_id AS id, COUNT(*) AS reactions FROM reactions WHERE created_at >= ? GROUP BY user_id LIMIT " + RESULTS_MEMBER_CAP,
    ).bind(state.started).all(),
  ]);
  const postRows = posts.results || [];
  const reactionRows = reactions.results || [];
  const seen = new Map();
  const armOf = async (userId) => {
    if (!seen.has(userId)) {
      const arm = await armFor(id, { ...state, on: true }, userId);
      seen.set(userId, arm);
      arms[arm].members += 1;
    }
    return seen.get(userId);
  };
  for (const row of postRows) {
    const arm = arms[await armOf(Number(row.id))];
    arm.posts += Number(row.posts) || 0;
    arm.replies += Number(row.replies) || 0;
  }
  for (const row of reactionRows) arms[await armOf(Number(row.id))].reactions += Number(row.reactions) || 0;
  const capped = postRows.length >= RESULTS_MEMBER_CAP || reactionRows.length >= RESULTS_MEMBER_CAP;
  return { arms, votes: await readTally(env, id, state.started), capped };
}
