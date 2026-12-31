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

// Your year on the forum, on your own profile (module "discourse-rewind").
import { api } from "../core/api.js";
import { boardLabel } from "../core/boards.js";
import { el } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { maskedExcerpt } from "../shared/markdown-core.js";

const EXCERPT_CHARS = 120;
const STATS = [["posts", "userSummary.posts"], ["replies", "userSummary.replies"], ["likesReceived", "userSummary.likesReceived"],
  ["likesGiven", "userSummary.likesGiven"], ["activeDays", "rewind.activeDays"]];

const muted = (...children) => el("p", { class: "muted" }, ...children);
const monthName = (month) => new Date(Date.UTC(2024, month - 1)).toLocaleDateString(currentLocale(), { month: "long", timeZone: "UTC" });

function bestPost({ id, rootId, body }) {
  const text = maskedExcerpt(String(body ?? "").replace(/\s+/g, " ").trim(), EXCERPT_CHARS);
  return muted(`${t("rewind.topPost")} `, el("a", { href: `/posts/${rootId}${id === rootId ? "" : `#reply-${id}`}`, text: text || t("profile.threadUntitled") }));
}

function yearCard({ year, years = [], stats, busiestMonth, topBoard, topPost }, pick) {
  // Likes stay away where they may not be shown.
  const shown = STATS.filter(([name]) => stats[name] !== undefined);
  const didSomething = shown.some(([name]) => name !== "activeDays" && stats[name] > 0);
  return el("section", { class: "user-summary rewind" }, el("h2", { class: "user-summary-title", icon: "calendar", text: t("rewind.title", { year }) }),
    years.length > 1 && el("div", { class: "leaderboard-periods", role: "group", "aria-label": t("rewind.yearsLabel") }, years.map((other) => el("button", {
      type: "button", class: "button button-quiet leaderboard-period", "aria-pressed": String(other === year), on: { click: () => pick(other) }, text: other,
    }))),
    el("div", { class: "rewind-body" },
      el("dl", { class: "user-summary-stats" }, shown.map(([name, key]) => el("div", { class: "user-summary-stat" },
        el("dt", { class: "user-summary-stat-label", text: t(key) }), el("dd", { class: "user-summary-stat-value", text: stats[name] })))),
      didSomething ? [
        busiestMonth && muted(t("rewind.busiestMonth", { month: monthName(busiestMonth) })),
        topBoard && muted(t("rewind.topBoard", { board: boardLabel(topBoard) })), topPost && bestPost(topPost),
      ] : el("p", { class: "empty-state", text: t("rewind.empty") })));
}

/** Fills the box with a year; the buttons on it bring another one. It goes when there's nothing to show. */
export async function showYear(box, year = null) {
  const reply = await api(`/api/me/rewind${year ? `?year=${year}` : ""}`).catch(() => null);
  if (reply?.year) box.replaceChildren(yearCard(reply, (picked) => showYear(box, picked)));
  else box.remove();
}
