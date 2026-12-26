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
// Results are counts only (api/core/experiment-results.ts). A vote is added
// to a per-arm tally; the "already voted" marker is an HMAC of the user id
// under PASSWORD_PEPPER and holds no vote, so no one can read back who voted
// what. The "saw it" marker (exposure) uses the same kind of HMAC and holds
// only the group letter and the first time. Guests always get arm "a".
//
// Overlapping experiments: the experiment id is part of the hash, so each
// experiment splits members independently of every other one.
//
// Live only on release: EXPERIMENTS=on|off forces it; unset, experiments run
// only when SITE_ORIGIN is the production origin. On beta every member gets
// arm "a" and the desk says why.
import { forumDb } from "./forum-db.ts";
import { nowSeconds, hex } from "./crypto.ts";
import { wroteRow } from "./write-result.ts";

export const PRODUCTION_ORIGIN = "https://wempos-forum.com";
export const EXPERIMENT_PREFIX = "experiment.";
export const EXPERIMENT_TALLY_PREFIX = "experiment_tally.";
export const EXPERIMENT_VOTED_PREFIX = "experiment_voted.";
export const EXPERIMENT_SEEN_PREFIX = "experiment_seen.";
export const ARM_A = "a";
export const ARM_B = "b";
export type Arm = typeof ARM_A | typeof ARM_B;
export type Vote = "up" | "down";
export const ARMS: readonly Arm[] = Object.freeze([ARM_A, ARM_B]);
export const VOTES: readonly Vote[] = Object.freeze(["up", "down"]);
export const BUCKETS = 100;
export const DEFAULT_SHARE = 50;

export interface ExperimentEntry {
  readonly id: string;
  readonly ready: boolean;
  readonly [field: string]: unknown;
}
export interface ExperimentState {
  readonly on: boolean;
  readonly share: number;
  readonly started: number | null;
}
type ArmTally = { up: number; down: number };
export type Tally = { started: number | null } & Record<Arm, ArmTally>;
// __experimentRegistry is a test hook (a stand-in registry).
export type ExperimentsEnv = {
  readonly __experimentRegistry?: unknown;
  readonly EXPERIMENTS?: unknown;
  readonly SITE_ORIGIN?: unknown;
  readonly PASSWORD_PEPPER?: unknown;
};
type ExperimentsDbEnv = Pick<Env, "FORUM_DB"> & ExperimentsEnv;

const entry = (fields: { readonly id: string; readonly ready?: boolean; readonly [field: string]: unknown }): ExperimentEntry =>
  Object.freeze({ ready: false, ...fields });

// ready: the change exists and can be served. An experiment that is not
// ready can't be switched on. Empty for now: Flatmoji v2 was scrapped
// (Wempo 2026-12-16 23:03, "scrap flatmoji", "twemoji is go").
// Adding one: entry({ id, labelKey, descriptionKey, ready: true }) plus the
// two locale keys; see docs/experiments.md.
export const EXPERIMENTS: readonly ExperimentEntry[] = Object.freeze([]);
export { entry as experimentEntry };

// experimentsFor(env) -> the registry. Tests hand in their own through
// env.__experimentRegistry; real deployments always get EXPERIMENTS.
export const experimentsFor = (env: ExperimentsEnv | null | undefined): readonly ExperimentEntry[] =>
  (Array.isArray(env?.__experimentRegistry) ? env.__experimentRegistry : EXPERIMENTS);

export const experimentById = (env: ExperimentsEnv | null | undefined, id: string): ExperimentEntry | null => experimentsFor(env).find((experiment) => experiment.id === id) || null;

export function experimentsLive(env: ExperimentsEnv | null | undefined): boolean {
  const forced = String(env?.EXPERIMENTS ?? "").trim().toLowerCase();
  if (forced === "on") return true;
  if (forced === "off") return false;
  return String(env?.SITE_ORIGIN ?? "").replace(/\/+$/, "") === PRODUCTION_ORIGIN;
}

// A missing or broken row reads as null (the defaults apply).
function parseRow(row: { readonly value?: unknown } | null): Record<string, unknown> | null {
  if (!row) return null;
  try {
    const data: unknown = JSON.parse(String(row.value));
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const clampShare = (value: unknown): number => Math.min(BUCKETS, Math.max(0, Math.trunc(Number(value) || 0)));

// readState(env, id) -> { on, share, started } (off with the default share
// when the owner never touched it).
export async function readState(env: Pick<Env, "FORUM_DB">, id: string): Promise<ExperimentState> {
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ?")
    .bind(EXPERIMENT_PREFIX + id).first();
  const data = parseRow(row) || {};
  return {
    on: data.on === true,
    share: data.share === undefined ? DEFAULT_SHARE : clampShare(data.share),
    started: typeof data.started === "number" && Number.isInteger(data.started) ? data.started : null,
  };
}

export async function writeState(
  env: Pick<Env, "FORUM_DB">, id: string, state: { readonly on: unknown; readonly share: unknown; readonly started: unknown },
): Promise<void> {
  const value = JSON.stringify({ on: state.on, share: clampShare(state.share), started: state.started });
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(EXPERIMENT_PREFIX + id, value, nowSeconds()).run();
}

// bucketFor(id, started, userId) -> 0..99, the same every time.
export async function bucketFor(id: string, started: number, userId: number): Promise<number> {
  const digest = new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(`${id}:${started}:${userId}`)));
  return new DataView(digest.buffer).getUint32(0) % BUCKETS;
}

export async function armFor(id: string, state: ExperimentState, userId: unknown): Promise<Arm> {
  if (!state.on || state.started === null || !Number.isInteger(Number(userId)) || Number(userId) <= 0) return ARM_A;
  return (await bucketFor(id, state.started, Number(userId))) < state.share ? ARM_B : ARM_A;
}

// armsForUser(env, userId) -> { [id]: "a" | "b" } for every running
// experiment; empty when experiments are not live here or for guests.
export async function armsForUser(env: ExperimentsDbEnv, userId: unknown): Promise<Record<string, Arm>> {
  if (!experimentsLive(env) || !userId) return {};
  const arms: Record<string, Arm> = {};
  for (const experiment of experimentsFor(env)) {
    const state = await readState(env, experiment.id);
    if (state.on && experiment.ready) arms[experiment.id] = await armFor(experiment.id, state, userId);
  }
  return arms;
}

// runMarkerKeyer(env, kind, id, started) -> (userId) => site_settings key.
// kind "vote" or "seen". The HMAC key is imported once per keyer.
export async function runMarkerKeyer(
  env: ExperimentsEnv | null | undefined, kind: string, id: string, started: number | null,
): Promise<(userId: unknown) => Promise<string>> {
  const pepper = String(env?.PASSWORD_PEPPER ?? "");
  if (!pepper) throw new Error("PASSWORD_PEPPER missing: can't key experiment markers");
  const prefix = (kind === "seen" ? EXPERIMENT_SEEN_PREFIX : EXPERIMENT_VOTED_PREFIX) + id + ".";
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return async (userId: unknown): Promise<string> => {
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`experiment-${kind}:${id}:${started}:${userId}`));
    return prefix + hex(new Uint8Array(mac));
  };
}

const emptyTally = (started: number | null): Tally => ({ started, a: { up: 0, down: 0 }, b: { up: 0, down: 0 } });

export async function readTally(env: Pick<Env, "FORUM_DB">, id: string, started: number | null): Promise<Tally> {
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ?")
    .bind(EXPERIMENT_TALLY_PREFIX + id).first();
  const data = parseRow(row);
  // recordVote below is the only writer, always in the Tally shape.
  return data && data.started === started ? (data as Tally) : emptyTally(started);
}

// recordVote -> true when counted, false when this member already voted in
// this run. The marker insert is the dedupe: it fails on a second vote.
export async function recordVote(
  env: ExperimentsDbEnv, id: string, state: ExperimentState, userId: unknown, arm: Arm, vote: Vote,
): Promise<boolean> {
  const marker = await (await runMarkerKeyer(env, "vote", id, state.started))(userId);
  const now = nowSeconds();
  const inserted = await forumDb(env).prepare(
    "INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, '1', ?)",
  ).bind(marker, now).run();
  if (!wroteRow(inserted)) return false;
  const tally = await readTally(env, id, state.started);
  const next = { ...tally, [arm]: { ...tally[arm], [vote]: Number(tally[arm][vote]) + 1 } };
  // One statement: a fresh run's first vote replaces the old run's tally;
  // later votes bump the counter in place, so parallel votes don't race.
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET updated_at = excluded.updated_at, value = CASE " +
      "WHEN json_extract(site_settings.value, '$.started') = ? " +
      "THEN json_set(site_settings.value, ?, json_extract(site_settings.value, ?) + 1) " +
      "ELSE excluded.value END",
  ).bind(EXPERIMENT_TALLY_PREFIX + id, JSON.stringify(next), now, state.started, `$.${arm}.${vote}`, `$.${arm}.${vote}`).run();
  return true;
}

// recordExposure -> true the first time this member sees their group in this
// run. Holds { arm, at } only; the arm is derivable from the hash anyway.
export async function recordExposure(
  env: ExperimentsDbEnv, id: string, state: ExperimentState, userId: unknown, arm: Arm,
): Promise<boolean> {
  const marker = await (await runMarkerKeyer(env, "seen", id, state.started))(userId);
  const at = nowSeconds();
  const inserted = await forumDb(env).prepare(
    "INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
  ).bind(marker, JSON.stringify({ arm, at }), at).run();
  return wroteRow(inserted);
}

// Old run markers (votes and exposures) mean nothing after a restart; drop
// them so the table stays small.
export async function clearRunMarkers(env: Pick<Env, "FORUM_DB">, id: string): Promise<void> {
  for (const base of [EXPERIMENT_VOTED_PREFIX, EXPERIMENT_SEEN_PREFIX]) {
    const prefix = base + id + ".";
    await forumDb(env).prepare("DELETE FROM site_settings WHERE substr(key, 1, ?) = ?").bind(prefix.length, prefix).run();
  }
}
