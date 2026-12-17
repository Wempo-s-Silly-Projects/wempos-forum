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

// Experiment results (ChatGPT review adopted 2026-12-16, Wempo delegated the
// call). Aggregate only: every number here is a count or a rate per group,
// and nothing about a single member leaves this file.
//
// Only members who actually saw their group count ("exposed": they have an
// experiment_seen marker). Being assigned isn't enough: someone who never
// opened the forum during the run tells us nothing about the change.
//
// Per group:
//   exposed            members who saw it
//   contributors       exposed members who posted or replied in the run
//   engagement         contributors / exposed, with a 95% Wilson interval
//   postsPerContributor (posts + replies) / contributors
//   returnRate         of members first exposed 24h+ ago, how many did
//                      something again 24h+ after that (Wilson interval)
//   reactionsPerActive reactions / members who posted, replied or reacted
//   early / late       engagement of members first exposed in the first vs
//                      second half of the run so far (novelty check)
// Overall: enough (both groups reached MIN_EXPOSED_PER_ARM) and overlap
// (the engagement intervals overlap, so no clear difference yet).
import { ARMS, EXPERIMENT_SEEN_PREFIX, readTally, runMarkerKeyer } from "./experiments.ts";
import { nowSeconds } from "./crypto.ts";

export const MIN_EXPOSED_PER_ARM = 100;
// Upper bounds on rows read for one results page.
export const RESULTS_MEMBER_CAP = 5000;
export const SEEN_ROW_CAP = 20000;
const DAY = 86400;
const Z95 = 1.96;

// wilson(successes, total) -> { rate, low, high } or null with no data.
type Arm = "a" | "b"; // ARM_A, ARM_B in experiments.ts
type Interval = { rate: number; low: number; high: number };
type Exposure = { arm: Arm; at: number };
type Activity = { posts: number; reactions: number; last: number };

const isArm = (value: unknown): value is Arm => ARMS.some((arm) => arm === value);

export function wilson(successes: number, total: number): Interval | null {
  if (!(total > 0)) return null;
  const p = successes / total;
  const z2 = Z95 * Z95;
  const centre = (p + z2 / (2 * total)) / (1 + z2 / total);
  const margin = (Z95 * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / (1 + z2 / total);
  return { rate: p, low: Math.max(0, centre - margin), high: Math.min(1, centre + margin) };
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

const blankArm = () => ({
  exposed: 0, contributors: 0, active: 0, posts: 0, reactions: 0,
  returnEligible: 0, returned: 0, earlyExposed: 0, earlyContributors: 0, lateExposed: 0, lateContributors: 0,
});

type ArmBucket = ReturnType<typeof blankArm>;

async function readExposures(
  env: Pick<Env, "FORUM_DB">, id: string,
): Promise<{ exposures: Map<string, Exposure>; capped: boolean }> {
  const prefix = EXPERIMENT_SEEN_PREFIX + id + ".";
  const { results: rows = [] } = await env.FORUM_DB.prepare(
    "SELECT key, value FROM site_settings WHERE substr(key, 1, ?) = ? LIMIT " + SEEN_ROW_CAP,
  ).bind(prefix.length, prefix).all<{ key: string; value: string }>();
  const exposures = new Map<string, Exposure>();
  for (const row of rows) {
    try {
      const { arm, at }: { arm?: unknown; at?: unknown } = JSON.parse(row.value);
      if (isArm(arm) && typeof at === "number" && Number.isInteger(at)) exposures.set(row.key, { arm, at });
    } catch { /* a broken marker just doesn't count */ }
  }
  return { exposures, capped: rows.length >= SEEN_ROW_CAP };
}

async function readActivity(
  env: Pick<Env, "FORUM_DB">, started: number,
): Promise<{ members: Map<number, Activity>; capped: boolean }> {
  const [posts, reactions] = await Promise.all([
    env.FORUM_DB.prepare(
      "SELECT author_id AS id, COUNT(*) AS posts, MAX(created_at) AS last FROM posts " +
        "WHERE created_at >= ? GROUP BY author_id LIMIT " + RESULTS_MEMBER_CAP,
    ).bind(started).all(),
    env.FORUM_DB.prepare(
      "SELECT user_id AS id, COUNT(*) AS reactions, MAX(created_at) AS last FROM reactions " +
        "WHERE created_at >= ? GROUP BY user_id LIMIT " + RESULTS_MEMBER_CAP,
    ).bind(started).all(),
  ]);
  const members = new Map<number, Activity>();
  const member = (userId: number): Activity => {
    let entry = members.get(userId);
    if (!entry) {
      entry = { posts: 0, reactions: 0, last: 0 };
      members.set(userId, entry);
    }
    return entry;
  };
  for (const row of posts.results || []) {
    const entry = member(Number(row.id));
    entry.posts = Number(row.posts) || 0;
    entry.last = Math.max(entry.last, Number(row.last) || 0);
  }
  for (const row of reactions.results || []) {
    const entry = member(Number(row.id));
    entry.reactions = Number(row.reactions) || 0;
    entry.last = Math.max(entry.last, Number(row.last) || 0);
  }
  const capped = (posts.results || []).length >= RESULTS_MEMBER_CAP || (reactions.results || []).length >= RESULTS_MEMBER_CAP;
  return { members, capped };
}

function countExposures(
  arms: Record<Arm, ArmBucket>, exposures: Map<string, Exposure>, midpoint: number, now: number,
): void {
  for (const { arm, at } of exposures.values()) {
    const bucket = arms[arm];
    bucket.exposed += 1;
    if (at < midpoint) bucket.earlyExposed += 1;
    else bucket.lateExposed += 1;
    if (at <= now - DAY) bucket.returnEligible += 1;
  }
}

function countMember(
  bucket: ArmBucket, exposure: Exposure, activity: Activity, midpoint: number, now: number,
): void {
  bucket.active += 1;
  bucket.reactions += activity.reactions;
  if (activity.posts > 0) {
    bucket.contributors += 1;
    bucket.posts += activity.posts;
    if (exposure.at < midpoint) bucket.earlyContributors += 1;
    else bucket.lateContributors += 1;
  }
  if (exposure.at <= now - DAY && activity.last >= exposure.at + DAY) bucket.returned += 1;
}

function summarise(bucket: ArmBucket) {
  return {
    exposed: bucket.exposed,
    contributors: bucket.contributors,
    engagement: wilson(bucket.contributors, bucket.exposed),
    postsPerContributor: ratio(bucket.posts, bucket.contributors),
    returnRate: wilson(bucket.returned, bucket.returnEligible),
    reactionsPerActive: ratio(bucket.reactions, bucket.active),
    early: wilson(bucket.earlyContributors, bucket.earlyExposed),
    late: wilson(bucket.lateContributors, bucket.lateExposed),
  };
}

const overlapping = (one: Interval | null, two: Interval | null): boolean => !one || !two || (one.low <= two.high && two.low <= one.high);

// results(env, id, state, now) -> { arms: {a, b}, enough, overlap, capped, votes }
export async function results(env: Env, id: string, state: { readonly started: number | null }, now: number = nowSeconds()) {
  const arms: Record<Arm, ArmBucket> = { a: blankArm(), b: blankArm() };
  if (state.started === null) {
    return { arms: { a: summarise(arms.a), b: summarise(arms.b) }, enough: false, overlap: true, capped: false, votes: await readTally(env, id, null) };
  }
  const midpoint = state.started + Math.floor(Math.max(0, now - state.started) / 2);
  const [{ exposures, capped: seenCapped }, { members, capped: activityCapped }] = await Promise.all([
    readExposures(env, id), readActivity(env, state.started),
  ]);
  countExposures(arms, exposures, midpoint, now);
  const keyFor = await runMarkerKeyer(env, "seen", id, state.started);
  for (const [userId, activity] of members) {
    const exposure = exposures.get(await keyFor(userId));
    if (exposure) countMember(arms[exposure.arm], exposure, activity, midpoint, now);
  }
  const a = summarise(arms.a);
  const b = summarise(arms.b);
  return {
    arms: { a, b },
    enough: a.exposed >= MIN_EXPOSED_PER_ARM && b.exposed >= MIN_EXPOSED_PER_ARM,
    overlap: overlapping(a.engagement, b.engagement),
    capped: seenCapped || activityCapped,
    votes: await readTally(env, id, state.started),
  };
}
