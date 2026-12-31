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

// The scheduled jobs (wrangler.toml [triggers]): one tick every minute, one
// daily run at 03:17 UTC. Each job fails on its own, so one broken job never
// stops the rest. Jobs come back here as their features land.
import { reviewMissed } from "./ai/post-review.js";
import { DUE_REMINDERS_SQL, sendDueReminders } from "./bookmark-reminders.js";
import { healthCheckedLately, recordMaintenanceHealth } from "./core/auto-maintenance.js";
import { pruneDailyCounts } from "./core/daily-counts.js";
import { db, nowSeconds } from "./core/db.js";
import { pruneStaffActions } from "./core/staff-log.js";
import { sealLegacyTotpSecrets } from "./core/totp-secret-box.js";
import { runTursoUsageGuard } from "./core/turso-usage.js";
import { flushCounts } from "./core/write-behind.js";
import { pruneKeyUsage } from "./core/key-usage.js";
import { FEDIVERSE_ON_SQL, pruneFediverse, sweepFediverse } from "./fediverse/outbox.js";
import { pruneOrphanPrints } from "./image-copies.js";
import { scanStoredPictures } from "./image-scan-job.js";
import { RUNNABLE_JOBS_SQL } from "./import/jobs.js";
import { runImportTick } from "./import/tick.js";
import { PACKED_PICTURES_SQL, runPackedPictureTick } from "./packed/picture-job.js";
import { pruneKidRequests } from "./kids/index.js";
import { runLookoutJob } from "./lookout/own-run.js";
import { runMediaTick } from "./media-tick.js";
import { refreshMemberCounts } from "./member-counts.js";
import { DUE_TIMERS_SQL, runDueTimers } from "./post-timers.js";
import { checkReady } from "./ready/ready.js";
import { prunePageChanges } from "./ready/source.js";
import { pruneEmailTokens } from "./recovery-email.js";
import { isClockReady, runPictureSearch, runRemovalClock } from "./removal-clock.js";
import { runRemovalDrills } from "./removal-drill.js";
import { PACKS_TO_CLEAN_SQL, cleanPacks } from "./packed/clean.js";
import { clearOldTakeItDownContacts } from "./take-it-down.js";
import { LOOKOUT_ON_SQL } from "./lookout/lookout.js";
import { WEBHOOKS_ON_SQL, retryWebhooks } from "./webhook-calls.js";

const EVERY_MINUTE = "* * * * *";
const DAILY = "17 3 * * *";
const USAGE_GUARD_MINUTES = 15;
const MEMBER_COUNTS_MINUTES = 5;

async function fileWorks(env, path, type) {
  const response = await env.ASSETS.fetch(new Request("https://health.internal" + path));
  await response.body?.cancel();
  return response.status === 200 && (response.headers.get("Content-Type") ?? "").toLowerCase().includes(type);
}

/** Can the forum read its database, serve its page and answer the API? */
export async function forumWorks(env, answerApi) {
  try {
    // Plain reads: a batch would open a write transaction on Turso. With
    // WHERE 0 a missing table still fails, but no row is read.
    await Promise.all(["SELECT key FROM site_settings WHERE 0 LIMIT 1", "SELECT id FROM users WHERE 0 LIMIT 1"].map((sql) => db(env).prepare(sql).first()));
    if (!(await fileWorks(env, "/", "text/html")) || !(await fileWorks(env, "/js/app.js", "javascript"))) return false;
    const version = await answerApi(new Request("https://health.internal/api/version"), env);
    await version.body?.cancel();
    return version.status === 200;
  } catch (error) {
    console.error("health check failed:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

// Only a cron that says it's the minute tick skips the daily jobs: a run by
// hand has no cron name and does everything.
const daily = ({ cron }) => cron !== EVERY_MINUTE;
const everyMinute = ({ cron }) => cron !== DAILY;
const every = (minutes, at = 0) => ({ cron, now }) => cron === EVERY_MINUTE && now.getUTCMinutes() % minutes === at;

// The minutes after the daily run, until four.
const minuteOnly = ({ cron }) => cron === EVERY_MINUTE;
const nightly = ({ cron, now }) => cron === EVERY_MINUTE && now.getUTCHours() === 3 && now.getUTCMinutes() >= 17;

const always = () => true;

const pruneOldPrints = async (env) => { if (await isClockReady(env)) await pruneOrphanPrints(env); };

// A tick that set up or cleaned a drill has spent its CPU budget.
async function drillOrPictureSearch(env) {
  if (!(await runRemovalDrills(env))) await runPictureSearch(env);
}

// Both crons fire at 03:17, and that minute must count as one check, not two.
// A copy of the forum with only the daily cron still gets its check.
async function checkHealth(env, answerApi, cron) {
  if (cron === DAILY && await healthCheckedLately(env)) return;
  await recordMaintenanceHealth(env, await forumWorks(env, answerApi));
}

const JOBS = Object.freeze([
  // First: whatever runs later can't cost anybody an alert.
  { name: "removal clock", when: minuteOnly, run: (env) => runRemovalClock(env) },
  { name: "ready pages", when: minuteOnly, run: (env) => checkReady(env) },
  { name: "recovery email clean-up", when: daily, run: pruneEmailTokens },
  { name: "kid account clean-up", when: daily, run: pruneKidRequests },
  { name: "take-it-down contacts clean-up", when: daily, run: clearOldTakeItDownContacts },
  { name: "picture fingerprints clean-up", when: daily, run: pruneOldPrints },
  { name: "sealing old 2FA secrets", when: daily, run: sealLegacyTotpSecrets },
  { name: "staff action log clean-up", when: daily, run: pruneStaffActions },
  { name: "fediverse clean-up", when: daily, run: pruneFediverse },
  { name: "page change log clean-up", when: daily, run: prunePageChanges },
  { name: "saving counts", when: always, run: (env) => flushCounts(env) },
  { name: "daily counts clean-up", when: daily, run: pruneDailyCounts },
  { name: "API key counts clean-up", when: daily, run: (env) => pruneKeyUsage(env) },
  { name: "health check", when: always, run: checkHealth },
  { name: "post timers", when: everyMinute, run: (env) => runDueTimers(env) },
  { name: "bookmark reminders", when: everyMinute, run: (env) => sendDueReminders(env) },
  { name: "webhooks", when: everyMinute, run: retryWebhooks },
  { name: "picture scanner", when: everyMinute, run: (env, answerApi, cron, now) => scanStoredPictures(env, now) },
  { name: "lookout", when: everyMinute, run: (env) => runLookoutJob(env) },
  { name: "pictures in R2", when: everyMinute, run: (env, answerApi, cron, now) => runMediaTick(env, now) },
  { name: "community import", when: everyMinute, run: (env) => runImportTick(env) },
  { name: "old forum pictures", when: everyMinute, run: (env) => runPackedPictureTick(env) },
  { name: "fediverse", when: everyMinute, run: (env) => sweepFediverse(env) },
  { name: "turso usage guard", when: every(USAGE_GUARD_MINUTES), run: (env) => runTursoUsageGuard(env) },
  // A minute later than the round ones, which have enough to do.
  { name: "member counts", when: every(MEMBER_COUNTS_MINUTES, 1), run: (env) => refreshMemberCounts(env) },
  { name: "automod catch-up", when: nightly, run: (env) => reviewMissed(env) },
  { name: "packed forum clean-up", when: everyMinute, run: cleanPacks },
  // Once more, for what the jobs above hid or posted.
  { name: "ready pages after the jobs", when: minuteOnly, run: (env) => checkReady(env) },
  // Last: the heaviest work, and it can always wait a minute.
  { name: "removal picture search", when: minuteOnly, run: drillOrPictureSearch },
]);

// Most minutes these have nothing to do. One question finds that out for
// all of them: a free Worker gets 10 ms of CPU a run, and each question costs some.
const WAITING = Object.freeze({
  "post timers": DUE_TIMERS_SQL,
  "bookmark reminders": DUE_REMINDERS_SQL,
  lookout: LOOKOUT_ON_SQL,
  "community import": RUNNABLE_JOBS_SQL,
  "old forum pictures": PACKED_PICTURES_SQL,
  fediverse: FEDIVERSE_ON_SQL,
  webhooks: WEBHOOKS_ON_SQL,
  "packed forum clean-up": PACKS_TO_CLEAN_SQL,
});
const WAITING_SQL = "SELECT " + Object.entries(WAITING).map(([name, sql]) => `EXISTS (SELECT 1 ${sql}) AS "${name}"`).join(", ");

/** The names of the jobs with nothing to do. None when the question breaks: then each job looks for itself. */
async function idleJobs(env) {
  try {
    const waiting = await db(env).prepare(WAITING_SQL).bind(nowSeconds()).first();
    return new Set(Object.entries(waiting).filter(([, hasWork]) => Number(hasWork) === 0).map(([name]) => name));
  } catch (error) {
    console.error("couldn't ask which jobs have work:", error instanceof Error ? error.name + ": " + error.message : "unknown");
    return new Set();
  }
}

/** Runs what's due. `answerApi(request, env)` is the Worker's own API router. */
export async function runScheduledJobs(cron, env, answerApi, now = new Date()) {
  const idle = cron === DAILY ? new Set() : await idleJobs(env);
  for (const job of JOBS.filter(({ name, when }) => when({ cron, now }) && !idle.has(name))) {
    try {
      await job.run(env, answerApi, cron, now);
    } catch (error) {
      console.error(`scheduled job "${job.name}" failed:`, error instanceof Error ? error.name + ": " + error.message : "unknown");
    }
  }
}
