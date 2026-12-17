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

// Globals the browser code reads off globalThis: vendor scripts that attach
// themselves to the page (Prism, NProgress) rather than export a module.

/** The bits of NProgress the route bar calls. */
interface NProgressApi {
  configure(options: { showSpinner?: boolean; trickle?: boolean; speed?: number }): NProgressApi;
  start(): NProgressApi;
  done(force?: boolean): NProgressApi;
}

/** The bits of headroom.js the mobile header calls. */
interface HeadroomInstance {
  init(): void;
  pin(): void;
  freeze(): void;
  unfreeze(): void;
}

type HeadroomConstructor = new (element: Element, options: { offset: number; tolerance: number }) => HeadroomInstance;

declare global {
  // `var` is how a .d.ts adds a property to globalThis.
  var Prism: { manual?: boolean } | undefined;
  var NProgress: NProgressApi | undefined;
  var Headroom: HeadroomConstructor | undefined;
  // driver.js's IIFE build; the tour casts driver() to its own shape.
  var driver: { js?: { driver?: unknown } } | undefined;
}

export type { HeadroomConstructor, HeadroomInstance, NProgressApi };
