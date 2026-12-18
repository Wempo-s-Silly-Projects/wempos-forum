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

// Filter query language (Discourse-parity A28, module list-filter;
// api/list-filter.ts): the /filter page. One search box holding the tokens
// (board:general by:ann solved:yes ...), the matching root posts below, and
// older/newer links. The form posts through the shared form handler to the
// same clean /filter?q= path. Everything is textContent.
import { fieldOf } from "./api.js";
import { boardLabel } from "./boards.js";
import { t } from "./i18n.js";
import { formatJoinedDate, threadExcerpt, threadPath } from "./profile-extras.js";

export const LIST_FILTER_MODULE = "list-filter";
export const LIST_FILTER_FORM = "list-filter";
export const FILTER_PATH = "/filter";
const MAX_CHARS = 200;

                                                        

export const cleanFilterQuery = (raw         )         => String(raw ?? "").trim().slice(0, MAX_CHARS);
const queryString = (query             )         => {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.page > 0) params.set("page", String(query.page));
  const text = params.toString();
  return text ? "?" + text : "";
};
export const filterPagePath = (query             )         => FILTER_PATH + queryString(query);
export const filterApiPath = (query             )         => "/api/list-filter" + queryString(query);

                                                                                                                                                  

/** The reply, read field by field: rows, hasMore, ignored tokens. */
export function readFilterReply(data         )                                                                 {
  const list = fieldOf(data, "rows");
  const rows = (Array.isArray(list) ? list : []).flatMap((row         )                  => {
    const id = fieldOf(row, "id");
    return Number.isFinite(Number(id)) ? [{
      id, board: String(fieldOf(row, "board") ?? "general"), author: String(fieldOf(row, "author") ?? ""),
      excerpt: String(fieldOf(row, "excerpt") ?? ""), createdAt: String(fieldOf(row, "createdAt") ?? ""),
      replies: Number(fieldOf(row, "replies")) || 0,
      ...(typeof fieldOf(row, "likes") === "number" ? { likes: Number(fieldOf(row, "likes")) } : {}),
    }] : [];
  });
  const ignored = fieldOf(data, "ignored");
  return { rows, hasMore: fieldOf(data, "hasMore") === true, ignored: Array.isArray(ignored) ? ignored.map(String) : [] };
}

export function appLink(document          , href        , label        , className        )                    {
  const link = document.createElement("a");
  link.className = className;
  link.setAttribute("href", href);
  link.setAttribute("data-app-link", "");
  link.textContent = label;
  return link;
}

function createForm(document          , query             )                  {
  const form = document.createElement("form");
  form.className = "user-directory-search";
  form.setAttribute("role", "search");
  form.dataset.form = LIST_FILTER_FORM;
  const input = document.createElement("input");
  input.setAttribute("type", "search");
  input.setAttribute("name", "q");
  input.setAttribute("maxlength", String(MAX_CHARS));
  input.setAttribute("aria-label", t("filter.inputLabel"));
  input.value = query.q;
  const button = document.createElement("button");
  button.setAttribute("type", "submit");
  button.className = "button";
  button.textContent = t("common.search");
  form.append(input, button);
  return form;
}

/** The whole page body for one query and its reply. */
export function createFilterPage(document          , query             , data         , locale         )              {
  const page = document.createElement("section");
  page.className = "list-filter";
  page.append(createForm(document, query));
  const help = document.createElement("p");
  help.className = "muted";
  help.textContent = t("filter.help");
  page.append(help);
  const syntax = document.createElement("code");
  syntax.className = "list-filter-syntax";
  // i18n-ignore: filter token syntax is literal and must be typed exactly as written
  syntax.textContent = "board:<slug> by:<name> solved:yes|no replies:none|some after:yyyy-mm-dd before:yyyy-mm-dd order:new|active";
  page.append(syntax);
  const reply = readFilterReply(data);
  if (reply.ignored.length) {
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = t("filter.ignored", { terms: reply.ignored.join(" ") });
    page.append(note);
  }
  page.append(createResultList(document, reply.rows, locale));
  if (reply.hasMore) {
    page.append(appLink(document, filterPagePath({ q: query.q, page: query.page + 1 }), t("userDirectory.next"), "user-directory-next"));
  }
  return page;
}

/** One list of post rows (the /filter and /top pages share it); a row with a `likes` count shows it. */
export function createResultList(document          , rows                 , locale         )              {
  const list = document.createElement("ul");
  list.className = "user-summary-list";
  if (!rows.length) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = t("userSummary.empty");
    list.append(empty);
  }
  for (const row of rows) {
    const item = document.createElement("li");
    item.className = "user-summary-item";
    item.append(appLink(document, threadPath(row.id), threadExcerpt(row.excerpt) || t("profile.threadUntitled"), "user-summary-link"));
    const meta = document.createElement("span");
    meta.className = "user-summary-count";
    meta.textContent = boardLabel(row.board) + " · " + row.author + " · " + row.replies
      + (row.likes === undefined ? "" : " · " + t("userSummary.likesReceived") + " " + row.likes);
    const when = document.createElement("time");
    when.className = "user-summary-time";
    when.dateTime = row.createdAt;
    when.textContent = formatJoinedDate(row.createdAt, locale);
    item.append(meta, when);
    list.append(item);
  }
  return list;
}
