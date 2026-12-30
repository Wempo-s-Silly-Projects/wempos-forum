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

// Tables of members, and the leaderboard's own. The server draws that one too,
// for its first screen (api/first-screen.js).
import { el } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { moduleOptedIn } from "../core/site.js";

export const empty = (text) => el("p", { class: "empty-state", text });
export const number = (value) => (Number(value) || 0).toLocaleString(currentLocale());
export const memberLink = (username, name) => el("a", { class: name, href: profileHref(username), text: username });
export const header = (label, options = {}, ...children) => el("th", { scope: "col", ...options, text: children.length ? undefined : label }, ...children);
export const table = (name, headers, rows, options = {}) => el("table", { class: name, ...options }, el("thead", {}, el("tr", {}, headers)), el("tbody", {}, rows));

/** With points (module "discourse-gamification") there's a board for the month and the year too. */
export const withPeriods = () => moduleOptedIn("discourse-gamification");
export const leaderboardAddress = () => (withPeriods() ? "/api/leaderboard?period=all" : "/api/leaderboard");

function leaders(rows) {
  const count = (value, name = "leaderboard-count") => el("td", { class: name, text: number(value) });
  const withPoints = rows.some(({ score, reactionsReceived }) => score !== undefined || reactionsReceived !== undefined);
  return table("leaderboard-table",
    ["ux.lbRank", "ux.lbMember", "ux.lbThreads", "feed.repliesTitle", ...(withPoints ? ["ux.lbReactions", "ux.lbScore"] : [])].map((key) => header(t(key))),
    rows.map(({ username, threads, replies, reactionsReceived, score }, index) => {
      const points = count(score, "leaderboard-score");
      points.dataset.countUp = Number(score) || 0;
      return el("tr", { class: "leaderboard-row" }, el("td", { class: "leaderboard-rank", text: `#${index + 1}` }),
        el("td", {}, memberLink(username, "leaderboard-name")), count(threads), count(replies), withPoints && [count(reactionsReceived), points]);
    }), { "aria-label": t("pages.leaderboardTitle") });
}

export function leaderboardParts(reply) {
  const rows = reply.board?.leaderboard ?? reply.allTime?.leaderboard ?? [];
  const { weights } = reply;
  return [
    weights && el("p", { class: "muted leaderboard-points", text: t("gamification.pointsLine", { thread: weights.thread, reply: weights.reply, reaction: weights.reaction }) }),
    rows.length ? leaders(rows) : empty(t("pages.leaderboardEmpty")),
  ].filter(Boolean);
}
