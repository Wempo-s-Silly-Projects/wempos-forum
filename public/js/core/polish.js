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

// Nice extras around a page: the thin bar while it loads, tables you can
// sort, numbers that count up, lists that move softly, and a header that gets
// out of the way on a phone. The page works without any of them.
import { el, reducedMotion } from "./dom.js";
import { currentLocale } from "./i18n.js";
import { prepareTooltips } from "./tooltips.js";

const BAR_STEP_MS = 200;
const BAR_START = 0.08;
const BAR_END = 0.994;

/** start() shows the bar, done() finishes it. A newer page carries the same bar on. */
export function createProgressBar() {
  let bar = null;
  let part = 0;
  let timer = null;
  const paint = (to) => {
    part = to;
    bar.firstChild.style.transform = `translateX(${(document.dir === "rtl" ? 1 : -1) * (1 - part) * 100}%)`;
  };
  return {
    start() {
      if (bar) return;
      const still = reducedMotion();
      bar = el("div", { id: "nprogress", "aria-hidden": "true" }, el("div", { class: "bar" }, el("div", { class: "peg" })));
      if (!still) bar.firstChild.style.transition = `transform ${BAR_STEP_MS}ms ease`;
      document.body.append(bar);
      paint(BAR_START);
      if (!still) timer = setInterval(() => paint(Math.min(BAR_END, part + (1 - part) * 0.08)), BAR_STEP_MS);
    },
    done() {
      if (!bar) return;
      clearInterval(timer);
      const finished = bar;
      paint(1);
      bar = null;
      if (reducedMotion()) finished.remove();
      else setTimeout(() => finished.remove(), BAR_STEP_MS);
    },
  };
}

const SORTABLE = "table.leaderboard-table, table.visits-table";
const asNumber = (text) => {
  const plain = text.replace(/[^\d.-]/g, "");
  return /\d/.test(plain) && !/\p{L}/u.test(text) ? Number(plain) : NaN;
};
/** Numbers by size, words by the alphabet. */
export function compareCells(a, b) {
  const [first, second] = [asNumber(a), asNumber(b)];
  return Number.isNaN(first) || Number.isNaN(second) ? a.localeCompare(b, currentLocale()) : first - second;
}

function makeSortable(table) {
  const headers = [...table.tHead?.rows[0]?.cells ?? []];
  const body = table.tBodies[0];
  if (!headers.length || !body) return;
  table.dataset.sortable = "";
  const sortBy = (header) => {
    const down = header.getAttribute("aria-sort") === "ascending";
    for (const other of headers) other.removeAttribute("aria-sort");
    header.setAttribute("aria-sort", down ? "descending" : "ascending");
    const cell = (row) => row.cells[header.cellIndex]?.textContent.trim() ?? "";
    body.append(...[...body.rows].sort((a, b) => compareCells(cell(a), cell(b)) * (down ? -1 : 1)));
  };
  for (const header of headers) {
    header.tabIndex = 0;
    header.setAttribute("role", "columnheader");
    header.addEventListener("click", () => sortBy(header));
    header.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      sortBy(header);
    });
  }
}

const COUNT_MS = 1200;
function countUp(node) {
  const end = Number(node.dataset.countUp);
  if (!Number.isFinite(end)) return;
  node.dataset.counted = "";
  const startedAt = performance.now();
  const step = (now) => {
    const part = Math.min(1, Math.max(0, now - startedAt) / COUNT_MS);
    // Fast first, then slowly to the last number.
    node.textContent = Math.round(end * (part === 1 ? 1 : 1 - 2 ** (-10 * part))).toLocaleString(currentLocale());
    if (part < 1 && node.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const MOVE_MS = 180;
async function moveSoftly(root) {
  const lists = new Set(root.querySelectorAll(".replies-list, .post-poll"));
  const notifications = root.querySelector(".notification-item")?.parentElement;
  if (notifications) lists.add(notifications);
  const fresh = [...lists].filter((list) => !("autoAnimate" in list.dataset));
  if (!fresh.length) return;
  const { default: autoAnimate } = await import("/js/vendor/auto-animate.js");
  for (const list of fresh) {
    list.dataset.autoAnimate = "";
    autoAnimate(list, { duration: MOVE_MS });
  }
}

/** After a page is painted, or a part of it. */
export function polish(root) {
  prepareTooltips(root);
  for (const table of root.querySelectorAll(SORTABLE)) if (!("sortable" in table.dataset)) makeSortable(table);
  if (reducedMotion()) return;
  root.querySelectorAll("[data-count-up]:not([data-counted])").forEach(countUp);
  // Offline, or the library's host is blocked: the lists change at once.
  moveSoftly(root).catch(() => {});
}

const SMALL_SCREEN = "(max-width: 640px)";
const HIDE_BELOW = 120;
const WIGGLE = 8;

/** On a phone the header slides away on the way down and comes back on the way up. */
export function startHidingHeader() {
  const header = document.querySelector(".site-header");
  if (!header || !matchMedia(SMALL_SCREEN).matches) return;
  header.classList.add("headroom");
  if (reducedMotion()) header.classList.add("headroom-still");
  let last = scrollY;
  let waiting = false;
  const pin = (pinned) => {
    header.classList.toggle("headroom--pinned", pinned);
    header.classList.toggle("headroom--unpinned", !pinned);
  };
  const look = () => {
    waiting = false;
    const now = Math.max(0, scrollY);
    const moved = now - last;
    // The keyboard is in it, so it stays.
    if (header.matches(":focus-within")) pin(true);
    else if (Math.abs(moved) >= WIGGLE || now <= HIDE_BELOW) pin(moved < 0 || now <= HIDE_BELOW);
    if (Math.abs(moved) >= WIGGLE) last = now;
  };
  addEventListener("scroll", () => {
    if (!waiting) requestAnimationFrame(look);
    waiting = true;
  }, { passive: true });
  header.addEventListener("focusin", () => pin(true));
}
