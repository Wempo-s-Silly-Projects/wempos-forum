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

// The write side of a tick. A batch a reader made goes in, in order: places,
// members, posts, missing items. When today's rows or this tick's requests run
// out part way, what is left comes back as { batch, stage, index } and is kept
// on the job for the next tick.
//
// `tick` is one run of the timer: { env, db, job, nowMs, fetch, sleep,
// requests: { used, cap }, stopped, budgetHit, scannerDown, names, fetchImage }. `names`
// maps an old member's id to their name here, and grows as members go in.
import { rows } from "../core/db.js";
import { scannerOn } from "../core/image-scan.js";
import { lookup, loadBudget, worthStarting } from "./budget.js";
import { writePosts } from "./write-posts.js";
import { recordMissing, writeMembers, writePlaces } from "./writer.js";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** One byte over the limit: the writer lists it as too big. */
export const tooBig = () => new Uint8Array(MAX_IMAGE_BYTES + 1);
/** More pictures than this in one post never fit in a tick, so they are listed. Fewer fit with the picture scanner on. */
const MAX_IMAGES_PER_POST = 40;
/** A tick doesn't start writing with less than this left today. */
const MIN_ROWS = 500;
const DISCORD_FILES = ["cdn.discordapp.com", "media.discordapp.net"];
const STAGES = ["places", "members", "posts", "missing"];

const NAMES = "SELECT m.source_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id WHERE m.job_id = ?";

export const memberNames = async (database, jobId) =>
  new Map((await rows(database.prepare(`${NAMES} LIMIT 20000`).bind(jobId))).map((row) => [row.source_id, row.username]));

/** The body, or its first `cap` + 1 bytes when it is longer. */
export async function readCapped(response, cap) {
  const parts = [];
  let size = 0;
  for await (const part of response.body ?? []) {
    parts.push(part);
    size += part.length;
    if (size > cap) break; // leaving the loop cancels the rest
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** A picture's bytes from a web address, or null. Never follows a redirect. */
export async function fetchPicture(tick, url) {
  tick.requests.used += 1;
  const response = await tick.fetch(url.href, { method: "GET", redirect: "manual" });
  const isHuge = Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES;
  if (response.ok && !isHuge) return readCapped(response, MAX_IMAGE_BYTES);
  await response.body?.cancel();
  return response.ok ? tooBig() : null;
}

/** Pictures from Discord's own file hosts. */
export const discordPictures = (tick) => async (address) => {
  const url = URL.parse(address);
  return url?.protocol === "https:" && DISCORD_FILES.includes(url.hostname) ? fetchPicture(tick, url) : null;
};

/** What one picture takes of a tick's requests: getting it, and asking the scanner about it. */
const requestsPerPicture = (env) => (scannerOn(env) ? 2 : 1);

/** `fetchImage`, with the scanner's request counted too. */
export const countingScans = ({ env, requests }, fetchImage) => (address) => {
  requests.used += requestsPerPicture(env) - 1;
  return fetchImage(address);
};

/** Takes what never fits off the posts from `index`, and lists it. Posts before that are in already. */
function listExtraImages(tick, batch, index) {
  const most = Math.min(MAX_IMAGES_PER_POST, Math.floor(tick.requests.cap / requestsPerPicture(tick.env)));
  const extra = batch.posts.slice(index).flatMap((post) => (post.images ?? []).slice(most));
  if (!extra.length) return batch;
  return {
    ...batch,
    posts: batch.posts.map((post, at) => (at < index ? post : { ...post, images: (post.images ?? []).slice(0, most) })),
    missing: [...batch.missing, ...extra.map(({ sourceId }) => ({
      kind: "image", reason: "unsupported", sourceId, detail: `more than ${most} pictures in one post`,
    }))],
  };
}

/** The end of the posts from `index` whose pictures fit in the requests left. */
function endOfFitting(posts, index, requests, each) {
  let left = requests;
  const tooMany = posts.findIndex((post, at) => {
    if (at < index) return false;
    left -= (post.images?.length ?? 0) * each;
    return left < 0;
  });
  return tooMany < 0 ? posts.length : tooMany;
}

async function learnNames(tick, ids) {
  const found = await lookup(tick.db, `${NAMES} AND m.source_id IN (SELECT value FROM json_each(?))`, tick.job.id, ids);
  for (const row of found) tick.names.set(row.source_id, row.username);
}

/** Writes one stage. Answers where to go on, or null when all of it is in. */
async function writeStage(tick, { batch, stage, index }) {
  const { env, job, nowMs } = tick;
  const options = { startIndex: index, nowMs };
  let end = batch[stage].length;
  let result;
  if (stage === "places") result = await writePlaces(env, job.id, batch.places, job.settings.createdBy, options);
  if (stage === "missing") result = await recordMissing(env, job.id, batch.missing, options);
  if (stage === "members") {
    result = await writeMembers(env, job.id, batch.members, options);
    if (result.done) await learnNames(tick, batch.members.map((member) => member.sourceId));
  }
  if (stage === "posts") {
    end = endOfFitting(batch.posts, index, tick.requests.cap - tick.requests.used, requestsPerPicture(env));
    if (end === index && end < batch.posts.length) return index;
    result = await writePosts(env, job.id, batch.posts.slice(0, end), tick.fetchImage, options);
  }
  if (result.isWaiting) tick.scannerDown = true;
  else if (!result.done) tick.budgetHit = true;
  if (!result.done) return result.nextIndex;
  return end < batch[stage].length ? end : null;
}

/** Writes as much as today allows. Answers what is left, or null. */
export async function drain(tick, { batch: whole, stage = STAGES[0], index = 0 }) {
  const isAfterPosts = STAGES.indexOf(stage) > STAGES.indexOf("posts");
  const batch = isAfterPosts ? whole : listExtraImages(tick, whole, stage === "posts" ? index : 0);
  let from = index;
  for (const now of STAGES.slice(STAGES.indexOf(stage))) {
    const left = await writeStage(tick, { batch, stage: now, index: from });
    if (left !== null) return { batch, stage: now, index: left };
    from = 0;
  }
  return null;
}

export const waitForTomorrow = (state) => ({ state: { ...state, waitingForBudget: true } });

/**
 * Writing starts with what the last tick left. `readMore(state)` runs only when
 * nothing is left of that, and says what to save.
 */
export async function writeTick(tick, readMore) {
  const { state } = tick.job;
  if (!worthStarting(await loadBudget(tick.db, tick.job.id, tick.nowMs), MIN_ROWS)) return waitForTomorrow(state);
  const pending = state.pending && await drain(tick, state.pending);
  const now = { ...state, pending, waitingForBudget: tick.budgetHit };
  return pending ? { state: now, error: null } : readMore(now);
}
