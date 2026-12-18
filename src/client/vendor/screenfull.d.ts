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


// Types for public/js/vendor/screenfull.js (third-party, never edited).
// TypeScript resolves src/client's "./vendor/screenfull.js" import here.

export interface Screenfull {
  /** Whether full screen is allowed and available at all. */
  readonly isEnabled: boolean;
  readonly isFullscreen: boolean;
  /** The element in full screen, if any. */
  readonly element: Element | undefined;
  request(element?: Element, options?: FullscreenOptions): Promise<void>;
  exit(): Promise<void>;
  toggle(element?: Element, options?: FullscreenOptions): Promise<void>;
  on(name: "change" | "error", handler: (event: Event) => void): void;
  off(name: "change" | "error", handler: (event: Event) => void): void;
  onchange(handler: (event: Event) => void): void;
  onerror(handler: (event: Event) => void): void;
}

declare const screenfull: Screenfull;
export default screenfull;
