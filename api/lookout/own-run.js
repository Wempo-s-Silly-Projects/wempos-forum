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

// Gives Lookout a run of its own. Cloudflare's free plan stops a cron run at
// 10 ms of CPU, and the every-minute jobs already use about that much without
// Lookout (measured on beta, 2026-12-30). A Durable Object gets 30 seconds, on
// the free plan too, so with a live hub Lookout reads in a second object of
// that class. That object never holds a tab's connection, and the hub that does
// never reads for Lookout. A class of its own would be tidier, but Cloudflare
// can't roll a release back past a new class (docs/release-train.md).
//
// Without a hub (a self-hosted forum) it runs right here.
import { isLookoutOn, runLookoutTick } from "./lookout.js";

export const LOOKOUT_PATH = "/lookout";
const OBJECT_NAME = "lookout";

/** The minute's reading. While Lookout is off the hub isn't asked. */
export async function runLookoutJob(env) {
  if (!env.LIVE_HUB) {
    await runLookoutTick(env);
    return;
  }
  if (!(await isLookoutOn(env))) return;
  const answer = await env.LIVE_HUB.getByName(OBJECT_NAME).fetch("https://live.internal" + LOOKOUT_PATH, { method: "POST" });
  await answer.body?.cancel();
  // Where it left off is in the database, so the next minute picks it up.
  if (!answer.ok) throw new Error(`its own run answered ${answer.status}`);
}
