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

// Member directory page (Discourse-parity D4, Discourse core's user
// directory): /users lists members from GET /api/user-directory. Sorting and
// the time range are plain links (the route carries them), the name box is a
// form whose handler navigates to the same clean path, and paging is
// previous/next links. Everything is textContent; numbers carry data-sort.
import { currentLocale, t } from "./i18n.js";
import { USER_DIRECTORY_ORDERS, USER_DIRECTORY_PERIODS } from "./router.js";

export const USER_DIRECTORY_MODULE = "user-directory";
export const USER_DIRECTORY_FORM = "user-directory-search";
export const USERS_PATH = "/users";

                                                                                           
                               
                                                                                                                
  
                                                                       
                                                                                        
                                                                        

const ORDERS                    = USER_DIRECTORY_ORDERS;
const PERIODS                    = USER_DIRECTORY_PERIODS;
const DEFAULT_ORDER = ORDERS[0] ?? "likes_received";
const DEFAULT_PERIOD = PERIODS[0] ?? "all";
const text = (key        )         => String(t(key, undefined));

// feedback: true columns go when the server held the numbers back
// (Australian visitors get no feedback counts, api/core/feedback-counts.ts).
const COLUMNS                                                                                     = Object.freeze([
  { order: "likes_received", label: "userSummary.likesReceived", field: "likesReceived", feedback: true },
  { order: "likes_given", label: "userSummary.likesGiven", field: "likesGiven", feedback: true },
  { order: "posts", label: "userSummary.posts", field: "posts" },
  { order: "replies", label: "userSummary.replies", field: "replies" },
]);

function clean(query             = {})                 {
  const order = String(query.order ?? "");
  const period = String(query.period ?? "");
  const page = Number(query.page);
  return {
    order: ORDERS.includes(order) ? order : DEFAULT_ORDER,
    period: PERIODS.includes(period) ? period : DEFAULT_PERIOD,
    page: Number.isSafeInteger(page) && page > 0 ? page : 0,
    name: typeof query.name === "string" ? query.name.trim().toLowerCase().slice(0, 32) : "",
  };
}

function queryString(query            )         {
  const { order, period, page, name } = clean(query);
  const params = new URLSearchParams();
  if (order !== DEFAULT_ORDER) params.set("order", order);
  if (period !== DEFAULT_PERIOD) params.set("period", period);
  if (page) params.set("page", String(page));
  if (name) params.set("name", name);
  const search = params.toString();
  return search ? "?" + search : "";
}

// The page link for a query: only non-default values ride the URL.
export const directoryPagePath = (query            )         => USERS_PATH + queryString(query);
// The API read for a route.
export const directoryApiPath = (query            )         => "/api/user-directory" + queryString(query);

function appLink(document          , href        , label        , className        )                    {
  const link = document.createElement("a");
  link.className = className;
  link.setAttribute("href", href);
  link.setAttribute("data-app-link", "");
  link.textContent = label;
  return link;
}

function searchForm(document          , query                )                  {
  const form = document.createElement("form");
  form.className = "user-directory-search";
  form.setAttribute("role", "search");
  form.dataset.form = USER_DIRECTORY_FORM;
  for (const key of ["order", "period"]         ) {
    const hidden = document.createElement("input");
    hidden.setAttribute("type", "hidden");
    hidden.setAttribute("name", key);
    hidden.value = query[key];
    form.append(hidden);
  }
  const input = document.createElement("input");
  input.setAttribute("type", "search");
  input.setAttribute("name", "name");
  input.setAttribute("maxlength", "32");
  input.setAttribute("aria-label", text("userDirectory.searchLabel"));
  input.setAttribute("placeholder", text("userDirectory.searchLabel"));
  input.value = query.name;
  const button = document.createElement("button");
  button.setAttribute("type", "submit");
  button.textContent = text("userDirectory.searchButton");
  form.append(input, button);
  return form;
}

function periodNav(document          , query                )              {
  const nav = document.createElement("nav");
  nav.className = "user-directory-periods";
  nav.setAttribute("aria-label", text("userDirectory.periodsLabel"));
  for (const period of PERIODS) {
    const link = appLink(document, directoryPagePath({ ...query, period, page: 0 }),
      text("userDirectory.period." + period), "user-directory-period");
    if (period === query.period) link.setAttribute("aria-current", "true");
    nav.append(link);
  }
  return nav;
}

function headerCell(document          , query                , order               , label        )                       {
  const cell = document.createElement("th");
  cell.setAttribute("scope", "col");
  if (!order) {
    cell.textContent = text(label);
    return cell;
  }
  if (order === query.order) cell.setAttribute("aria-sort", "descending");
  cell.append(appLink(document, directoryPagePath({ ...query, order, page: 0 }), text(label), "user-directory-sort"));
  return cell;
}

function numberCell(document          , value         , locale        )                       {
  const cell = document.createElement("td");
  cell.className = "user-directory-count";
  const number = Number(value) || 0;
  cell.setAttribute("data-sort", String(number));
  cell.textContent = number.toLocaleString(locale);
  return cell;
}

                                       
const visibleColumns = (members                            )                    => {
  const hidden = members.length > 0 && members.every((member) => member.likesReceived === undefined && member.likesGiven === undefined);
  return hidden ? COLUMNS.filter((column) => !column.feedback) : COLUMNS;
};

function memberRow(document          , member                 , locale        , columns                   )                      {
  const row = document.createElement("tr");
  const name = document.createElement("td");
  name.append(appLink(document, "/users/" + encodeURIComponent(member.username), member.username, "user-directory-name"));
  const joined = document.createElement("td");
  const time = document.createElement("time");
  time.className = "user-directory-joined";
  time.setAttribute("datetime", String(member.joinedAt));
  const date = new Date(member.joinedAt);
  time.textContent = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(locale);
  joined.append(time);
  row.append(name, ...columns.map((column) => numberCell(document, member[column.field], locale)), joined);
  return row;
}

function table(document          , query                , members                   , locale        )                   {
  const element = document.createElement("table");
  element.className = "user-directory-table";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  const columns = visibleColumns(members);
  headRow.append(headerCell(document, query, null, "userDirectory.member"),
    ...columns.map((column) => headerCell(document, query, column.order, column.label)),
    headerCell(document, query, "joined", "userDirectory.joined"));
  head.append(headRow);
  const body = document.createElement("tbody");
  body.append(...members.map((member) => memberRow(document, member, locale, columns)));
  element.append(head, body);
  return element;
}

function pager(document          , query                , more         )                     {
  if (!query.page && !more) return null;
  const nav = document.createElement("nav");
  nav.className = "user-directory-pager";
  nav.setAttribute("aria-label", text("userDirectory.pagerLabel"));
  if (query.page) nav.append(appLink(document, directoryPagePath({ ...query, page: query.page - 1 }), text("userDirectory.prev"), "user-directory-prev"));
  if (more) nav.append(appLink(document, directoryPagePath({ ...query, page: query.page + 1 }), text("userDirectory.next"), "user-directory-next"));
  return nav;
}

const isMember = (value         )                           =>
  typeof value === "object" && value !== null && typeof (value                          ).username === "string";

// createUserDirectory(document, data, locale) -> the page section.
export function createUserDirectory(document          , data                      , locale         = String(currentLocale()))              {
  const query = clean(data ?? {});
  const members = Array.isArray(data?.members) ? data.members.filter(isMember) : [];
  const section = document.createElement("section");
  section.className = "user-directory";
  section.append(searchForm(document, query), periodNav(document, query));
  if (members.length) {
    section.append(table(document, query, members, locale));
  } else {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = text("userDirectory.empty");
    section.append(empty);
  }
  const pages = pager(document, query, Boolean(data?.more));
  if (pages) section.append(pages);
  return section;
}

// The leaderboard's way in, only while the directory is on.
export function createAllMembersLink(document          )              {
  const paragraph = document.createElement("p");
  paragraph.className = "user-directory-all";
  paragraph.append(appLink(document, USERS_PATH, text("userDirectory.allMembers"), "user-directory-all-link"));
  return paragraph;
}
