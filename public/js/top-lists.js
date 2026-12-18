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

// Top lists page (Discourse-parity A16, module top-lists): /top?period=&page=.
// Period tabs on top of the shared post list from list-filter.ts. There is no
// weekly tab on purpose ("this week" was removed from this forum).
import { t } from "./i18n.js";
import { appLink, createResultList, readFilterReply } from "./list-filter.js";

export const TOP_LISTS_MODULE = "top-lists";
export const TOP_PATH = "/top";
export const TOP_PERIODS = Object.freeze(["day", "month", "year", "all"]         );
                                                     
                                                             

const PERIOD_KEYS                                      = Object.freeze({
  day: "topLists.period.day", month: "userDirectory.period.month", year: "userDirectory.period.year", all: "userDirectory.period.all",
});

/** Any unknown value falls back to the default tab instead of erroring. */
export const cleanTopPeriod = (raw         )            =>
  (TOP_PERIODS                      ).includes(raw) ? (raw             ) : "month";

const queryString = (query          )         => {
  const params = new URLSearchParams();
  if (query.period !== "month") params.set("period", query.period);
  if (query.page > 0) params.set("page", String(query.page));
  const text = params.toString();
  return text ? "?" + text : "";
};
export const topPagePath = (query          )         => TOP_PATH + queryString(query);
export const topApiPath = (query          )         =>
  "/api/top-lists?period=" + query.period + (query.page > 0 ? "&page=" + query.page : "");

/** The whole page body for one period and its reply. */
export function createTopPage(document          , query          , data         , locale         )              {
  const page = document.createElement("section");
  page.className = "top-lists";
  const tabs = document.createElement("nav");
  tabs.className = "leaderboard-periods";
  tabs.setAttribute("aria-label", t("userDirectory.periodsLabel"));
  for (const period of TOP_PERIODS) {
    const tab = appLink(document, topPagePath({ period, page: 0 }), t(PERIOD_KEYS[period]), "leaderboard-period");
    if (period === query.period) tab.setAttribute("aria-current", "page");
    tabs.append(tab);
  }
  page.append(tabs);
  const reply = readFilterReply(data);
  page.append(createResultList(document, reply.rows, locale));
  if (reply.hasMore) {
    page.append(appLink(document, topPagePath({ period: query.period, page: query.page + 1 }), t("userDirectory.next"), "user-directory-next"));
  }
  return page;
}
