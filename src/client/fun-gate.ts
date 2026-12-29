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

// Fun extras gate (v5.84 load order). The fun/ modules load only when the
// effective settings enable an extra. This small module keeps
// the three hooks app.js calls (same names as fun/index.js) and imports
// fun/index.js only once a switch is on, the settings panel is opened, or
// another tab turns one on. Once loaded, everything behaves exactly as
// before: the unread watcher is seeded with the last count and the easter
// egg listener is installed.
import { siteModuleOn } from "./site-modules.ts";
import {
  FUN_DEFAULTS, FUN_FALLBACK_STATE, FUN_KEYS, fallbackFor, isStorageObject, rememberFallback,
} from "./fun-state.ts";
import type { FunSettings } from "./fun-state.ts";

// Mirrors fun/settings.js FUN_STORAGE_KEY (pinned equal by
// tests/lazy-load-graph.test.ts).
// Type-only: the real modules still load lazily through import().
type FunModule = typeof import("./fun/index.ts");
type FoolsModule = typeof import("./fun/saturday-fools.ts");

export const FUN_GATE_STORAGE_KEY = "forum-fun-extras";
const browserStorage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

function storedSwitches(storage: unknown): FunSettings {
  if (!isStorageObject(storage)) return FUN_FALLBACK_STATE.settings;
  if (FUN_FALLBACK_STATE.blocked.has(storage)) return fallbackFor(storage);
  try {
    const raw = (storage as Pick<Storage, "getItem">).getItem(FUN_GATE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const settings = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Object.fromEntries(FUN_KEYS.map((key) => [key, Reflect.get(parsed, key) === true]))
      : FUN_DEFAULTS;
    rememberFallback(storage, settings);
    return settings;
  } catch {
    FUN_FALLBACK_STATE.blocked.add(storage);
    return fallbackFor(storage);
  }
}

// True when this one switch is on.
export function funSwitchOn(key: string, storage: unknown = browserStorage()): boolean {
  return storedSwitches(storage)[key] === true;
}

// True when any switch is on (never while the owner has the "fun" module
// off, docs/modules.md).
export function anyFunOn(storage: unknown = browserStorage()): boolean {
  if (!siteModuleOn("fun")) return false;
  return Object.values(storedSwitches(storage)).some((value) => value === true);
}

let loading: Promise<FunModule> | null = null;
let loaded: FunModule | null = null;
let lastUnread: unknown = null;

// Imports fun/index.js once; a failed import is forgotten so a later call
// retries. On load the unread watcher is seeded and the eggs are installed.
export function loadFunExtras(importFun: () => Promise<FunModule> = () => import("./fun/index.ts")): Promise<FunModule> {
  if (!loading) {
    loading = importFun().then((fun) => {
      if (lastUnread !== null) fun.noteUnreadCount(lastUnread);
      fun.startFunExtras();
      loaded = fun;
      return fun;
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

// Saturday Fools (v5.86): fun/saturday-fools.js loads only when the shell's
// meta says "on" (env SATURDAY_FOOLS + the owner's switch) AND it is Saturday
// in the visitor's local time; every other day nothing is fetched. The tab
// re-checks on visibility / focus so an open tab picks Saturday up after
// local midnight (the module itself switches off the next midnight).
export const FOOLS_META_SELECTOR = 'meta[name="saturday-fools"]';
export const FOOLS_SATURDAY = 6;

export function saturdayFoolsDue(doc: Document | null | undefined = globalThis.document, now: Date = new Date()): boolean {
  return doc?.querySelector?.(FOOLS_META_SELECTOR)?.getAttribute?.("content") === "on"
    && now.getDay() === FOOLS_SATURDAY;
}

let foolsLoading: Promise<FoolsModule> | null = null;
let fools: FoolsModule | null = null;

// Imports fun/saturday-fools.js once (a failed import is forgotten).
export function loadSaturdayFools(importFools: () => Promise<FoolsModule> = () => import("./fun/saturday-fools.ts")): Promise<FoolsModule> {
  if (!foolsLoading) {
    foolsLoading = importFools().then((module) => {
      module.startSaturdayFools();
      fools = module;
      return module;
    });
    foolsLoading.catch(() => { foolsLoading = null; });
  }
  return foolsLoading;
}

export function checkSaturdayFools(
  doc: Document | null | undefined = globalThis.document, now: Date = new Date(),
  importFools: (() => Promise<FoolsModule>) | undefined = undefined,
): Promise<FoolsModule | null> | null {
  if (fools || !saturdayFoolsDue(doc, now)) return null;
  return loadSaturdayFools(importFools).catch(() => null);
}

// After every route render: nothing to do (and nothing loaded) while every
// switch is off.
export function enhanceFunView(root: ParentNode | null | undefined, storage: unknown = browserStorage()): Promise<unknown> {
  fools?.enhanceSaturdayFools(root);
  if (loaded) return loaded.enhanceFunView(root);
  if (!anyFunOn(storage)) return Promise.resolve();
  return loadFunExtras().then((fun) => fun.enhanceFunView(root)).catch(() => null);
}

export function noteUnreadCount(count: unknown, storage: unknown = browserStorage()): void {
  lastUnread = count;
  if (loaded) return loaded.noteUnreadCount(count);
  if (anyFunOn(storage)) loadFunExtras().catch(() => null);
}

// At boot: load now when a switch is already on; otherwise wait for another
// tab to turn one on (the settings panel in this tab loads fun/ itself).
export function startFunExtras(win: typeof globalThis = globalThis): void {
  const recheckFools = () => checkSaturdayFools(win.document);
  void recheckFools();
  win.document?.addEventListener?.("visibilitychange", recheckFools);
  win.addEventListener?.("focus", recheckFools);
  if (anyFunOn()) {
    loadFunExtras().catch(() => null);
    return;
  }
  win.addEventListener?.("storage", (event) => {
    if (event.key === FUN_GATE_STORAGE_KEY && anyFunOn()) loadFunExtras().catch(() => null);
  });
}
