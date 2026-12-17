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

// Fun extras entry point (Batch M). app.js calls three hooks: enhanceFunView
// after every route render, noteUnreadCount whenever the unread count is
// refreshed, startFunExtras once at boot. With every switch off (the
// default) each hook only reads one localStorage key and returns: no
// library loads, nothing is stored, nothing reaches the network.
import { state } from "../state.ts";
import { celebrateMilestone } from "./confetti.ts";
import { decorateBadges } from "./badge-art.ts";
import { typeHeroHeadline } from "./hero.ts";
import { chimeForUnread } from "./sounds.ts";
import { installEasterEggs } from "./eggs.ts";
import { ensureFunStyles, importVendorModule, loadVendor } from "./loader.ts";
import { FUN_KEYS, readFunSettings } from "./settings.ts";
import type { ConfettiEnv } from "./confetti.ts";
import type { BadgeArtEnv } from "./badge-art.ts";
import type { HeroEnv } from "./hero.ts";
import type { ChimeEnv } from "./sounds.ts";

export type FunEnv = ConfettiEnv & BadgeArtEnv & HeroEnv & ChimeEnv;
type FunEffect = (root: ParentNode | null | undefined, env: FunEnv) => Promise<unknown>;
const userIdOf = (id: unknown): string | number | null => (typeof id === "string" || typeof id === "number" ? id : null);

export { createFunExtrasPanel, clearAllFunExtras } from "./settings.ts";
export { createSketchButton } from "./sketch.ts";

const browserStorage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const defaultFunEnv = (): FunEnv => ({
  doc: globalThis.document,
  win: globalThis,
  storage: browserStorage(),
  load: loadVendor,
  importModule: importVendorModule,
  userId: userIdOf(state.currentUser?.id),
});

// Every view effect, each isolated: one failing never blocks the others.
export async function enhanceFunView(root: ParentNode | null | undefined, env: FunEnv = defaultFunEnv()): Promise<void> {
  const settings = readFunSettings(env.storage);
  if (!FUN_KEYS.some((key) => settings[key])) return;
  ensureFunStyles(env.doc);
  const effects: readonly FunEffect[] = [celebrateMilestone, decorateBadges, typeHeroHeadline];
  await Promise.all(effects.map((effect) => Promise.resolve().then((): Promise<unknown> => effect(root, env)).catch(() => null)));
}

// Feeds unread counts one at a time; the first only seeds (a page load is
// not a new notification), later rises go to chime(previous, next).
export function createUnreadWatcher(chime: (previous: number, next: number) => Promise<unknown> | null | undefined): (count: unknown) => void {
  let previous: number | null = null;
  return (count) => {
    const next = Number(count) || 0;
    const before = previous;
    previous = next;
    if (before !== null && next > before) chime(before, next)?.catch?.(() => null);
  };
}

const watchUnread = createUnreadWatcher((previous, next) => chimeForUnread(previous, next, defaultFunEnv()));
export const noteUnreadCount = (count: unknown): void => watchUnread(count);

let eggsInstalled = false;
export function startFunExtras(env: FunEnv = defaultFunEnv()): void {
  if (eggsInstalled || !env.doc) return;
  eggsInstalled = true;
  installEasterEggs(env);
}
