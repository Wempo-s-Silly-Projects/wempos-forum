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

// Leaderboard table (Batch J): the all-time leaderboard as a real table, so
// route-enhance.js can sort it by any column and can tick
// the scores up. Counts carry data-sort with the raw number (locale
// separators never confuse the sort); names are textContent-only links.
import { currentLocale, t } from "./i18n.js";

// feedback: true columns go when the server held the numbers back
// (Australian visitors get no feedback counts, api/core/feedback-counts.ts).
const COLUMNS = Object.freeze([
  { label: "ux.lbRank", numeric: true, feedback: false },
  { label: "ux.lbMember", numeric: false, feedback: false },
  { label: "ux.lbThreads", numeric: true, feedback: false },
  { label: "feed.repliesTitle", numeric: true, feedback: false },
  { label: "dm.reactionsLabel", numeric: true, feedback: true },
  { label: "ux.lbScore", numeric: true, feedback: true },
]);

                                                                                                                                   

const feedbackHidden = (rows                             )          =>
  rows.length > 0 && rows.every((entry) => entry.score === undefined && entry.reactionsReceived === undefined);

function headerRow(document          , hideFeedback         )                      {
  const row = document.createElement("tr");
  for (const column of COLUMNS) {
    if (hideFeedback && column.feedback) continue;
    const cell = document.createElement("th");
    cell.setAttribute("scope", "col");
    if (column.numeric) cell.setAttribute("data-sort-method", "number");
    cell.textContent = t(column.label);
    row.append(cell);
  }
  return row;
}

function numberCell(document          , className        , value         , locale        )                       {
  const cell = document.createElement("td");
  cell.className = className;
  const number = Number(value) || 0;
  cell.setAttribute("data-sort", String(number));
  cell.textContent = number.toLocaleString(locale);
  return cell;
}

function bodyRow(document          , entry                  , index        , locale        , hideFeedback         )                      {
  const row = document.createElement("tr");
  row.className = "leaderboard-row";
  const rank = numberCell(document, "leaderboard-rank", index + 1, locale);
  rank.textContent = "#" + (index + 1);
  const name = document.createElement("td");
  const link = document.createElement("a");
  link.className = "leaderboard-name";
  link.textContent = entry.username;
  link.setAttribute("href", "/users/" + encodeURIComponent(entry.username));
  link.setAttribute("data-app-link", "");
  name.append(link);
  const score = numberCell(document, "leaderboard-score", entry.score, locale);
  score.setAttribute("data-count-up", String(Number(entry.score) || 0));
  row.append(rank, name,
    numberCell(document, "leaderboard-count", entry.threads, locale),
    numberCell(document, "leaderboard-count", entry.replies, locale));
  if (!hideFeedback) row.append(numberCell(document, "leaderboard-count", entry.reactionsReceived, locale), score);
  return row;
}

export function createLeaderboardTable(document          , rows                             , { locale = currentLocale() }                      = {})                   {
  const table = document.createElement("table");
  table.className = "leaderboard-table";
  table.setAttribute("aria-label", t("pages.leaderboardTitle"));
  const head = document.createElement("thead");
  const hideFeedback = feedbackHidden(rows);
  head.append(headerRow(document, hideFeedback));
  const body = document.createElement("tbody");
  for (const [index, entry] of rows.entries()) body.append(bodyRow(document, entry, index, locale, hideFeedback));
  table.append(head, body);
  return table;
}

// ---- points and leaderboards (C10, module discourse-gamification) ----

export const GAMIFICATION_MODULE = "discourse-gamification";
export const LEADERBOARD_PERIODS = Object.freeze([
  { id: "month", labelKey: "gamification.periodMonth" },
  { id: "year", labelKey: "gamification.periodYear" },
  { id: "all", labelKey: "gamification.periodAll" },
]         );
                                                                             

export const leaderboardApiPath = (period                     )         => "/api/leaderboard?period=" + period;

                                                                                                                                   

const field = (value         , key        )          =>
  value && typeof value === "object" ? Reflect.get(value, key) : undefined;
const count = (value         )         => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** Both reply shapes (module off: allTime; on: board + weights), checked field by field. */
export function readLeaderboardReply(data         )                   {
  const list = field(field(data, "board"), "leaderboard") ?? field(field(data, "allTime"), "leaderboard");
  const rows = Array.isArray(list)
    ? list.flatMap((row         )                     => {
      const username = field(row, "username");
      return typeof username === "string" && username ? [{
        username, score: field(row, "score"), threads: field(row, "threads"),
        replies: field(row, "replies"), reactionsReceived: field(row, "reactionsReceived"),
      }] : [];
    })
    : [];
  const weights = field(data, "weights");
  return {
    rows,
    weights: weights && typeof weights === "object"
      ? { thread: count(field(weights, "thread")), reply: count(field(weights, "reply")), reaction: count(field(weights, "reaction")) }
      : null,
  };
}

/** "each post is worth 2, each reply 1, each reaction 1." (no plural forms, numbers only) */
export function createPointsLine(document          , weights                                          )                       {
  const line = document.createElement("p");
  line.className = "muted leaderboard-points";
  line.textContent = t("gamification.pointsLine", { thread: weights.thread, reply: weights.reply, reaction: weights.reaction });
  return line;
}

/** Month / year / all-time buttons; the pressed one is marked, onPick runs on a click. */
export function createPeriodTabs(
  document          , current                     , onPick                                       ,
)                 {
  const box = document.createElement("div");
  box.className = "leaderboard-periods";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", t("gamification.periodsLabel"));
  const buttons                                             = [];
  for (const period of LEADERBOARD_PERIODS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-quiet leaderboard-period";
    button.textContent = t(period.labelKey);
    button.setAttribute("aria-pressed", String(period.id === current));
    button.addEventListener("click", () => {
      for (const [id, other] of buttons) other.setAttribute("aria-pressed", String(id === period.id));
      onPick(period.id);
    });
    buttons.push([period.id, button]);
    box.append(button);
  }
  return box;
}
