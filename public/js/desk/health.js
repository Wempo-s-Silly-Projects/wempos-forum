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

// How fast the forum feels and how often it's visited. Both only count: no
// member and no address is in here.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { count, empty, errorText, list, muted } from "./parts.js";
import { deskPart } from "./views.js";

const KEPT_DAYS = 90;
const WINDOWS = [7, 30];
const BANDS = Object.freeze({ good: "good", "needs-improvement": "needsWork", poor: "poor" });

const table = (name, caption, heads, rows) => el("table", { class: name }, el("caption", { text: caption }),
  el("thead", {}, el("tr", {}, heads.map((text, index) => el("th", { scope: "col", text, "data-sort-method": name === "visits-table" && index === 1 ? "number" : null })))),
  el("tbody", {}, rows));

// CLS has no unit; the rest are milliseconds.
const measured = (metric, value) => new Intl.NumberFormat(currentLocale(), metric === "CLS" ? { maximumFractionDigits: 3 }
  : { style: "unit", unit: "millisecond", maximumFractionDigits: 0 }).format(value);

function speedCell(metric, summary) {
  if (!Object.hasOwn(BANDS, summary?.band ?? "") || !Number.isFinite(summary.p75)) return el("td", { class: "health-cell health-none", text: t("desk.health.noData") });
  return el("td", { class: `health-cell health-${summary.band}` },
    el("span", { class: "health-value", text: measured(metric, summary.p75) }),
    el("span", { class: "health-band", text: t(`desk.health.${BANDS[summary.band]}`) }),
    el("span", { class: "health-samples muted", text: t("desk.health.samples", { count: count(summary.count) }) }));
}

const speed = ({ retentionDays, rows }) => el("div", { class: "visits-panel health-panel" },
  muted(t("desk.health.privacyNote", { days: retentionDays ?? KEPT_DAYS })),
  list(rows).length ? table("visits-table health-table", t("admin.section.siteHealth"),
    ["page", "metric", "week", "month"].map((column) => t(`desk.health.${column}Column`)),
    rows.map(({ route, metric, week, month }) => el("tr", {}, el("th", { scope: "row", text: route }), el("td", { text: metric }), speedCell(metric, week), speedCell(metric, month))))
    : empty("desk.health.empty"));

const viewsOf = ({ views }) => Number(views) || 0;

function visitTable(caption, column, field, rows) {
  const most = Math.max(1, ...rows.map(viewsOf));
  return table("visits-table", t(`desk.visits.${caption}`), [t(`desk.visits.${column}`), t("desk.visits.viewsColumn")], rows.map((row) => {
    const bar = el("span", { class: "visits-bar", "aria-hidden": "true" });
    bar.style.width = `${Math.round((viewsOf(row) / most) * 100)}%`;
    return el("tr", {}, el("td", { text: row[field] }), el("td", { class: "visits-count", "data-sort": String(viewsOf(row)) }, bar, el("span", { text: count(row.views) })));
  }));
}

function visitTables({ enabled, days, totals, routes, referrers }) {
  const sum = totals.reduce((all, row) => all + viewsOf(row), 0);
  return [
    !enabled && muted(t("desk.visits.disabled")),
    el("p", { class: "visits-total", text: t("desk.visits.total", { days, count: count(sum) }) }),
    ...(totals.length ? [
      visitTable("byDay", "dayColumn", "day", totals),
      visitTable("topPages", "pageColumn", "route", routes),
      referrers.length ? visitTable("topSites", "siteColumn", "host", referrers) : muted(t("desk.visits.noSites")),
    ] : [empty("desk.visits.empty")]),
  ].filter(Boolean);
}

const visitsPath = (days) => `/api/admin/analytics?days=${days}`;

function visits(first) {
  const body = el("div", { class: "visits-body" }, visitTables(first));
  const buttons = WINDOWS.map((days) => el("button", {
    type: "button", class: "button button-quiet", icon: "calendar", text: t("desk.visits.lastDays", { days }), "aria-pressed": String(days === first.days),
    on: { click: async ({ currentTarget }) => {
      try {
        body.replaceChildren(...visitTables(await api(visitsPath(days))));
        for (const each of buttons) each.setAttribute("aria-pressed", String(each === currentTarget));
      } catch (error) {
        body.append(el("p", { class: "form-error", role: "alert", text: errorText(error, "desk.visits.loadFailed") }));
      }
    } },
  }));
  return el("div", { class: "visits-panel" }, muted(t("desk.visits.privacyNote", { days: first.retentionDays ?? KEPT_DAYS })),
    el("div", { class: "visits-window", role: "group", "aria-label": t("desk.visits.windowLabel") }, buttons), body);
}

function push({ configured, membersOn, membersSignedIn, daily }) {
  const heads = [t("desk.visits.dayColumn"), ...["sent", "failed", "opened"].map((what) => t(`desk.push.${what}`))];
  return el("div", { class: "visits-panel" },
    !configured && muted(t("push.notSetUp")),
    el("p", { class: "visits-total", text: t("desk.push.optIn", { count: count(membersOn), total: count(membersSignedIn) }) }),
    daily.length > 0 && table("visits-table", t("push.title"), heads, daily.map(({ day, sent, failed, opened }) =>
      el("tr", {}, el("td", { text: day }), [sent, failed, opened].map((sum) => el("td", { class: "visits-count", text: count(sum) }))))));
}

// Numbers too small to show come as null.
const few = (number, least) => (number === null ? t("desk.newcomers.few", { least: count(least) }) : count(number));

function newcomers({ weeks, refusals, hiddenBelow, retentionDays }) {
  const cell = (number) => el("td", { class: "visits-count", text: few(number, hiddenBelow) });
  const heads = (...names) => names.map((name) => t(`desk.newcomers.${name}`));
  return el("div", { class: "visits-panel" },
    muted(t("desk.newcomers.privacyNote", { least: count(hiddenBelow), days: count(retentionDays) })),
    table("visits-table", t("desk.newcomers.title"), heads("weekColumn", "joined", "posted", "cameBack"), weeks.map(({ from, joined, posted, cameBack }) =>
      el("tr", {}, el("th", { scope: "row", text: from }), [joined, posted, cameBack].map(cell)))),
    refusals.length
      ? table("visits-table", t("desk.newcomers.refusedTitle"), heads("reasonColumn", "timesColumn"), refusals.map(({ reason, times }) =>
        el("tr", {}, el("th", { scope: "row", text: t(`desk.newcomers.reason.${reason}`) }), cell(times))))
      : empty("desk.newcomers.noRefusals"),
    muted(t("desk.newcomers.blockedNote")));
}

export const siteHealth = {
  load: async (ask) => {
    const [health, seen, pushed, arrivals] = await Promise.all([
      ask("/api/admin/site-health"), ask(visitsPath(WINDOWS[0])),
      // Extra: the page is fine without it.
      ask(`/api/admin/push-stats?days=${WINDOWS[1]}`).catch(() => null),
      ask("/api/admin/newcomers").catch(() => null),
    ]);
    return { health, seen, pushed, arrivals };
  },
  build: ({ health, seen, pushed, arrivals }) => [
    ...(arrivals ? [deskPart("desk.newcomers.title", "desk.newcomers.lede", newcomers(arrivals))] : []),
    speed(health), deskPart("admin.section.visits", "admin.lede.visits", visits(seen)),
    ...(pushed ? [deskPart("push.title", "desk.push.lede", push(pushed))] : [])],
};
