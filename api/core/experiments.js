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

// A/B experiments, release only. Each experiment splits signed-in members
// into arm "a" (the forum as it is) and arm "b" (the change being tried).
//
// Privacy: nothing is stored per member. A member's arm comes from a hash of
// (experiment id, start time, user id) every time, so it stays put while the
// experiment runs and reshuffles on a restart. An experiment that splits
// visitors uses their hashed network instead, which isn't stored either. A vote
// goes into a per-arm count; the "already voted" marker is an HMAC of the user
// id under PASSWORD_PEPPER and holds no vote. The "saw it" marker holds only
// the arm and the first time. In every other experiment guests get arm "a".
//
// The id is part of the hash, so overlapping experiments split members
// independently of each other.
//
// Live only on release: EXPERIMENTS=on|off forces it; otherwise experiments
// run only when SITE_ORIGIN is the production origin.
import { db, nowSeconds, saveSettingRow, wroteRow } from "./db.js";
import { hex } from "./crypto.js";

export const PRODUCTION_ORIGIN = "https://wempos-forum.com";
export const EXPERIMENT_PREFIX = "experiment.";
export const EXPERIMENT_TALLY_PREFIX = "experiment_tally.";
export const EXPERIMENT_VOTED_PREFIX = "experiment_voted.";
export const EXPERIMENT_SEEN_PREFIX = "experiment_seen.";
export const ARM_A = "a";
export const ARM_B = "b";
export const ARMS = Object.freeze([ARM_A, ARM_B]);
export const VOTES = Object.freeze(["up", "down"]);
export const BUCKETS = 100;
export const DEFAULT_SHARE = 50;

const encoder = new TextEncoder();

/**
 * One registry entry. ready: the change exists and can be served; an entry
 * that isn't ready can't be switched on. splits: "visitors" for a change that
 * is about people without an account; members are never in one of those.
 * @param {{ id: string, ready?: boolean, splits?: "visitors", [field: string]: unknown }} fields
 */
export const experimentEntry = (fields) => Object.freeze({ ready: false, ...fields });

/** While the forum is invite-only, group B can sign up without a code (api/session.js). */
export const OPEN_SIGNUPS = "open-signups";
export const splitsVisitors = (experiment) => experiment.splits === "visitors";

// Adding one: experimentEntry({ id, labelKey, descriptionKey, ready: true })
// plus the two locale keys.
export const EXPERIMENTS = Object.freeze([
  experimentEntry({
    id: OPEN_SIGNUPS, labelKey: "experiments.openSignups", descriptionKey: "experiments.openSignupsAbout", splits: "visitors", ready: true,
  }),
]);

// Tests hand in their own registry through env.__experimentRegistry.
export const experimentsFor = (env) =>
  (Array.isArray(env?.__experimentRegistry) ? env.__experimentRegistry : EXPERIMENTS);

export const experimentById = (env, id) =>
  experimentsFor(env).find((experiment) => experiment.id === id) || null;

/** @returns {boolean} */
export function experimentsLive(env) {
  const forced = String(env?.EXPERIMENTS ?? "").trim().toLowerCase();
  if (forced === "on") return true;
  if (forced === "off") return false;
  return String(env?.SITE_ORIGIN ?? "").replace(/\/+$/, "") === PRODUCTION_ORIGIN;
}

// A missing or broken row reads as null, so the defaults apply.
function parseRow(row) {
  if (!row) return null;
  try {
    const data = JSON.parse(String(row.value));
    return data && typeof data === "object" ? data : null;
  } catch {
    return null;
  }
}

const clampShare = (value) => Math.min(BUCKETS, Math.max(0, Math.trunc(Number(value) || 0)));

async function readRow(env, key) {
  return db(env).prepare("SELECT value FROM site_settings WHERE key = ?").bind(key).first();
}

/** @returns {Promise<{ on: boolean, share: number, started: number | null }>} */
export async function readState(env, id) {
  const data = parseRow(await readRow(env, EXPERIMENT_PREFIX + id)) || {};
  return {
    on: data.on === true,
    share: data.share === undefined ? DEFAULT_SHARE : clampShare(data.share),
    started: Number.isInteger(data.started) ? data.started : null,
  };
}

export async function writeState(env, id, state) {
  const value = JSON.stringify({ on: state.on, share: clampShare(state.share), started: state.started });
  await saveSettingRow(db(env), EXPERIMENT_PREFIX + id, value, nowSeconds()).run();
}

/** bucketFor(id, started, who) -> 0..99, the same every time. who: a user id, or a visitor's hashed network. */
export async function bucketFor(id, started, who) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`${id}:${started}:${who}`));
  return new DataView(digest).getUint32(0) % BUCKETS;
}

const validUserId = (userId) => Number.isInteger(Number(userId)) && Number(userId) > 0;

export async function armFor(id, state, userId) {
  if (!state.on || state.started === null || !validUserId(userId)) return ARM_A;
  return (await bucketFor(id, state.started, Number(userId))) < state.share ? ARM_B : ARM_A;
}

/** The run and a visitor's group in it, or null while it isn't running. */
export async function visitorRun(env, id, networkHash) {
  const experiment = experimentById(env, id);
  if (!experimentsLive(env) || !experiment?.ready || !splitsVisitors(experiment)) return null;
  const state = await readState(env, id);
  if (!state.on || state.started === null) return null;
  return { state, arm: (await bucketFor(id, state.started, networkHash)) < state.share ? ARM_B : ARM_A };
}

/** The same map as armsForUser, for somebody without an account. */
export async function armsForVisitor(env, networkHash) {
  const arms = {};
  for (const { id } of experimentsFor(env).filter(splitsVisitors)) {
    const run = await visitorRun(env, id, networkHash);
    if (run) arms[id] = run.arm;
  }
  return arms;
}

/** { [id]: "a" | "b" } for every running, ready experiment on members; {} off release or for guests. */
export async function armsForUser(env, userId) {
  if (!experimentsLive(env) || !userId) return {};
  const arms = {};
  for (const experiment of experimentsFor(env)) {
    if (splitsVisitors(experiment)) continue;
    const state = await readState(env, experiment.id);
    if (state.on && experiment.ready) arms[experiment.id] = await armFor(experiment.id, state, userId);
  }
  return arms;
}

/**
 * runMarkerKeyer(env, kind, id, started) -> (userId) => site_settings key.
 * kind is "vote" or "seen". The HMAC key is imported once per keyer.
 */
export async function runMarkerKeyer(env, kind, id, started) {
  const pepper = String(env?.PASSWORD_PEPPER ?? "");
  if (!pepper) throw new Error("PASSWORD_PEPPER missing: can't key experiment markers");
  const prefix = (kind === "seen" ? EXPERIMENT_SEEN_PREFIX : EXPERIMENT_VOTED_PREFIX) + id + ".";
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return async (userId) => {
    const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`experiment-${kind}:${id}:${started}:${userId}`));
    return prefix + hex(new Uint8Array(mac));
  };
}

const emptyTally = (started) => ({ started, a: { up: 0, down: 0 }, b: { up: 0, down: 0 } });

export async function readTally(env, id, started) {
  const data = parseRow(await readRow(env, EXPERIMENT_TALLY_PREFIX + id));
  return data && data.started === started ? data : emptyTally(started);
}

async function insertMarker(env, marker, value, at) {
  const inserted = await db(env).prepare(
    "INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
  ).bind(marker, value, at).run();
  return wroteRow(inserted);
}

/**
 * recordVote -> true when counted, false when this member already voted in
 * this run. The marker insert is the dedupe: it changes nothing the second time.
 */
export async function recordVote(env, id, state, userId, arm, vote) {
  if (!ARMS.includes(arm) || !VOTES.includes(vote)) throw new TypeError("bad arm or vote");
  const marker = await (await runMarkerKeyer(env, "vote", id, state.started))(userId);
  const now = nowSeconds();
  if (!(await insertMarker(env, marker, "1", now))) return false;
  const tally = await readTally(env, id, state.started);
  const next = { ...tally, [arm]: { ...tally[arm], [vote]: Number(tally[arm][vote]) + 1 } };
  const path = `$.${arm}.${vote}`;
  // One statement: a fresh run's first vote replaces the old run's tally,
  // later votes bump the counter in place, so parallel votes don't race.
  await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET updated_at = excluded.updated_at, value = CASE " +
      "WHEN json_extract(site_settings.value, '$.started') = ? " +
      "THEN json_set(site_settings.value, ?, json_extract(site_settings.value, ?) + 1) " +
      "ELSE excluded.value END",
  ).bind(EXPERIMENT_TALLY_PREFIX + id, JSON.stringify(next), now, state.started, path, path).run();
  return true;
}

/** recordExposure -> true the first time this member sees their arm in this run. */
export async function recordExposure(env, id, state, userId, arm) {
  const marker = await (await runMarkerKeyer(env, "seen", id, state.started))(userId);
  const at = nowSeconds();
  return insertMarker(env, marker, JSON.stringify({ arm, at }), at);
}

// Old run markers mean nothing after a restart; drop them so the table stays small.
export async function clearRunMarkers(env, id) {
  for (const base of [EXPERIMENT_VOTED_PREFIX, EXPERIMENT_SEEN_PREFIX]) {
    const prefix = base + id + ".";
    await db(env).prepare("DELETE FROM site_settings WHERE substr(key, 1, ?) = ?")
      .bind(prefix.length, prefix).run();
  }
}
