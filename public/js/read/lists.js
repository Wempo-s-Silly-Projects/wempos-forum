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

// Lists anybody can look at: members, the leaderboard, top posts, posts by
// filter, and tags.
import { api } from "../core/api.js";
import { boardLabel } from "../core/boards.js";
import { el, heading } from "../core/dom.js";
import { currentLocale, t, tn } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { polish } from "../core/polish.js";
import { navigate } from "../core/router.js";
import { moduleOptedIn } from "../core/site.js";
import { maskedExcerpt } from "../shared/markdown-core.js";
import { DIRECTORY_ORDERS, DIRECTORY_PERIODS, TOP_PERIODS } from "../shared/routes.js";
import { tagChips } from "./tags.js";

const EXCERPT_CHARS = 120;
const FILTER_CHARS = 200;

const excerpt = (body) => maskedExcerpt(String(body ?? "").replace(/\s+/g, " ").trim(), EXCERPT_CHARS);
const empty = (text) => el("p", { class: "empty-state", text });
/** path plus the values that say something. */
function address(path, values) {
  const query = new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();
  return query ? `${path}?${query}` : path;
}
const isDate = (when) => !Number.isNaN(new Date(when ?? NaN).getTime());
const date = (when, options) => (isDate(when) ? new Date(when).toLocaleDateString(currentLocale(), options) : "");
const number = (value) => (Number(value) || 0).toLocaleString(currentLocale());
const memberLink = (username, name) => el("a", { class: name, href: profileHref(username), text: username });
const header = (label, options = {}, ...children) => el("th", { scope: "col", ...options, text: children.length ? undefined : label }, ...children);
const table = (name, headers, rows, options = {}) => el("table", { class: name, ...options }, el("thead", {}, el("tr", {}, headers)), el("tbody", {}, rows));

// ---- Members (module "user-directory")

const COLUMNS = [["likes_received", "likesReceived"], ["likes_given", "likesGiven"], ["posts", "posts"], ["replies", "replies"]];
// What an address says without saying it.
const usersQuery = ({ order, period, page, name }) => ({
  order: order === DIRECTORY_ORDERS[0] ? null : order, period: period === DIRECTORY_PERIODS[0] ? null : period, page, name,
});
const usersAddress = (asked) => address("/users", usersQuery(asked));

function usersTable(asked, members) {
  // Likes stay away where they may not be shown.
  const columns = COLUMNS.filter(([, field]) => members.some((member) => member[field] !== undefined));
  const sortHeader = (order, label) => header(label, { "aria-sort": order === asked.order ? "descending" : null },
    el("a", { class: "user-directory-sort", href: usersAddress({ ...asked, order, page: 0 }), text: label }));
  return table("user-directory-table",
    [header(t("userDirectory.member")), ...columns.map(([order, field]) => sortHeader(order, t(`userSummary.${field}`))), sortHeader("joined", t("userDirectory.joined"))],
    members.map((member) => el("tr", {},
      el("td", {}, memberLink(member.username, "user-directory-name")),
      columns.map(([, field]) => el("td", { class: "user-directory-count", text: number(member[field]) })),
      el("td", {}, el("time", { class: "user-directory-joined", datetime: member.joinedAt, text: date(member.joinedAt) })))));
}

const usersSearch = ({ order, period, name }) => el("form", { class: "user-directory-search", role: "search", data: { form: "user-directory-search" } },
  el("input", { type: "hidden", name: "order", value: order }), el("input", { type: "hidden", name: "period", value: period }),
  el("input", { type: "search", name: "name", maxlength: 32, "aria-label": t("userDirectory.searchLabel"), placeholder: t("userDirectory.searchLabel"), value: name }),
  el("button", { type: "submit", text: t("userDirectory.searchButton") }));

async function users({ main, route, signal }) {
  const { order, period, page, query: name } = route;
  const asked = { order, period, page, name };
  const { members, more } = await api(address("/api/user-directory", usersQuery(asked)), { signal });
  const step = (by, what) => el("a", { class: `user-directory-${what}`, href: usersAddress({ ...asked, page: page + by }), text: t(`userDirectory.${what}`) });
  main.append(heading(t("app.pageUsers"), 2), el("section", { class: "user-directory" },
    usersSearch(asked),
    el("nav", { class: "user-directory-periods", "aria-label": t("userDirectory.periodsLabel") }, DIRECTORY_PERIODS.map((choice) => el("a", {
      class: "user-directory-period", href: usersAddress({ ...asked, period: choice, page: 0 }), "aria-current": choice === period ? "true" : null,
      text: t(`userDirectory.period.${choice}`),
    }))),
    members.length ? usersTable(asked, members) : empty(t("userDirectory.empty")),
    (page > 0 || more) && el("nav", { class: "user-directory-pager", "aria-label": t("userDirectory.pagerLabel") }, page > 0 && step(-1, "prev"), more && step(1, "next"))));
}

// ---- Rows of posts, for the filter and the top pages

const postRow = ({ id, board, author, excerpt: text, createdAt, replies, likes }) => el("li", { class: "user-summary-item" },
  el("a", { class: "user-summary-link", href: `/posts/${Number(id)}`, text: excerpt(text) || t("profile.threadUntitled") }),
  el("span", { class: "user-summary-count", text: [boardLabel(board), author, Number(replies) || 0, likes !== undefined && `${t("userSummary.likesReceived")} ${likes}`]
    .filter((part) => part !== false).join(" \u00b7 ") }),
  el("time", { class: "user-summary-time", datetime: createdAt, text: date(createdAt, { year: "numeric", month: "long", day: "numeric" }) }));
const postRows = (rows) => el("ul", { class: "user-summary-list" }, rows.length ? rows.map(postRow) : el("li", { class: "empty-state", text: t("userSummary.empty") }));
const nextPage = (href) => el("a", { class: "user-directory-next", href, text: t("userDirectory.next") });

// ---- Filter (module "list-filter")

const FILTER_WORDS = "board:<slug> by:<name> solved:yes|no replies:none|some after:yyyy-mm-dd before:yyyy-mm-dd order:new|active";
const filterForm = (query) => el("form", { class: "user-directory-search", role: "search", data: { form: "list-filter" } },
  el("input", { type: "search", name: "q", maxlength: FILTER_CHARS, "aria-label": t("filter.inputLabel"), value: query }),
  el("button", { type: "submit", class: "button", text: t("common.search") }));

async function filter({ main, route, signal }) {
  const { query: q, page } = route;
  const { rows, hasMore, ignored } = await api(address("/api/list-filter", { q, page }), { signal });
  main.append(heading(t("app.pageFilter"), 2), el("section", { class: "list-filter" },
    filterForm(q), el("p", { class: "muted", text: t("filter.help") }), el("code", { class: "list-filter-syntax", text: FILTER_WORDS }),
    ignored?.length > 0 && el("p", { class: "muted", text: t("filter.ignored", { terms: ignored.join(" ") }) }),
    postRows(rows), hasMore && nextPage(address("/filter", { q, page: page + 1 }))));
}

// ---- Top posts (module "top-lists")

const DEFAULT_TOP = "month";
const topAddress = (period, page = 0) => address("/top", { period: period === DEFAULT_TOP ? null : period, page });

async function top({ main, route, signal }) {
  const { period, page } = route;
  const { rows, hasMore } = await api(address("/api/top-lists", { period, page }), { signal });
  main.append(heading(t("app.pageTop"), 2), el("section", { class: "top-lists" },
    el("nav", { class: "leaderboard-periods", "aria-label": t("userDirectory.periodsLabel") }, TOP_PERIODS.map((choice) => el("a", {
      class: "leaderboard-period", href: topAddress(choice), "aria-current": choice === period ? "page" : null,
      text: t(choice === "day" ? "topLists.period.day" : `userDirectory.period.${choice}`),
    }))),
    postRows(rows), hasMore && nextPage(topAddress(period, page + 1))));
}

// ---- Leaderboard

function leaders(rows) {
  const count = (value, name = "leaderboard-count") => el("td", { class: name, text: number(value) });
  const withPoints = rows.some(({ score, reactionsReceived }) => score !== undefined || reactionsReceived !== undefined);
  return table("leaderboard-table",
    ["ux.lbRank", "ux.lbMember", "ux.lbThreads", "feed.repliesTitle", ...(withPoints ? ["dm.reactionsLabel", "ux.lbScore"] : [])].map((key) => header(t(key))),
    rows.map(({ username, threads, replies, reactionsReceived, score }, index) => {
      const points = count(score, "leaderboard-score");
      points.dataset.countUp = Number(score) || 0;
      return el("tr", { class: "leaderboard-row" }, el("td", { class: "leaderboard-rank", text: `#${index + 1}` }),
        el("td", {}, memberLink(username, "leaderboard-name")), count(threads), count(replies), withPoints && [count(reactionsReceived), points]);
    }), { "aria-label": t("pages.leaderboardTitle") });
}

function leaderboardParts(reply) {
  const rows = reply.board?.leaderboard ?? reply.allTime?.leaderboard ?? [];
  const { weights } = reply;
  return [
    weights && el("p", { class: "muted leaderboard-points", text: t("gamification.pointsLine", { thread: weights.thread, reply: weights.reply, reaction: weights.reaction }) }),
    rows.length ? leaders(rows) : empty(t("pages.leaderboardEmpty")),
  ].filter(Boolean);
}

const LEADER_PERIODS = [["month", "gamification.periodMonth"], ["year", "gamification.periodYear"], ["all", "gamification.periodAll"]];
/** With points (module "discourse-gamification") there's a board for the month and the year too. */
function periodButtons(body, signal) {
  const buttons = LEADER_PERIODS.map(([period, key]) => el("button", {
    type: "button", class: "button button-quiet leaderboard-period", "aria-pressed": String(period === "all"), data: { period }, text: t(key),
    on: { click: ({ currentTarget }) => show(currentTarget) },
  }));
  let wanted = null;
  async function show(button) {
    wanted = button;
    for (const other of buttons) other.setAttribute("aria-pressed", String(other === button));
    // It failed: the board you had stays.
    const reply = await api(`/api/leaderboard?period=${button.dataset.period}`, { signal }).catch(() => null);
    if (!reply || wanted !== button) return;
    body.replaceChildren(...leaderboardParts(reply));
    polish(body);
  }
  return el("div", { class: "leaderboard-periods", role: "group", "aria-label": t("gamification.periodsLabel") }, buttons);
}

async function leaderboard({ main, signal }) {
  const withPeriods = moduleOptedIn("discourse-gamification");
  const reply = await api(withPeriods ? "/api/leaderboard?period=all" : "/api/leaderboard", { signal });
  main.append(heading(t("pages.leaderboardTitle"), 2));
  if (withPeriods) {
    const body = el("div", { class: "leaderboard-body" }, leaderboardParts(reply));
    main.append(periodButtons(body, signal), body);
  } else main.append(...leaderboardParts(reply));
  if (moduleOptedIn("user-directory")) {
    main.append(el("p", { class: "user-directory-all" }, el("a", { class: "user-directory-all-link", href: "/users", text: t("userDirectory.allMembers") })));
  }
}

// ---- Tags

async function tags({ main, signal }) {
  const reply = await api("/api/tags", { signal });
  main.append(heading(t("nav.tags"), 2), el("div", { class: "tag-index" }, tagChips(reply.tags) ?? empty(t("tags.none"))));
}

const tagPath = (slug, before) => address(`/api/tags/${encodeURIComponent(slug)}/posts`, { before });
const taggedPosts = (posts) => el("ol", { class: "tag-threads" }, posts.map(({ id, excerpt: text, board, replyCount, authorName }) => el("li", { class: "tag-thread" },
  el("a", { class: "tag-thread-link", href: `/posts/${Number(id)}`, text: excerpt(text) }),
  el("span", { class: "tag-thread-meta muted", text: [authorName, boardLabel(board), tn("counts.replies", Number(replyCount) || 0)].filter(Boolean).join(t("counts.separator")) }))));
const moreTagged = (slug, before) => el("button", {
  type: "button", class: "button button-secondary", data: { action: "load-more-tag", slug, before }, text: t("feed.loadOlderPosts"),
});

async function tag({ main, route, signal }) {
  const { slug } = route;
  const reply = await api(tagPath(slug), { signal }).catch((error) => {
    // With hashtags on, a word nobody made a tag of is only an empty page.
    if (error.status !== 404 || !moduleOptedIn("hashtags")) throw error;
    return { tag: { label: `#${slug}` }, threads: [] };
  });
  main.append(heading(t("tags.pageTitle", { label: reply.tag?.label ?? "" }), 2), el("div", { class: "tag-page" },
    reply.threads.length ? taggedPosts(reply.threads) : empty(t("tags.empty")),
    reply.nextBefore && moreTagged(slug, reply.nextBefore)));
}

async function loadMoreTag(button) {
  const { slug, before } = button.dataset;
  const { threads, nextBefore } = await api(tagPath(slug, before));
  if (threads.length) button.before(taggedPosts(threads));
  button.replaceWith(...(nextBefore ? [moreTagged(slug, nextBefore)] : []));
}

export const PAGES = { users, filter, top, leaderboard, tags, tag };
export const ACTIONS = { "load-more-tag": loadMoreTag };
export const FORMS = {
  "user-directory-search": (_, text) => navigate(usersAddress({ order: text("order"), period: text("period"), page: 0, name: text("name").trim().toLowerCase() })),
  "list-filter": (_, text) => navigate(address("/filter", { q: text("q").trim().slice(0, FILTER_CHARS) })),
};
