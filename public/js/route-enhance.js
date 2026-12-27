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

// After-render polish (Batch J): once a route has painted, app.js hands the
// page here. Each step loads its vendored library only when the page has
// something for it (a sortable table, a counter, an animated list), and a
// library that fails to load leaves the page exactly as rendered.
import { prefersReducedMotion } from "./focus-utils.js";
import { prepareTooltips } from "./tooltips.js";
import { currentLocale } from "./i18n.js";
import { loadVendorScripts } from "./vendor-load.js";

                                   
                                                     
                        
                                                                                                           
                       
                                                                                    

const quietly =    (promise            )                    => promise.catch(() => {});

let touched                       = null;
export function firstTouch(target              = globalThis)                {
  touched ??= new Promise((resolve) => {
    for (const name of ["pointerdown", "keydown"]) target.addEventListener(name, () => resolve(), { once: true, passive: true });
  });
  return touched;
}

export function enhanceRoute(root                               , { win = globalThis }                      = {})                     {
  prepareTooltips(root);
  const jobs                     = [];
  if (sortableTables(root).length) {
    jobs.push(quietly(loadTablesort().then((Tablesort) => makeTablesSortable(root, { Tablesort }))));
  }
  const still = prefersReducedMotion(win);
  if (!still && root?.querySelector?.("[data-count-up]")) {
    jobs.push(quietly(import("./vendor/countUp.js").then(({ CountUp }) => countUpStats(root, { CountUp, win }))));
  }
  // Lists only move once the reader does something, so this one waits for
  // that, and nobody waits for it (it isn't one of the jobs).
  if (!still && motionTargets(root).length) {
    void quietly(firstTouch().then(() => import("./vendor/auto-animate.js"))
      .then(({ default: autoAnimate }) => animateLists(root, { autoAnimate, win })));
  }
  return Promise.all(jobs);
}

// Stat counters (Batch J): a number marked data-count-up="<n>" (the
// leaderboard scores) ticks up from zero once, with the vendored CountUp.js
// (MIT), formatted for the reader's locale. The final number is already in
// the markup, so under prefers-reduced-motion (or if CountUp fails to load)
// the reader just sees it, static.

const COUNT_ATTRIBUTE = "data-count-up";
const DONE_ATTRIBUTE = "data-counted";
const COUNT_SECONDS = 1.2;

export function countUpStats(
  root                               ,
  { CountUp, win = globalThis, locale = currentLocale() }                                                              = {},
)       {
  if (typeof CountUp !== "function" || prefersReducedMotion(win)) return;
  const format = (value        )         => Math.round(value).toLocaleString(locale);
  root?.querySelectorAll?.             ("[" + COUNT_ATTRIBUTE + "]")?.forEach((node) => {
    if (node.hasAttribute(DONE_ATTRIBUTE)) return;
    const end = Number(node.getAttribute(COUNT_ATTRIBUTE));
    if (!Number.isFinite(end)) return;
    node.setAttribute(DONE_ATTRIBUTE, "");
    new CountUp(node, end, { duration: COUNT_SECONDS, formattingFn: format }).start();
  });
}

// Sortable tables (Batch J): the leaderboard and the desk's visit tables
// sort by any column with the vendored tablesort (MIT) and its number
// plugin. tablesort makes each header a focusable columnheader that sorts on
// click or Enter and keeps aria-sort on the sorted one, so screen readers
// hear the order. Sorting is client-only, over the rows already shown.

export const SORTABLE_TABLE_SELECTOR = "table.leaderboard-table, table.visits-table"; // i18n-ignore
export const TABLESORT_SOURCES = Object.freeze([
  "/js/vendor/tablesort.min.js",
  "/js/vendor/tablesort.number.min.js",
]);
const SORTABLE_WIRED_ATTRIBUTE = "data-sortable";

export const loadTablesort = ()                         =>
  loadVendorScripts(globalThis.document, TABLESORT_SOURCES, () => Reflect.get(globalThis, "Tablesort")                             ); // i18n-ignore (global name)

export function sortableTables(root                               )            {
  return [...(root?.querySelectorAll?.(SORTABLE_TABLE_SELECTOR) ?? [])]
    .filter((table) => !table.hasAttribute(SORTABLE_WIRED_ATTRIBUTE));
}

export function makeTablesSortable(root                               , { Tablesort }                              )       {
  for (const table of sortableTables(root)) {
    table.setAttribute(SORTABLE_WIRED_ATTRIBUTE, "");
    new Tablesort(table);
  }
}

// List motion (Batch J): the vendored AutoAnimate (MIT) eases replies, poll
// rows and notifications in and out when they are added, removed or
// reordered. Each list is wired once; under prefers-reduced-motion nothing
// is wired at all, so lists change instantly exactly as before.

const LIST_SELECTOR = ".replies-list, .post-poll";
const ITEM_PARENT_SELECTOR = ".notification-item";
const MOTION_WIRED_ATTRIBUTE = "data-auto-animate";
const MOTION_MS = 180;

// The containers under `root` that get motion: reply lists, poll blocks and
// the parent of the notification rows.
export function motionTargets(root                               )                {
  const targets = new Set             (root?.querySelectorAll?.             (LIST_SELECTOR) ?? []);
  const item = root?.querySelector?.             (ITEM_PARENT_SELECTOR);
  if (item?.parentElement) targets.add(item.parentElement);
  return [...targets];
}

export function animateLists(
  root                               , { autoAnimate, win = globalThis }                                                 = {},
)       {
  if (typeof autoAnimate !== "function" || prefersReducedMotion(win)) return;
  for (const target of motionTargets(root)) {
    if (target.hasAttribute(MOTION_WIRED_ATTRIBUTE)) continue;
    target.setAttribute(MOTION_WIRED_ATTRIBUTE, "");
    autoAnimate(target, { duration: MOTION_MS });
  }
}
