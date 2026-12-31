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

// The top of a profile: the name, what stands around it, and the bio. Shared
// with the server, which paints it before the app is up (api/first-screen.js).
import { el, heading } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { botChip, cakeChip, chip, isBot } from "../core/people.js";
import { moduleOptedIn } from "../core/site.js";
import { longDate } from "./bits.js";

export const profilePath = (username) => `/api/users/${encodeURIComponent(username)}`;

/** The whole page when there's no profile to show, else null. */
export function closedProfile({ unavailable, hidden, username }) {
  if (!unavailable && !hidden) return null;
  return [heading(unavailable ? t("profile.unavailableTitle") : username),
    el("p", { class: "empty-state", text: t(unavailable ? "profile.unavailableBody" : "profile.hiddenBody") })];
}

export const banner = ({ bannerColor, bannerText }) =>
  el("div", { class: "profile-banner", hidden: !bannerColor && !bannerText }, bannerText && el("span", { class: "profile-banner-text", text: bannerText }));
export const bioLine = ({ bio }) => el("p", { class: "profile-bio", text: bio || t("profile.noBio") });

// ---- badges --------------------------------------------------------------------------------

// Posts and replies together.
const BADGES = Object.freeze([[0, "profile.badgeNew"], [20, "profile.badgeStandard"], [100, "profile.badgeBig"], [1000, "profile.badgeMega"], [10_000, "profile.badgeFamous"]]);

export const badgeFor = (total) => BADGES.findLast(([from]) => total >= from)[1];

function nextBadge(total) {
  const next = BADGES.find(([from]) => from > total);
  const data = { funBadge: badgeFor(total) };
  if (!next) return el("p", { class: "profile-next-badge", data, text: t("profile.topBadge") });
  const text = t("profile.nextBadge", { badge: t(next[1]), done: total, goal: next[0] });
  return el("p", { class: "profile-next-badge", data }, el("span", { text }),
    el("progress", { class: "profile-next-badge-bar", max: next[0], value: total, "aria-label": text }));
}

/** The day somebody joined, a year or more ago. Days are UTC; February 29 counts as March 1 in other years. */
export function isCakeday(joinedAt, now = new Date()) {
  const joined = new Date(joinedAt ?? NaN);
  const year = now.getUTCFullYear();
  if (Number.isNaN(joined.getTime()) || year <= joined.getUTCFullYear()) return false;
  // Date.UTC turns a February 29 that doesn't exist into March 1.
  const day = new Date(Date.UTC(year, joined.getUTCMonth(), joined.getUTCDate()));
  return day.getUTCMonth() === now.getUTCMonth() && day.getUTCDate() === now.getUTCDate();
}

const ROLES = Object.freeze({ owner: "profile.roleOwner", admin: "profile.roleAdmin" });

const badgeRow = ({ username, role, earlyV2, joinedAt, flair }, total) => el("p", { class: "profile-flair-row" },
  Object.hasOwn(ROLES, role ?? "") && chip(role, t(ROLES[role])),
  isBot(username) && botChip(),
  earlyV2 === true && chip("v2", t("render.earlyV2"), t("render.earlyV2Title")),
  moduleOptedIn("discourse-cakeday") && isCakeday(joinedAt) && cakeChip(),
  flair && el("span", { class: "profile-flair", text: flair }),
  el("span", { class: "profile-badge", text: t(badgeFor(total)) }));

// ---- under the picture --------------------------------------------------------------------------

const statusLine = ({ emoji, text }) => el("p", { class: "profile-status" },
  emoji && el("span", { class: "profile-status-emoji", "aria-hidden": "true", text: emoji }),
  text && el("span", { class: "profile-status-text", text }));

/** Everything about the member in the heading. own: it's the reader's own profile. */
export function nameLines(profile, own) {
  const { username, pronouns, status, postsCount, repliesCount, joinedAt } = profile;
  const total = (Number(postsCount) || 0) + (Number(repliesCount) || 0);
  const joined = longDate(joinedAt);
  return [
    el("h1", { class: "page-heading profile-name", text: username }, pronouns && el("span", { class: "profile-pronouns", text: pronouns })),
    badgeRow(profile, total),
    (status?.text || status?.emoji) && statusLine(status),
    own && nextBadge(total),
    el("p", { class: "profile-post-counts", text: [tn("counts.posts", Number(postsCount) || 0), tn("counts.replies", Number(repliesCount) || 0)].join(t("counts.separator")) }),
    joined && el("p", { class: "profile-joined", text: t("profile.joined", { date: joined }) }),
  ];
}
