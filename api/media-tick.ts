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

// The minute cron's one entry point for image bytes in R2
// (docs/r2-migration.md): each image kind drains its queued R2 deletions and
// runs its copy / move / restore job for the current MEDIA_STEP, then the
// usage guard writes its counters and the stored total. Without the MEDIA
// binding every tick returns at once and nothing here reads D1.
import { forumDb } from "./core/forum-db.ts";
import { flushR2Usage, mediaBucket, mediaStep } from "./core/media-store.ts";
import { runAttachmentMediaTick } from "./attachment-media.ts";
import { runGifMediaTick } from "./gif-media.ts";
import { runAvatarMediaTick } from "./avatar-media.ts";

type Counts = Readonly<Record<string, number>>;
const LEDGERS = ["r2_attachment_objects", "r2_gif_objects", "r2_avatar_objects"] as const;

function worked(counts: Counts): boolean {
  return Object.entries(counts).some(([name, value]) => name !== "deleted" && value > 0);
}

function busy(counts: Counts): boolean {
  return Object.values(counts).some((value) => value > 0);
}

export async function runMediaTick(env: Env, now = new Date()): Promise<Record<string, Counts>> {
  const report: Record<string, Counts> = {};
  if (!mediaBucket(env)) return report;
  const kinds: ReadonlyArray<readonly [string, (env: Env, withJob: boolean) => Promise<Counts>]> = [
    ["attachments", runAttachmentMediaTick],
    ["gifs", runGifMediaTick],
    ["avatars", runAvatarMediaTick],
  ];
  // Every kind deletes what's queued, but only one per tick moves images: free
  // Workers get 10 ms of CPU. The kind that goes first changes every minute.
  const first = now.getUTCMinutes() % kinds.length;
  let jobDone = false;
  for (const [name, tick] of [...kinds.slice(first), ...kinds.slice(0, first)]) {
    try {
      const counts = await tick(env, !jobDone);
      jobDone = jobDone || worked(counts);
      if (busy(counts)) report[name] = counts;
    } catch (error) {
      console.error(name + " media tick failed:", error instanceof Error ? error.message : "unknown");
    }
  }
  // The stored total feeds the guard's bytes cap. Adding it up reads every
  // ledger row, so that happens after a tick that did something and otherwise
  // once an hour. At step 0 nothing new is written: only counters are flushed.
  let stored: number | null = null;
  if (mediaStep(env) >= 1 && (Object.keys(report).length > 0 || now.getUTCMinutes() === 0)) {
    try {
      const row = await forumDb(env).prepare(
        "SELECT " + LEDGERS.map((table) => "(SELECT COALESCE(SUM(size), 0) FROM " + table + ")").join(" + ") + " AS total",
      ).bind().first();
      stored = Number(row?.total ?? 0);
    } catch (error) {
      console.error("r2 stored-bytes total failed:", error instanceof Error ? error.message : "unknown");
    }
  }
  await flushR2Usage(env, stored);
  return report;
}
