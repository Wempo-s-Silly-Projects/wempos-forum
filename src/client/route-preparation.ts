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

// Keep the stale-build gate and lazy import in one testable sequence.
export interface RoutePreparation<C, V> {
  readonly version: unknown;
  readonly prepareContext: (version: unknown) => C | null | undefined | Promise<C | null | undefined>;
  readonly loadModule: () => Promise<V> | null | undefined;
}

export async function prepareRouteModule<C, V>({ version, prepareContext, loadModule }: RoutePreparation<C, V>): Promise<{ context: C; view: V | null } | null> {
  const context = await prepareContext(version);
  if (!context) return null;
  const pendingModule = loadModule();
  pendingModule?.catch(() => {});
  const view = pendingModule ? await pendingModule : null;
  return { context, view };
}
