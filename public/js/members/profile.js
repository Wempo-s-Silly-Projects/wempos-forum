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

// Somebody's profile.
import { api } from "../core/api.js";
import { boardLabel } from "../core/boards.js";
import { emit } from "../core/bus.js";
import { el, heading, panel } from "../core/dom.js";
import { inputField } from "../core/forms.js";
import { t, tn } from "../core/i18n.js";
import { avatar, botChip, cakeChip, chip, isBot } from "../core/people.js";
import { rerender } from "../core/router.js";
import { moduleOptedIn } from "../core/site.js";
import { PROFILE_HEADER_STYLES } from "../shared/profile-header.js";
import { banTimeLeft } from "./banned.js";
import { actionButton, excerpt, longDate, postLink } from "./bits.js";
import { followButton } from "./people.js";
import { socialsBox } from "./socials.js";
import { aboutMe } from "./user-fields.js";
import { wallPanel } from "./wall.js";

const CHAT_URL = "https://chat.wempos-forum.com/";
const HEX = /^#[0-9a-f]{6}$/i;
const empty = (text, tag = "p") => el(tag, { class: "empty-state", text });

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

// ---- how it looks -----------------------------------------------------------------------------

/** The member's colours and their own CSS, until the next page. */
function dress(main, { id, customCss, profileAccent, bannerColor }, signal) {
  // The router takes these off again.
  main.classList.add("profile-section", "profile-theme-scope");
  if (profileAccent) main.style.setProperty("--profile-accent", profileAccent);
  if (bannerColor) main.style.setProperty("--banner-color", bannerColor);
  if (!customCss) return;
  const sheet = el("link", { rel: "stylesheet", href: `/api/users/${Number(id)}/profile.css` });
  document.head.append(sheet);
  signal.addEventListener("abort", () => sheet.remove(), { once: true });
}

const TINTS = ["Vibrant", "Muted", "DarkVibrant", "DarkMuted", "LightVibrant", "LightMuted"];

/** A pattern behind the name, or a tint out of the member's own picture. */
async function decorate(box, { profileHeader: style, avatarUrl, bannerColor }) {
  if (!style || !PROFILE_HEADER_STYLES.includes(style)) return;
  if (style !== "tint") {
    box.classList.add("profile-header-pattern", `profile-header-${style}`);
    return;
  }
  if (bannerColor || !avatarUrl || new URL(avatarUrl, location.origin).origin !== location.origin) return;
  const { Vibrant } = await import("/js/vendor/node-vibrant/browser.js");
  const palette = await Vibrant.from(avatarUrl).getPalette();
  const tint = TINTS.map((name) => palette[name]?.hex).find((hex) => HEX.test(hex ?? ""));
  if (!tint) return;
  box.classList.add("profile-header-tinted");
  box.style.setProperty("--profile-header-tint", tint);
}

const statusLine = ({ emoji, text }) => el("p", { class: "profile-status" },
  emoji && el("span", { class: "profile-status-emoji", "aria-hidden": "true", text: emoji }),
  text && el("span", { class: "profile-status-text", text }));

// ---- what the owner of the forum can do here (the forms are the desk's) --------------------------

const deskForm = (name, userId, ...content) => el("form", { data: { form: name, userId } }, ...content);

const ageHold = (id) => el("section", { class: "profile-age-hold" },
  el("h3", { text: t("profile.ageHoldTitle") }), el("p", { class: "muted form-help", text: t("profile.ageHoldHelp") }),
  deskForm("admin-age-hold", id,
    el("label", { for: "profile-age-hold-group", text: t("profile.ageHoldGroup") }),
    el("select", { id: "profile-age-hold-group", name: "ageGroup", required: true },
      el("option", { value: "", text: t("profile.ageHoldPick") }), ["13-15", "16-17", "18+"].map((group) => el("option", { value: group, text: group }))),
    el("button", { type: "submit", class: "button button-secondary", text: t("profile.ageHoldClear") })));

const erase = (id) => el("details", { class: "profile-erase" }, el("summary", { text: t("profile.eraseAccount") }),
  deskForm("admin-erase", id,
    el("p", { class: "muted form-help", text: t("profile.eraseHelp") }),
    inputField({ id: "profile-erase-confirm", name: "confirm", label: t("profile.eraseConfirm"), autocomplete: "off", required: true, maxlength: 64 }),
    el("button", { type: "submit", class: "button button-danger", text: t("profile.eraseAccount") })));

function ownerTools({ id, role, ageHold: held }) {
  const [name, label] = role === "member" ? ["admin-promote", "profile.promote"] : ["admin-demote", "profile.demote"];
  return [held && ageHold(id), deskForm(name, id, el("button", { type: "submit", class: "button button-secondary", text: t(label) })), erase(id)];
}

// ---- the parts of the page ------------------------------------------------------------------------

const memberButtons = ({ id, username }) => [
  el("a", { class: "button button-quiet", href: CHAT_URL, rel: "noopener", text: t("profile.chatOnWempoChat") }),
  actionButton("block-user", t("common.block"), "button button-quiet", { profileId: id, username }),
  followButton(username),
  actionButton("report-profile", t("profile.reportProfile"), "button button-quiet", { profileId: id }),
];

function top(profile, user, own) {
  const { username, role, avatarUrl, pronouns, status, postsCount, repliesCount, joinedAt } = profile;
  const total = (Number(postsCount) || 0) + (Number(repliesCount) || 0);
  const joined = longDate(joinedAt);
  const box = el("section", { class: "profile-heading" },
    avatar({ username, avatarUrl, role }, { class: "avatar profile-avatar", alt: t("profile.avatarOf", { name: username }) }),
    el("h1", { class: "page-heading profile-name", text: username }, pronouns && el("span", { class: "profile-pronouns", text: pronouns })),
    badgeRow(profile, total),
    (status?.text || status?.emoji) && statusLine(status),
    own && nextBadge(total),
    el("p", { class: "profile-post-counts", text: [tn("counts.posts", Number(postsCount) || 0), tn("counts.replies", Number(repliesCount) || 0)].join(t("counts.separator")) }),
    joined && el("p", { class: "profile-joined", text: t("profile.joined", { date: joined }) }),
    own && user.avatarStatus === "pending" && el("span", { class: "avatar-pending-badge", text: t("profile.avatarAwaitingReview") }),
    user && !own && memberButtons(profile),
    user?.role === "owner" && !own && role !== "owner" && ownerTools(profile));
  // Without it the heading is plain, and that's fine too.
  decorate(box, profile).catch(() => {});
  return box;
}

const pinned = (post, own) => el("div", { class: "pinned-thread" },
  el("p", { class: "pinned-thread-label", text: t("profile.pinnedTitle") }), postLink(post, "pinned-thread-link"),
  own && actionButton("profile-unpin", t("profile.unpinThread"), "button button-quiet pinned-thread-unpin"));

function banLine({ banExpiresAt, banReason }) {
  const text = banExpiresAt ? t("profile.bannedUntil", { time: banTimeLeft(banExpiresAt) ?? "" }) : t("profile.banned");
  return el("p", { class: "profile-banned-banner", text: banReason ? `${text} ${t("profile.banReason", { reason: banReason })}` : text });
}

function recentPosts({ id, pinnedThread }, own) {
  const box = panel(t("profile.threadsTitle"));
  box.classList.add("profile-threads");
  const row = (post) => el("li", { class: "recent-thread" }, postLink(post, "recent-thread-link"),
    own && Number(post.id) !== Number(pinnedThread?.id) && actionButton("profile-pin", t("profile.pinThread"), "button button-quiet recent-thread-pin", { postId: post.id }));
  const filled = api(`/api/users/${encodeURIComponent(id)}/threads`).then(({ threads = [] }) => {
    box.append(el("ul", { class: "recent-threads" }, threads.length ? threads.map(row) : empty(t("profile.threadsEmpty"), "li")));
  }).catch(() => box.append(empty(t("profile.threadsLoadFailed"))));
  return { box, filled };
}

// ---- the summary (module user-summary) ---------------------------------------------------------------

const STATS = ["posts", "replies", "likesReceived", "likesGiven"];

const summaryBlock = (title, rows) => el("div", { class: "user-summary-block" }, el("h3", { class: "user-summary-heading", text: t(title) }),
  el("ul", { class: "user-summary-list" }, rows.length ? rows.map((row) => el("li", { class: "user-summary-item" }, row)) : empty(t("userSummary.empty"), "li")));

const appLink = (href, text) => el("a", { class: "user-summary-link", href, "data-app-link": "", text });

const summaryPost = ({ id, rootId, body, createdAt, likes }) => [
  appLink(`/posts/${Number(rootId)}${Number(id) === Number(rootId) ? "" : `#reply-${Number(id)}`}`, excerpt(body) || t("profile.threadUntitled")),
  likes !== undefined && el("span", { class: "user-summary-likes", text: t("userSummary.likeCount", { count: Number(likes) }) }),
  el("time", { class: "user-summary-time", datetime: createdAt, text: longDate(createdAt) }),
];

function summary(username) {
  if (!moduleOptedIn("user-summary")) return null;
  const slot = el("div", { class: "user-summary-slot" });
  api(`/api/user-summary/${encodeURIComponent(username)}`).then(({ available, stats, topPosts = [], topReplies = [], topBoards = [] }) => {
    if (!available) return slot.remove();
    return slot.replaceWith(el("section", { class: "user-summary" }, el("h2", { class: "user-summary-title", text: t("userSummary.title") }),
      // Like counts the server keeps to itself have no place here.
      el("dl", { class: "user-summary-stats" }, STATS.filter((name) => stats?.[name] !== undefined).map((name) => el("div", { class: "user-summary-stat" },
        el("dt", { class: "user-summary-stat-label", text: t(`userSummary.${name}`) }), el("dd", { class: "user-summary-stat-value", text: String(stats[name]) })))),
      summaryBlock("userSummary.topPosts", topPosts.map(summaryPost)),
      summaryBlock("userSummary.topReplies", topReplies.map(summaryPost)),
      summaryBlock("userSummary.topBoards", topBoards.map(({ board, count }) =>
        [appLink(`/c/${encodeURIComponent(board)}`, boardLabel(board)), el("span", { class: "user-summary-count", text: String(count) })]))));
  }).catch(() => slot.remove());
  return slot;
}

// ---- the page ---------------------------------------------------------------------------------------

async function profilePage({ main, route, user, signal }) {
  const profile = await api(`/api/users/${encodeURIComponent(route.username)}`, { signal });
  if (profile.unavailable) {
    main.append(heading(t("profile.unavailableTitle")), empty(t("profile.unavailableBody")));
    return;
  }
  if (profile.hidden) {
    main.append(heading(profile.username), empty(t("profile.hiddenBody")));
    return;
  }
  const own = Boolean(user) && Number(user.id) === Number(profile.id);
  const { bannerColor, bannerText, pinnedThread } = profile;
  dress(main, profile, signal);
  const rewind = own && el("div", { class: "user-summary-slot" });
  const recent = recentPosts(profile, own);
  main.append(...[
    el("div", { class: "profile-banner", hidden: !bannerColor && !bannerText }, bannerText && el("span", { class: "profile-banner-text", text: bannerText })),
    top(profile, user, own),
    pinnedThread && pinned(pinnedThread, own),
    profile.banned && banLine(profile),
    el("p", { class: "profile-bio", text: profile.bio || t("profile.noBio") }),
    socialsBox(profile, own),
    own && el("p", { class: "settings-home-link profile-edit-link" }, el("a", { href: "/?settings", "data-app-link": "", text: t("profileEditor.title") })),
    summary(profile.username),
    rewind,
    aboutMe(profile.username),
    recent.box,
  ].filter(Boolean));
  if (rewind) emit("place", "rewind", rewind);
  // Under the posts, once they're there: a wall that jumps down the page is hard to read.
  const wall = wallPanel(profile, user);
  recent.filled.then(() => { if (!signal.aborted) main.append(wall); });
}

const pinning = (options) => async ({ dataset: { postId } }) => {
  await api("/api/me/profile-pin", options(postId));
  await rerender();
};

export const PAGES = { profile: profilePage };
export const ACTIONS = {
  "profile-pin": pinning((postId) => ({ method: "PUT", body: { postId: Number(postId) } })),
  "profile-unpin": pinning(() => ({ method: "DELETE" })),
};
