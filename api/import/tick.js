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

// The community import's timer. Every minute it takes the one job that has
// work, does a bounded step of it, and saves where it got to (jobs.js).
//
// A Worker run on the free plan may make 50 requests and use 10 ms of CPU, and
// the forum may write 100,000 rows a day, so a big community takes days. When
// today's rows are spent, the job waits for the next UTC day.
import { updateSearchIndex } from "../search-index.js";
import { db } from "../core/db.js";
import { isModuleOn } from "../core/modules.js";
import { configuredOrigin } from "../core/site.js";
import { openBotToken } from "./bot-token.js";
import { ROWS, chargeBudget, loadBudget, searchIndexOn, worthStarting } from "./budget.js";
import { discordClient, effectOfRefusal } from "./discord/client.js";
import { readDiscordTick } from "./discord/posts.js";
import { scanDiscord } from "./discord/scan.js";
import { countingScans, discordPictures, memberNames, waitForTomorrow } from "./drain.js";
import { MAX_FAILURES, broken, countKilledTick, isUploaded, runnableJob, saveJob, takeLease } from "./jobs.js";
import { fixLinksPage } from "./links.js";
import { nodebbTick } from "./nodebb/tick.js";
import { oldForumPictures, uploadedTick } from "./staged.js";
import { FEDIVERSE_MODULE } from "../fediverse/core.js";
import { SWEEP_REQUESTS } from "../fediverse/outbox.js";
import { MOST_RETRIES, WEBHOOKS_MODULE } from "../webhook-calls.js";

/** Of the 50 a Worker run gets: some stay free for the rest of the minute's jobs. */
const REQUESTS_PER_TICK = 45;
/** What an import may ask. The same minute also sends webhooks again and tells the fediverse. */
export async function requestsLeft(env) {
  const [hasWebhooks, hasFediverse] = await Promise.all([WEBHOOKS_MODULE, FEDIVERSE_MODULE].map((id) => isModuleOn(env, id)));
  return REQUESTS_PER_TICK - (hasWebhooks ? MOST_RETRIES : 0) - (hasFediverse ? SWEEP_REQUESTS : 0);
}
const LINK_PAGES_PER_TICK = 5;
const POSTS_PER_LINK_PAGE = 100;
/** Changing a post's text: its row and that row's indexes. */
const ROWS_PER_LINK_FIX = 3;

async function scanTick(tick, client) {
  const { state } = tick.job;
  const { cursor, summary, error } = await scanDiscord(client, state.scan);
  const now = { ...state, scan: cursor, summary, failures: 0 };
  if (error) return { state: now, ...effectOfRefusal(error) };
  if (cursor.phase !== "done") return { state: now, error: null };
  return { state: { ...now, scan: { ...cursor, authors: [] } }, status: "scanned", error: null, communityName: summary.communityName };
}

/** Fills in the links between messages, a few pages of posts at a time. */
async function linksTick(tick) {
  const { env, db: database, job, nowMs } = tick;
  const perPost = ROWS_PER_LINK_FIX + (await searchIndexOn(env) ? ROWS.searchPerPost : 0);
  let { state } = job;
  for (let page = 0; page < LINK_PAGES_PER_TICK; page += 1) {
    const budget = await loadBudget(database, job.id, nowMs);
    if (!worthStarting(budget, POSTS_PER_LINK_PAGE * perPost)) return waitForTomorrow(state);
    const { done, afterId, changedIds, rewritten, original } = await fixLinksPage(database, job.id, state.linksAfter);
    // They went in the search index with the token still in the text.
    await updateSearchIndex(env, undefined, null, changedIds);
    await chargeBudget(database, budget, changedIds.length * perPost + 1, { phase: "links", afterId }, Math.floor(nowMs / 1000));
    const { counts } = state;
    state = {
      ...state, linksAfter: afterId, waitingForBudget: false,
      counts: { ...counts, linksRewritten: counts.linksRewritten + rewritten, linksOriginal: counts.linksOriginal + original },
    };
    if (done) return { state, status: "done", error: null };
  }
  return { state };
}

async function discordTick(tick) {
  const { env, job } = tick;
  const token = await openBotToken(env, job.id, job.tokenSealed);
  if (!token) return { state: job.state, status: "paused", error: "token_missing" };
  if (job.status !== "scanning" && job.state.phase === "links") return linksTick(tick);
  const client = discordClient(tick, token);
  return job.status === "scanning" ? scanTick(tick, client) : readDiscordTick(tick, client);
}

async function workOn(tick) {
  const { job } = tick;
  if (job.state.failures >= MAX_FAILURES) return { state: job.state, status: "failed", error: "tick_failed" };
  tick.names = await memberNames(tick.db, job.id);
  tick.fetchImage = countingScans(tick, job.source === "discord" ? discordPictures(tick) : oldForumPictures(tick));
  if (isUploaded(job.source)) return uploadedTick(tick);
  return job.source === "nodebb" ? nodebbTick(tick) : discordTick(tick);
}

function tickFailed(job, what, error) {
  console.error(`import ${what} failed:`, error instanceof Error ? error.name : "unknown");
  return broken(job.state, "tick_failed");
}

/**
 * One step of the import that has work, if there is one. `deps` are for tests:
 * { fetch, sleep, requestCap }. Answers { ran, jobId, status, note }.
 */
export async function runImportTick(env, nowMs = Date.now(), deps = {}) {
  const database = db(env);
  const now = Math.floor(nowMs / 1000);
  const found = await runnableJob(database);
  if (!found) return { ran: false };
  // Switched off part way: the job waits where it is.
  if (!(await isModuleOn(env, "community-import"))) return { ran: false, jobId: found.id, note: "off" };
  if (!(await takeLease(database, found.id, now))) return { ran: false, jobId: found.id, note: "busy" };
  const job = await countKilledTick(database, found);
  const tick = {
    env, db: database, job, nowMs, stopped: false, budgetHit: false, scannerDown: false,
    requests: { used: 0, cap: deps.requestCap ?? await requestsLeft(env) },
    fetch: deps.fetch ?? ((url, init) => fetch(url, init)),
    sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    forumUrl: configuredOrigin(env.SITE_ORIGIN) || "https://wempos-forum.com",
  };
  let save = await workOn(tick).catch((error) => tickFailed(job, "tick", error));
  save = { ...save, state: { ...save.state, waitingForScanner: tick.scannerDown } };
  try {
    await saveJob(database, job, save, now);
  } catch (error) {
    // Too long for one value, most likely. What was there before still fits.
    save = tickFailed(job, "tick save", error);
    await saveJob(database, job, save, now);
  }
  return { ran: true, jobId: job.id, status: save.status ?? job.status };
}
