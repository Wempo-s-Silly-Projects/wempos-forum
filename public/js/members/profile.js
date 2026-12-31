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
import { el, panel } from "../core/dom.js";
import { inputField } from "../core/forms.js";
import { flashWarning, stillUrl } from "../core/flash-notes.js";
import { t } from "../core/i18n.js";
import { avatar } from "../core/people.js";
import { rerender } from "../core/router.js";
import { moduleOptedIn } from "../core/site.js";
import { PROFILE_HEADER_STYLES } from "../shared/profile-header.js";
import { banTimeLeft } from "./banned.js";
import { actionButton, excerpt, longDate, postLink } from "./bits.js";
import { followButton } from "./people.js";
import { banner, bioLine, closedProfile, nameLines, profilePath } from "./profile-top.js";
import { socialsBox } from "./socials.js";
import { aboutMe } from "./user-fields.js";
import { wallPanel } from "./wall.js";

const HEX = /^#[0-9a-f]{6}$/i;
const empty = (text, tag = "p") => el(tag, { class: "empty-state", text });

// ---- how it looks -----------------------------------------------------------------------------

// Their CSS can make a picture bigger or stronger than what was measured, so
// everything of ours stands still on such a page.
function keepStill(main, signal) {
  const hold = () => {
    for (const img of main.querySelectorAll('img[src^="/api/"]:not([src*="still=1"])')) img.src = stillUrl(img.src);
  };
  hold();
  const watcher = new MutationObserver(hold);
  watcher.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  signal.addEventListener("abort", () => watcher.disconnect(), { once: true });
}

/** The member's colours and their own CSS, until the next page. */
function dress(main, { id, customCss, profileAccent, bannerColor }, signal) {
  // The router takes these off again.
  main.classList.add("profile-section", "profile-theme-scope");
  if (profileAccent) main.style.setProperty("--profile-accent", profileAccent);
  if (bannerColor) main.style.setProperty("--banner-color", bannerColor);
  if (!customCss) return;
  const sheet = el("link", { rel: "stylesheet", href: `/api/users/${Number(id)}/profile.css` });
  document.head.append(sheet);
  keepStill(main, signal);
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

// ---- what the owner of the forum can do here (the forms are the desk's) --------------------------

const deskForm = (name, userId, ...content) => el("form", { data: { form: name, userId } }, ...content);

const ageHold = (id) => el("section", { class: "profile-age-hold" },
  el("h3", { icon: "cake", text: t("profile.ageHoldTitle") }), el("p", { class: "muted form-help", text: t("profile.ageHoldHelp") }),
  deskForm("admin-age-hold", id,
    el("label", { for: "profile-age-hold-group", text: t("profile.ageHoldGroup") }),
    el("select", { id: "profile-age-hold-group", name: "ageGroup", required: true },
      el("option", { value: "", text: t("profile.ageHoldPick") }), ["13-15", "16-17", "18+"].map((group) => el("option", { value: group, text: group }))),
    el("button", { type: "submit", class: "button button-secondary", icon: "check", text: t("profile.ageHoldClear") })));

const erase = (id) => el("details", { class: "profile-erase" }, el("summary", { text: t("profile.eraseAccount") }),
  deskForm("admin-erase", id,
    el("p", { class: "muted form-help", text: t("profile.eraseHelp") }),
    inputField({ id: "profile-erase-confirm", name: "confirm", label: t("profile.eraseConfirm"), autocomplete: "off", required: true, maxlength: 64 }),
    el("button", { type: "submit", class: "button button-danger", icon: "trash", text: t("profile.eraseAccount") })));

function ownerTools({ id, role, ageHold: held }) {
  const [name, label] = role === "member" ? ["admin-promote", "profile.promote"] : ["admin-demote", "profile.demote"];
  return [held && ageHold(id), deskForm(name, id, el("button", { type: "submit", class: "button button-secondary", icon: role === "member" ? "shield" : "user-minus", text: t(label) })), erase(id)];
}

// ---- the parts of the page ------------------------------------------------------------------------

const memberButtons = ({ id, username }) => [
  actionButton("block-user", t("common.block"), "button button-quiet", { profileId: id, username, icon: "ban" }),
  followButton(username),
  actionButton("report-profile", t("profile.reportProfile"), "button button-quiet", { profileId: id, icon: "flag" }),
];

function top(profile, user, own) {
  const { username, role, avatarUrl, avatarFlash } = profile;
  const box = el("section", { class: "profile-heading" },
    avatar({ username, avatarUrl, role }, { class: "avatar profile-avatar", alt: t("profile.avatarOf", { name: username }) }),
    flashWarning(avatarFlash),
    nameLines(profile, own),
    own && user.avatarStatus === "pending" && el("span", { class: "avatar-pending-badge", text: t("profile.avatarAwaitingReview") }),
    user && !own && memberButtons(profile),
    user?.role === "owner" && !own && role !== "owner" && ownerTools(profile));
  // Without it the heading is plain, and that's fine too.
  decorate(box, profile).catch(() => {});
  return box;
}

const pinned = (post, own) => el("div", { class: "pinned-thread" },
  el("p", { class: "pinned-thread-label", text: t("profile.pinnedTitle") }), postLink(post, "pinned-thread-link"),
  own && actionButton("profile-unpin", t("profile.unpinThread"), "button button-quiet pinned-thread-unpin", { icon: "pin-off" }));

function banLine({ banExpiresAt, banReason }) {
  const text = banExpiresAt ? t("profile.bannedUntil", { time: banTimeLeft(banExpiresAt) ?? "" }) : t("profile.banned");
  return el("p", { class: "profile-banned-banner", text: banReason ? `${text} ${t("profile.banReason", { reason: banReason })}` : text });
}

function recentPosts({ id, pinnedThread }, own) {
  const box = panel({ icon: "newspaper", text: t("profile.threadsTitle") });
  box.classList.add("profile-threads");
  const row = (post) => el("li", { class: "recent-thread" }, postLink(post, "recent-thread-link"),
    own && Number(post.id) !== Number(pinnedThread?.id) && actionButton("profile-pin", t("profile.pinThread"), "button button-quiet recent-thread-pin", { icon: "pin", postId: post.id }));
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
    return slot.replaceWith(el("section", { class: "user-summary" }, el("h2", { class: "user-summary-title", icon: "chart-column", text: t("userSummary.title") }),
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
  const profile = await api(profilePath(route.username), { signal });
  const closed = closedProfile(profile);
  if (closed) {
    main.append(...closed);
    return;
  }
  const own = Boolean(user) && Number(user.id) === Number(profile.id);
  const { pinnedThread } = profile;
  dress(main, profile, signal);
  const rewind = own && el("div", { class: "user-summary-slot" });
  const recent = recentPosts(profile, own);
  main.append(...[
    banner(profile),
    top(profile, user, own),
    pinnedThread && pinned(pinnedThread, own),
    profile.banned && banLine(profile),
    bioLine(profile),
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
