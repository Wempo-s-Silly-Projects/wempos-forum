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

// Sending the pieces of an import: a trip is tried again a few times, and when
// the forum says "slow down" it waits as long as it is told and goes on.
const TRIES = 6;
const BASE_MS = 1000;
/** A big forum is more requests than a minute allows, so this happens a lot. Half an hour of nothing else is something else. */
const MOST_WAITS = 30;
const USUAL_WAIT_SECONDS = 60;
const MOST_WAIT_SECONDS = 300;
const FATAL = new Set([400, 401, 403, 404, 409, 413]);

const statusOf = (error) => Number(error?.status) || 0;
const waitSeconds = ({ retryAfter }) => (retryAfter > 0 ? Math.min(retryAfter, MOST_WAIT_SECONDS) : USUAL_WAIT_SECONDS);

/** Answers what send() answers. An error's `retryAfter` is in seconds. io.sleep is for the tests. */
export async function withRetry(io, send) {
  const sleep = io.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let trips = 0;
  let waits = 0;
  for (;;) {
    try {
      return await send();
    } catch (error) {
      if (statusOf(error) === 429 && waits < MOST_WAITS) {
        waits += 1;
        await sleep(waitSeconds(error) * 1000);
        continue;
      }
      if (statusOf(error) === 429 || FATAL.has(statusOf(error)) || trips >= TRIES) throw error;
      await sleep(BASE_MS * 2 ** trips);
      trips += 1;
    }
  }
}
