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

// v4.0 plan 4 Task 6: the standalone content pages — the rules page (site
// copy through the markdown subset) and the all-time leaderboard, plus the
// site-search submit and the rules save action. Bodies moved verbatim out of
// app.js.
import { api } from "../api.js";
import { addHeading, main, setMessage } from "../dom.js";
import { addText } from "../forms.js";
import { state } from "../state.js";
import { renderBodyBlocks } from "../render.js";
import { t, currentLocale } from "../i18n.js";
import { createLeaderboardTable } from "../leaderboard-table.js";
import { rememberSearch } from "../recent-searches.js";
import { fullSearchPagePath, searchPagePath } from "../search-filters.js";
import { siteModuleOn } from "../site-modules.js";

async function renderRulesRoute(context, version) {
  const data = await api("/api/rules");
  if (version !== state.renderVersion) return;
  addHeading(main, t("pages.rulesTitle"), 2);
  if (!data.rules) {
    addText(document, main, "p", t("pages.rulesEmpty"), "empty-state");
    return;
  }
  renderBodyBlocks({ body: data.rules }, document, main);
  if (data.updatedAt) {
    addText(document, main, "p", t("pages.rulesUpdated", { date: new Date(data.updatedAt).toLocaleString(currentLocale()) }), "muted");
  }
}

async function renderLeaderboardRoute(context, version) {
  const data = await api("/api/leaderboard");
  if (version !== state.renderVersion) return;
  addHeading(main, t("pages.leaderboardTitle"), 2);
  const rows = data.allTime.leaderboard;
  if (!rows.length) {
    addText(document, main, "p", t("pages.leaderboardEmpty"), "empty-state");
    return;
  }
  // Batch J: a sortable table (sortable-tables.js) with counting scores.
  main.append(createLeaderboardTable(document, rows));
}

async function submitSiteSearch(text) {
  const query = text("q").trim();
  // Wave 5.36: remembered in this browser only (account-scoped, never sent).
  rememberSearch(undefined, state.currentUser?.id ?? null, query);
  // The search module on: the header box opens the full-text page, which
  // links back to the classic people-and-threads search.
  state.router.navigate(siteModuleOn("search") ? fullSearchPagePath(query) : searchPagePath(query));
}
export const FORM_HANDLERS = {
  "site-search": (form, text) => submitSiteSearch(text),
};

export const ACTIONS = {
    "save-forum-rules": async () => {
      const input = document.querySelector("#rules-input");
      if (!input) return;
      await api("/api/rules", { method: "POST", body: input.value });
      state.router.navigate("/rules");
      setMessage(t("pages.rulesSaved"));
    },
};

export { renderRulesRoute, renderLeaderboardRoute };
