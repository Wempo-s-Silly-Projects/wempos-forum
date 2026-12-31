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
import { sendDueReminders } from "./bookmark-reminders.js";
import { healthCheckedLately, recordMaintenanceHealth } from "./core/auto-maintenance.js";
import { pruneDailyCounts } from "./core/daily-counts.js";
import { db } from "./core/db.js";
import { pruneStaffActions } from "./core/staff-log.js";
import { sealLegacyTotpSecrets } from "./core/totp-secret-box.js";
import { runTursoUsageGuard } from "./core/turso-usage.js";
import { flushCounts } from "./core/write-behind.js";
import { scanStoredPictures } from "./image-scan-job.js";
import { runImportTick } from "./import/tick.js";
import { pruneKidRequests } from "./kids/index.js";
import { runLookoutTick } from "./lookout/lookout.js";
import { runMediaTick } from "./media-tick.js";
import { refreshMemberCounts } from "./member-counts.js";
import { runDueTimers } from "./post-timers.js";
import { pruneEmailTokens } from "./recovery-email.js";
import { clearOldTakeItDownContacts } from "./take-it-down.js";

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
const nightly = ({ cron, now }) => cron === EVERY_MINUTE && now.getUTCHours() === 3 && now.getUTCMinutes() >= 17;

const always = () => true;

// Both crons fire at 03:17, and that minute must count as one check, not two.
// A copy of the forum with only the daily cron still gets its check.
async function checkHealth(env, answerApi, cron) {
  if (cron === DAILY && await healthCheckedLately(env)) return;
  await recordMaintenanceHealth(env, await forumWorks(env, answerApi));
}

const JOBS = Object.freeze([
  { name: "recovery email clean-up", when: daily, run: pruneEmailTokens },
  { name: "kid account clean-up", when: daily, run: pruneKidRequests },
  { name: "take-it-down contacts clean-up", when: daily, run: clearOldTakeItDownContacts },
  { name: "sealing old 2FA secrets", when: daily, run: sealLegacyTotpSecrets },
  { name: "staff action log clean-up", when: daily, run: pruneStaffActions },
  { name: "saving counts", when: always, run: (env) => flushCounts(env) },
  { name: "daily counts clean-up", when: daily, run: pruneDailyCounts },
  { name: "health check", when: always, run: checkHealth },
  { name: "post timers", when: everyMinute, run: (env) => runDueTimers(env) },
  { name: "bookmark reminders", when: everyMinute, run: (env) => sendDueReminders(env) },
  { name: "picture scanner", when: everyMinute, run: (env, answerApi, cron, now) => scanStoredPictures(env, now) },
  { name: "lookout", when: everyMinute, run: (env) => runLookoutTick(env) },
  { name: "pictures in R2", when: everyMinute, run: (env, answerApi, cron, now) => runMediaTick(env, now) },
  { name: "community import", when: everyMinute, run: (env) => runImportTick(env) },
  { name: "turso usage guard", when: every(USAGE_GUARD_MINUTES), run: (env) => runTursoUsageGuard(env) },
  // A minute later than the round ones, which have enough to do.
  { name: "member counts", when: every(MEMBER_COUNTS_MINUTES, 1), run: (env) => refreshMemberCounts(env) },
  { name: "automod catch-up", when: nightly, run: (env) => reviewMissed(env) },
]);

/** Runs what's due. `answerApi(request, env)` is the Worker's own API router. */
export async function runScheduledJobs(cron, env, answerApi, now = new Date()) {
  for (const job of JOBS.filter(({ when }) => when({ cron, now }))) {
    try {
      await job.run(env, answerApi, cron, now);
    } catch (error) {
      console.error(`scheduled job "${job.name}" failed:`, error instanceof Error ? error.name + ": " + error.message : "unknown");
    }
  }
}
