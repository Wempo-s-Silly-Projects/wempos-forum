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

// The end of reading a source's page: it goes to the writer, and when today's
// rows or this tick's requests run out, the rest waits on the job.
import { drain } from "./drain.js";
import { broken } from "./jobs.js";
import { SourceError } from "./source.js";

/** { over(batch), left }: `left` is what didn't fit. With something left, the source isn't asked for more this tick. */
export function handOver(tick) {
  const hand = {
    left: null,
    async over(batch) {
      hand.left = await drain(tick, { batch });
      if (hand.left) tick.stopped = true;
    },
  };
  return hand;
}

/** What to save after reading: carry on, what the source's refusal does, or a broken write. */
export function readResult(state, error, effectOfRefusal, phase) {
  if (!error) return { state: { ...state, phase, failures: 0 }, error: null };
  if (error instanceof SourceError) return { state, ...effectOfRefusal(error) };
  console.error("import write failed:", error instanceof Error ? error.name : "unknown");
  return broken(state, "write_failed");
}
