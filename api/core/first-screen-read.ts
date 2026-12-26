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

// The first screen's own API read (worker.ts readFirstScreen) is a read the
// worker makes for the HTML, not a visit by itself: the client makes the
// counted read a moment later. Requests are marked by identity (a WeakSet),
// so nothing a visitor sends can mark one.
const FIRST_SCREEN_READS = new WeakSet<Request>();

export function markFirstScreenRead(request: Request): Request {
  FIRST_SCREEN_READS.add(request);
  return request;
}

export function isFirstScreenRead(request: Request): boolean {
  return FIRST_SCREEN_READS.has(request);
}
