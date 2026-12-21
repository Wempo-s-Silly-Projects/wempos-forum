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

// v4.0 plan 4 Task 2: the boot state app.js's monolith used to hold in its
// closure scope, as a mutable property bag. Route modules need the same live
// values the monolith shared freely (who is signed in, which route is active,
// the monotonically increasing render version, the router, and renderRoute
// itself so submit handlers can re-render the active route) — a `let` cannot
// be re-exported, so the values ride as properties. app.js writes through the
// same bag; state.js is a leaf module, so no import cycle appears.
export interface AppRoute { name: string; [param: string]: unknown }
export interface AppRouter {
  navigate(path: string, options?: { replace?: boolean }): void;
}
export interface AppState {
  router: AppRouter | null;
  currentUser: { readonly id?: number | string; readonly role?: unknown; readonly [field: string]: unknown } | null;
  activeRoute: AppRoute;
  renderVersion: number;
  renderRoute: ((route: AppRoute) => Promise<unknown>) | null;
  unreadNotifications: number;
  // Once-per-page-load flags app.ts sets after the first session read.
  modNoticesShown?: boolean;
  accountsV2BannerShown?: boolean;
  factsPromptShown?: boolean;
}
export const state: AppState = {
  router: null,
  currentUser: null,
  activeRoute: { name: "home" },
  renderVersion: 0,
  renderRoute: null,
  // Wave 5.3: the signed-in member's unread notification count from the
  // last session read (0 for guests), for the opt-in tab-title count.
  unreadNotifications: 0,
};

// Settles once app.js has read the session, so state.currentUser is the
// signed-in user or null. Late modules (the chat widget) gate on it instead
// of sending their own request just to find out a guest is signed out.
let settleSessionKnown: (value?: unknown) => void = () => undefined;
const sessionKnownPromise = new Promise((resolve) => { settleSessionKnown = resolve; });
export const sessionKnown = () => sessionKnownPromise;
export const markSessionKnown = () => settleSessionKnown();
