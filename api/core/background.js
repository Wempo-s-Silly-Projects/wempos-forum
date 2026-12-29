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

// Work that may finish after the reply has gone out (view counts, unpinning
// a read post). It can never fail the request: errors are only logged.

/** Starts `work` now, keeps the Worker alive for it, and hands back its promise. */
export function inBackground(ctx, label, work) {
  const task = Promise.resolve().then(work).catch((error) => {
    console.error(`${label} failed:`, error instanceof Error ? error.message : error);
    return null;
  });
  ctx?.waitUntil?.(task);
  return task;
}
