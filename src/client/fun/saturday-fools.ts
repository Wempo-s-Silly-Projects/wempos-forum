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

// Saturday Fools (owner order, Nov 22): one silly, purely cosmetic gag on the
// VISITOR'S local Saturday. fun-gate.js imports this module only when the
// shell carries <meta name="saturday-fools" content="on"> (env SATURDAY_FOOLS
// = "on" and the owner has not forced it off) and it is Saturday locally.
// The active gag is the one in saturday-fools/index.js whose date equals the
// visitor's local Saturday date; with none dated for today nothing happens.
// It switches off at local midnight (a timer, plus a re-check whenever the
// tab becomes visible or gains focus). Members have no opt-out (owner order,
// 23:13); accessibility is not an opt-out and always holds: reduced motion
// runs the gag's still variant (or skips a moving gag that has none), gags
// never touch forms, submit handlers, moderation or sign-in.
import { t } from "../i18n.ts";
import { prefersReducedMotion } from "../focus-utils.ts";
import { GAGS } from "./saturday-fools/index.ts";

export const FOOLS_META_NAME = "saturday-fools";
export const FOOLS_META_ON = "on";
export const SATURDAY = 6;
// Device-level marker: the local date the banner was closed on.
export const FOOLS_BANNER_CLOSED_KEY = "forum-saturday-fools-banner-closed";
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

// The timers and listeners the engine needs from the window (globalThis fits).
export interface FoolsWindow {
  setTimeout?(handler: () => unknown, ms: number): unknown;
  clearTimeout?(id: unknown): void;
  addEventListener?(type: string, listener: () => void): void;
}

export interface GagContext {
  win: FoolsWindow | undefined;
}

type GagRun = (doc: Document | undefined, context: GagContext) => unknown;

// A gag module's shape (docs/saturday-fools.md).
export interface Gag {
  id: string;
  name: string;
  date: string;
  apply: GagRun;
  motion?: boolean;
  reducedMotionApply?: GagRun;
  enhance?: (root: unknown, context: GagContext) => unknown;
}

type FoolsStorage = Pick<Storage, "getItem" | "setItem">;

export interface FoolsEnv {
  doc?: Document;
  win?: FoolsWindow;
  storage?: FoolsStorage | null;
  now: () => Date;
  reducedMotion?: () => boolean;
  gags?: readonly unknown[] | null;
}

const gagField = (gag: unknown, key: string): unknown =>
  (typeof gag === "object" && gag !== null ? Reflect.get(gag, key) : undefined);

const browserStorage = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const pad = (value: number): string => String(value).padStart(2, "0");

// "YYYY-MM-DD" in the visitor's local time zone.
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function isLocalSaturday(date: Date): boolean {
  return date.getDay() === SATURDAY;
}

export function foolsMetaOn(doc: Pick<ParentNode, "querySelector"> | null | undefined): boolean {
  return doc?.querySelector?.(`meta[name="${FOOLS_META_NAME}"]`)?.getAttribute?.("content") === FOOLS_META_ON;
}

// A gag module's shape (docs/saturday-fools.md); a malformed one is ignored.
export function isValidGag(gag: unknown): gag is Gag {
  const date = gagField(gag, "date");
  return typeof gagField(gag, "id") === "string" && typeof gagField(gag, "name") === "string"
    && typeof date === "string" && DATE_KEY.test(date) && typeof gagField(gag, "apply") === "function";
}

// The gag dated for `date`'s local day, only on a local Saturday; else null.
export function gagForDate(gags: readonly unknown[] | null | undefined, date: Date): Gag | null {
  if (!isLocalSaturday(date)) return null;
  const key = localDateKey(date);
  return (gags ?? []).find((gag): gag is Gag => isValidGag(gag) && gag.date === key) ?? null;
}

// Milliseconds from `date` to the next local midnight (at least 1).
export function msUntilLocalMidnight(date: Date): number {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return Math.max(1, next.getTime() - date.getTime());
}

function bannerClosedToday(storage: FoolsStorage | null | undefined, key: string): boolean {
  try {
    return storage?.getItem(FOOLS_BANNER_CLOSED_KEY) === key;
  } catch {
    return false;
  }
}

function rememberBannerClosed(storage: FoolsStorage | null | undefined, key: string): void {
  try {
    storage?.setItem(FOOLS_BANNER_CLOSED_KEY, key);
  } catch {
    // Blocked storage: the banner stays closed for this page only.
  }
}

// The informational note: "🃏 Saturday Fools: <gag name>" and a close button.
// Closing hides the BANNER ONLY, for the rest of the local day; the gag
// itself keeps running (owner order, 23:13: no member opt-out).
function createBanner(doc: Document, gag: Gag, onClose: () => void): HTMLElement {
  const banner = doc.createElement("aside");
  banner.className = "fools-banner";
  banner.setAttribute("role", "note");
  const text = doc.createElement("span");
  text.className = "fools-banner-text";
  text.textContent = t("fools.banner", { name: t(gag.name) });
  const close = doc.createElement("button");
  close.type = "button";
  close.className = "button button-secondary fools-banner-close";
  close.textContent = t("common.close");
  close.addEventListener("click", onClose);
  banner.append(text, close);
  return banner;
}

// Picks the function to run: the full gag, its still variant under reduced
// motion, or nothing (a moving gag without a still variant is skipped).
export function gagRunner(gag: Gag, reducedMotion: boolean): GagRun | null {
  if (!reducedMotion || !gag.motion) return gag.apply;
  return typeof gag.reducedMotionApply === "function" ? gag.reducedMotionApply : null;
}

export function defaultFoolsEnv(): FoolsEnv {
  return {
    doc: globalThis.document,
    win: globalThis,
    storage: browserStorage(),
    now: () => new Date(),
    reducedMotion: () => prefersReducedMotion(globalThis),
    gags: GAGS,
  };
}

// The controller: refresh() re-decides the active gag (start / stop),
// enhance(root) lets the active gag touch a freshly rendered view, stop()
// undoes everything. Each gag call is isolated: a throwing gag is dropped.
export interface FoolsController {
  refresh(): Gag | null;
  enhance(root: unknown): void;
  stop(): void;
  active(): Gag | null;
}

export function createSaturdayFools(env: FoolsEnv = defaultFoolsEnv()): FoolsController {
  const { doc, win, storage } = env;
  let current: Gag | null = null;
  let undo: (() => unknown) | null = null;
  let banner: HTMLElement | null = null;
  let midnightTimer: unknown = null;

  const clearTimer = () => {
    if (midnightTimer !== null) win?.clearTimeout?.(midnightTimer);
    midnightTimer = null;
  };

  function stop(): void {
    clearTimer();
    try {
      undo?.();
    } catch {
      // A gag's undo failing must not keep the banner or the timer around.
    }
    undo = null;
    banner?.remove?.();
    banner = null;
    current = null;
  }

  function showBanner(gag: Gag, key: string): void {
    if (bannerClosedToday(storage, key) || !doc?.body) return;
    const body = doc.body;
    banner = createBanner(doc, gag, () => {
      rememberBannerClosed(storage, key);
      banner?.remove?.();
      banner = null;
    });
    body.prepend(banner);
  }

  function start(gag: Gag, now: Date): void {
    current = gag;
    const run = gagRunner(gag, env.reducedMotion?.() === true);
    if (run) {
      try {
        const result = run(doc, { win });
        undo = typeof result === "function" ? () => Reflect.apply(result, undefined, []) : null;
      } catch {
        undo = null;
      }
    }
    showBanner(gag, localDateKey(now));
    midnightTimer = win?.setTimeout?.(refresh, msUntilLocalMidnight(now)) ?? null;
  }

  function refresh(): Gag | null {
    const now = env.now();
    const gag = foolsMetaOn(doc) ? gagForDate(env.gags, now) : null;
    if (gag === current) return current;
    stop();
    if (gag) start(gag, now);
    return current;
  }

  function enhance(root: unknown): void {
    const gag = current;
    if (!gag || typeof gag.enhance !== "function") return;
    if (!gagRunner(gag, env.reducedMotion?.() === true)) return;
    try {
      gag.enhance(root, { win });
    } catch {
      // Isolated: a failing enhance never breaks the page render.
    }
  }

  return { refresh, enhance, stop, active: () => current };
}

let controller: FoolsController | null = null;

// Called once by fun-gate.js: start, and re-check on visibility / focus so a
// tab left open past local midnight drops the gag.
export function startSaturdayFools(env: FoolsEnv = defaultFoolsEnv()): FoolsController {
  if (controller) return controller;
  const started = createSaturdayFools(env);
  controller = started;
  started.refresh();
  env.doc?.addEventListener?.("visibilitychange", () => started.refresh());
  env.win?.addEventListener?.("focus", () => started.refresh());
  return started;
}

export function enhanceSaturdayFools(root: unknown): void {
  controller?.enhance(root);
}
