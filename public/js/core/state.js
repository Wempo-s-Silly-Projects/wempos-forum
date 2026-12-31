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

// Who's here and what they're looking at. The router keeps it up to date;
// everything else only reads it.

export const state = {
  /** The signed-in member (id, username, role...), or null for a guest. */
  user: null,
  /** The page on screen: { name, ...what its address says }. */
  page: { name: "home" },
  /** Unread notifications. */
  unread: 0,
};

export const isStaff = (user = state.user) => user?.role === "owner" || user?.role === "admin";

let tellKnown;
const known = new Promise((resolve) => { tellKnown = resolve; });
/** Settles once the first session answer is in, so state.user can be trusted. */
export const sessionKnown = () => known;
export const markSessionKnown = () => tellKnown();
