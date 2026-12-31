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

// What each plain page asks the API for and what it shows. reads: addresses,
// asked for exactly this visitor through the Worker's own front door, so a
// page can only show what the API would. draw gets their answers in the same
// order; it runs on working paper and can't wait for anything.
import { BOARD_SLUGS, boardBlurb, boardChoices, boardLabel } from "../../public/js/core/boards.js";
import { el, heading, panel } from "../../public/js/core/dom.js";
import { inputField, selectField, textareaField } from "../../public/js/core/forms.js";
import { t, tn } from "../../public/js/core/i18n.js";
import { groupReplies, labelText } from "../../public/js/members/notification-rows.js";
import { KINDS } from "../../public/js/members/notify-settings.js";
import { closedProfile, nameLines, profilePath } from "../../public/js/members/profile-top.js";
import { SOCIALS } from "../../public/js/members/socials.js";
import { feedPath } from "../../public/js/read/feed-top.js";
import { moduleOptedIn, setting } from "../../public/js/core/site.js";
import { timeTag } from "../../public/js/core/time.js";
import { drawText } from "../../public/js/text/draw.js";
import { FEED_VIEWS } from "../../public/js/shared/routes.js";
import { PAGE_READS, PAGE_SCREENS } from "../first-screen-pages.js";
import { PLAIN, nextPage } from "./address.js";
import { canVoteOn, firstWords, fullPost, hasSpoilers, hidden, more, postList, press, sendForm, signInLink, writingBox } from "./draw.js";

const query = (values) => {
  const asked = new URLSearchParams(Object.entries(values).filter(([, value]) => value)).toString();
  return asked && `?${asked}`;
};
const typedOr = (view, name, value) => view.typed?.get(name) ?? value ?? "";
const signInFirst = (view, title, text) => [heading(title), el("p", { class: "muted", text }), signInLink(view)];
const password = (id, name, label, autocomplete, extra = {}) =>
  inputField({ id, name, label, type: "password", autocomplete, required: true, maxlength: 128, ...extra });

// ---- lists of posts

const boards = () => el("nav", { "aria-label": t("nav.boards") }, el("ul", { class: "result-list" }, BOARD_SLUGS.map((slug) =>
  el("li", {}, el("a", { href: `${PLAIN}/c/${slug}`, text: boardLabel(slug) }), ` · ${boardBlurb(slug)}`))));

const VIEWS = Object.freeze({ "": "feed.viewActive", new: "feed.viewNewest", unanswered: "feed.viewUnanswered" });
const views = (base, now) => el("p", {}, `${t("feed.viewLabel")}: `, Object.entries(VIEWS).flatMap(([view, key]) =>
  [view === now ? el("strong", { text: t(key) }) : el("a", { href: `${base}${query({ view })}`, text: t(key) }), " "]));

const viewOf = (params) => (FEED_VIEWS.includes(params.get("view")) || params.get("view") === "unanswered" ? params.get("view") : "");
const feedRead = (params, more = {}) => {
  const path = feedPath({ ...more, view: viewOf(params), before: params.get("before") });
  return viewOf(params) === "unanswered" ? `${path}${path.includes("?") ? "&" : "?"}unanswered=1` : path;
};
const older = (base, params, { nextBefore }, text = t("feed.loadOlderPosts")) => nextBefore && more(`${base}${query({ view: viewOf(params), before: nextBefore })}`, text);

const home = {
  reads: ({ params }) => [feedRead(params)],
  title: () => t("shell.home"),
  draw: (view, { params }, [feed]) => [heading(t("feed.introTitle")), !view.user && el("p", {}, signInLink(view)),
    boards(), heading(t("feed.recentActivity"), 2), views(PLAIN, viewOf(params)), postList(view, feed.posts), older(PLAIN, params, feed)],
};

const board = {
  reads: ({ slug, params }) => [feedRead(params, { board: slug })],
  title: ({ slug }) => boardLabel(slug),
  draw(view, { slug, params }, [feed]) {
    const base = `${PLAIN}/c/${slug}`;
    const mayStart = boardChoices(view.user).some(({ value }) => value === slug);
    return [heading(boardLabel(slug)), el("p", { class: "muted", text: boardBlurb(slug) }),
      mayStart && el("p", {}, el("a", { class: "button button-primary", href: `${PLAIN}/new?board=${slug}`, text: t("composer.startConversation") })),
      slug !== "suggestions" && views(base, viewOf(params)), postList(view, feed.posts, t("feed.categoryEmpty", { board: boardLabel(slug) })), older(base, params, feed)];
  },
};

const mine = {
  isMembers: true,
  reads: ({ params }) => [feedPath({ mine: 1, before: params.get("before") })],
  title: () => t("feed.myPosts"),
  draw: (view, { params }, [feed]) => [heading(t("feed.myPosts")), postList(view, feed.posts), older(`${PLAIN}/mine`, params, feed)],
};

const saved = {
  isMembers: true,
  reads: ({ params }) => [`/api/me/bookmarks${query({ before: params.get("before") })}`],
  title: () => t("feed.savedTitle"),
  draw: (view, { params }, [answer]) => [heading(t("feed.savedTitle")), postList(view, answer.bookmarks, t("feed.bookmarksEmpty")),
    older(`${PLAIN}/saved`, params, answer, t("feed.loadOlderSaved"))],
};

// ---- one post

/** Reads the votes of a page on the help board, as votes(id). */
const votesFrom = (answer) => answer && ((id) => ({
  score: answer.scores[id], mine: answer.mine[id], isVotable: answer.votable.includes(id), canVote: answer.canVote && !answer.own.includes(id),
}));

const switchForm = (view, post, name, isOn, [turnOn, turnOff]) =>
  sendForm(view, `${PLAIN}/posts/${post.id}/${name}`, { class: "plain-row" }, hidden("on", isOn ? "0" : "1"), press(t(isOn ? turnOff : turnOn), { look: "quiet" }));

/** What came before the reply that's opened. */
const parentLine = ({ parent }) => parent && el("p", {}, t("render.inReplyTo", { body: firstWords(parent.body) }), " ",
  el("a", { href: `${PLAIN}/posts/${parent.id}`, text: t("plain.openConversation") }));

function replyForm(view, post) {
  if (post.locked && !["owner", "admin"].includes(view.user?.role)) return el("p", { class: "muted", text: t("threadLock.note") });
  // Replies go two deep.
  if (post.publicLevel === 2) return null;
  if (!view.user) return el("p", {}, signInLink(view));
  return el("section", { class: "panel", id: "reply" }, sendForm(view, `${PLAIN}/posts/${post.id}/reply`, { once: true },
    view.isLate && hidden("late", "1"), writingBox(view, { id: "plain-reply", label: t("post.miniReplyPlaceholder") }), press(t("common.reply"), { look: "primary" })));
}

const post = {
  reads: ({ id, params }) => [`/api/posts/${id}`, params.has("before") && `/api/posts/${id}/replies${query({ before: params.get("before") })}`],
  // Which of them can be voted on is only known once they're here.
  after: ([opened, page]) => (canVoteOn(opened.board)
    ? [`/api/post-votes?posts=${[opened, ...(page ?? opened).replies].map(({ id }) => id).slice(0, 50).join(",")}`] : []),
  title: (_, [opened]) => firstWords(opened.body, 60) || t("post.conversationTitle"),
  draw(view, { params }, [opened, page, votes]) {
    const { replies, nextBefore } = page ?? { replies: opened.replies, nextBefore: opened.repliesNextBefore };
    const at = `${PLAIN}/posts/${opened.id}`;
    const before = params.get("before");
    const showing = { ...view, showSpoilers: params.get("spoilers") === "1", votes: votesFrom(votes) };
    const spoilers = hasSpoilers([opened, ...replies].map(({ body }) => body));
    return [heading(t("post.conversationTitle")), parentLine(opened),
      spoilers && el("p", {}, el("a", { href: `${at}${query({ before, spoilers: showing.showSpoilers ? "" : "1" })}`, text: t(showing.showSpoilers ? "plain.hideSpoilers" : "plain.showSpoilers") })),
      fullPost(showing, opened, { isOpened: true }),
      view.user && el("div", { class: "post-actions" }, switchForm(view, opened, "save", opened.viewerBookmarked, ["render.savePost", "render.unsavePost"]),
        !opened.parent && switchForm(view, opened, "follow", opened.subscribed, ["render.subscribe", "render.unsubscribe"])),
      heading(t("post.repliesTitle"), 2),
      nextBefore && more(`${at}${query({ before: nextBefore, spoilers: params.get("spoilers") })}`, t("post.loadOlderReplies")),
      replies.length ? el("div", { class: "post-list replies-list" }, replies.map((reply) => fullPost(showing, reply))) : el("p", { class: "empty-state", text: t("post.noReplies") }),
      before && more(at, t("plain.newestReplies")),
      replyForm(view, opened)];
  },
};

const newPost = {
  isMembers: true,
  title: () => t("composer.startConversation"),
  draw: (view, { params }) => [heading(t("composer.startConversation")), sendForm(view, `${PLAIN}/new`, { once: true },
    selectField({ id: "plain-board", name: "board", label: t("composer.category"), options: boardChoices(view.user), value: typedOr(view, "board", params.get("board") ?? "general") }),
    writingBox(view, { id: "plain-post", label: t("feed.composerLabel"), rows: 12 }), press(t("feed.postMessage"), { look: "primary" }))],
};

const isOwn = (view, { author }) => Number(author?.id) === Number(view.user?.id);
/** A page about one post, for the member who wrote it (or, for reports, didn't). */
const onePost = (title, draw) => ({ isMembers: true, reads: ({ id }) => [`/api/posts/${id}`], title: () => t(title), draw });
const quoted = (opened) => el("blockquote", { class: "post-quote" }, el("p", { text: firstWords(opened.body, 300) }));
const backLink = (opened) => el("p", {}, el("a", { href: `${PLAIN}/posts/${opened.id}`, text: t("common.cancel") }));

const edit = onePost("render.editPost", (view, _, [opened]) => (isOwn(view, opened)
  ? [heading(t("render.editPost")), sendForm(view, `${PLAIN}/posts/${opened.id}/edit`, {},
    writingBox(view.typed ? view : { ...view, typed: new Map([["body", opened.body]]) }, { id: "plain-edit", label: t("render.editPostLabel"), rows: 12 }),
    press(t("common.save"), { look: "primary" })), backLink(opened)]
  : [heading(t("render.editPost")), el("p", { text: t("errors.onlyAuthorEdit") }), backLink(opened)]));

const remove = onePost("common.delete", (view, _, [opened]) => {
  const kind = opened.parent ? "Reply" : "Thread";
  return [heading(t(`profile.delete${kind}Title`)), quoted(opened), isOwn(view, opened)
    && [el("p", { text: t(`profile.delete${kind}Body`) }), sendForm(view, `${PLAIN}/posts/${opened.id}/delete`, {}, hidden("parent", opened.parent?.id ?? ""), press(t("common.delete"), { look: "danger" }))],
  backLink(opened)];
});

const report = onePost("reports.titlePost", (view, _, [opened]) => [heading(t("reports.titlePost")), el("p", { class: "muted", text: t("shell.reportIntro") }), quoted(opened),
  sendForm(view, `${PLAIN}/posts/${opened.id}/report`, {},
    textareaField({ id: "plain-reason", name: "reason", label: t("shell.reportReason"), rows: 4, required: true, maxlength: 500, value: typedOr(view, "reason") }),
    moduleOptedIn("dsa-reporting") && el("fieldset", {}, el("legend", { text: t("dsaReports.reason") }), el("p", { class: "muted", text: t("dsaReports.reasonDesc") }),
      tick("illegal", t("dsaReports.reason"), view.typed?.has("illegal")),
      inputField({ id: "plain-law", name: "law", label: t("dsaReports.law"), maxlength: 200, value: typedOr(view, "law") }),
      tick("goodFaith", t("dsaReports.confirm"), false)),
    press(t("shell.reportSend"), { look: "primary" })),
  el("p", {}, el("a", { href: "/take-it-down", text: t("shell.reportTakeItDown") })), backLink(opened)]);

// ---- finding things

const search = {
  reads: ({ params }) => [(params.get("q") ?? "").trim() && `/api/search${query({ q: params.get("q").trim(), in: "replies" })}`],
  title: () => t("shell.search"),
  draw(view, { params }, [found]) {
    const typed = (params.get("q") ?? "").trim();
    return [heading(t("shell.search")), el("form", { action: `${PLAIN}/search`, method: "get" },
      inputField({ id: "plain-search", name: "q", label: t("shell.searchLabel"), maxlength: 100, required: true, value: typed }), press(t("common.search"), { look: "primary" })),
    found && [heading(t("feed.searchResultsFor", { query: typed }), 2),
      heading(t("feed.peopleTitle"), 3), found.users.length ? el("ul", { class: "result-list" }, found.users.map(({ username }) => el("li", {}, el("a", { href: `/users/${encodeURIComponent(username)}`, text: username })))) : el("p", { class: "muted", text: t("feed.noUserMatches") }),
      heading(t("feed.postsTitle"), 3), postList(view, found.posts),
      heading(t("feed.repliesTitle"), 3), found.replies?.length ? el("ul", { class: "result-list" }, found.replies.map((reply) =>
        el("li", {}, `${reply.author?.username ?? t("render.removedAccount")}: `, el("a", { href: `${PLAIN}/posts/${reply.id}`, text: firstWords(reply.body, 160) || t("feed.openThread") })))) : el("p", { class: "muted", text: t("feed.noReplyMatches") })]];
  },
};

const profile = {
  reads: ({ username }) => [profilePath(username)],
  after: ([member]) => (member.id && !member.unavailable && !member.hidden ? [`/api/users/${member.id}/threads`] : []),
  title: ({ username }) => username,
  draw(view, _, [member, listed]) {
    const closed = closedProfile(member);
    if (closed) return closed;
    const own = Number(view.user?.id) === Number(member.id);
    return [member.avatarUrl && el("img", { class: "avatar profile-avatar", src: member.avatarUrl, alt: t("profile.avatarOf", { name: member.username }) }), nameLines(member, own),
      member.banned && el("p", { text: t("profile.banned") }), drawText(member.bio ?? "").elements,
      own && el("p", {}, el("a", { href: `${PLAIN}/settings`, text: t("profileEditor.title") })),
      view.user && !own && el("div", { class: "post-actions" }, sendForm(view, `${PLAIN}/members/${member.id}/block`, { class: "plain-row" }, hidden("name", member.username), hidden("on", "1"), press(t("common.block"), { look: "quiet" }))),
      heading(t("profile.threadsTitle"), 2), listed?.threads.length ? el("ul", { class: "result-list" }, listed.threads.map((thread) =>
        el("li", {}, el("a", { href: `${PLAIN}/posts/${thread.id}`, text: firstWords(thread.body) || t("profile.threadUntitled") }), " ", timeTag(thread.createdAt)))) : el("p", { class: "muted", text: t("profile.threadsEmpty") })];
  },
};

const rowWords = ({ label, postId, preview, count }) => {
  if (label) return labelText(String(label), postId !== null);
  if (count > 1) return preview ? tn("bell.threadGroupPreview", count, { preview }) : tn("bell.threadGroup", count);
  return preview ? t("bell.newReplyPreview", { preview }) : t("bell.newReply");
};
const notifications = {
  isMembers: true,
  reads: () => ["/api/me/notifications"],
  title: () => t("notificationsPage.title"),
  draw(view, _, [answer]) {
    const rows = groupReplies(answer.notifications);
    return [heading(t("notificationsPage.title")),
      rows.some(({ read }) => !read) && sendForm(view, `${PLAIN}/notifications/read`, {}, press(t("bell.markAllRead"))),
      rows.length ? el("ul", { class: "result-list" }, rows.map((row) => el("li", {}, !row.read && el("strong", { text: `${t("bell.unreadTag")} ` }),
        row.postId ? el("a", { href: `${PLAIN}/posts/${row.postId}`, text: rowWords(row) }) : rowWords(row), " ", row.createdAt && timeTag(row.createdAt)))) : el("p", { class: "empty-state", text: t("bell.empty") })];
  },
};

// ---- the way in

const signin = {
  title: () => t("common.signIn"),
  draw: (view, { params }) => (view.user ? [heading(t("common.signIn")), el("p", {}, el("a", { href: nextPage(params.get("next"), view.origin), text: t("plain.waitGo") }))]
    : [heading(t("common.signIn")), sendForm(view, `${PLAIN}/signin`, {}, hidden("next", typedOr(view, "next", params.get("next"))),
      inputField({ id: "plain-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true, maxlength: 24, value: typedOr(view, "username") }),
      password("plain-password", "password", t("auth.password"), "current-password"), press(t("common.signIn"), { look: "primary" })),
    el("p", { class: "muted", text: t("plain.needsNormal") })]),
};

/** The second step. The challenge is good for five minutes and only together with a code. */
const code = {
  title: () => t("auth.totpTitle"),
  draw: (view) => [heading(t("auth.totpTitle")), sendForm(view, `${PLAIN}/code`, {}, hidden("next", typedOr(view, "next")), hidden("challenge", typedOr(view, "challenge")),
    inputField({ id: "plain-code", name: "code", label: t("twofa.codeOrBackup"), autocomplete: "one-time-code", required: true, maxlength: 16 }), press(t("common.signIn"), { look: "primary" })),
  el("p", {}, el("a", { href: `${PLAIN}/signin`, text: t("common.cancel") }))],
};

// ---- settings

const tick = (name, label, checked) => el("p", {}, el("label", {}, el("input", { type: "checkbox", name, value: "1", checked: Boolean(checked) }), ` ${label}`));
const box = (view, name, title, note, ...inside) => panel(title, note, sendForm(view, `${PLAIN}/settings/${name}`, {}, ...inside, press(t("common.save"), { look: "primary" })));

const TABS = Object.freeze({ "": "profile", security: "security", notifications: "notifications", people: "people" });
const tabs = (open) => el("nav", { "aria-label": t("settings.title") }, el("p", {}, Object.entries(TABS).flatMap(([path, name]) =>
  [path === open ? el("strong", { text: t(`settingsGroups.${name}`) }) : el("a", { href: `${PLAIN}/settings${path && `/${path}`}`, text: t(`settingsGroups.${name}`) }), " · "]).slice(0, -1)));
const settingsPage = (tab, reads, draw) => ({
  isMembers: true, reads, title: () => t("settings.title"),
  draw: (view, route, answers) => [heading(t("settings.title")), tabs(tab), draw(view, answers, route), el("p", { class: "muted", text: t("plain.needsNormal") })],
});

const PROFILE_FIELDS = Object.freeze({ bannerColor: 7, bannerText: 80, flair: 32 });
const EXPIRIES = Object.freeze({ never: "expiryNever", "1h": "expiryHour", "4h": "expiryFourHours", today: "expiryToday", week: "expiryWeek" });

const settingsProfile = settingsPage("", ({ user }) => [profilePath(user.username)], (view, [me]) => [
  box(view, "status", t("status.label"), "",
    inputField({ id: "plain-emoji", name: "emoji", label: t("status.emojiLabel"), maxlength: 16, value: typedOr(view, "emoji", me.status?.emoji) }),
    inputField({ id: "plain-status", name: "text", label: t("status.textLabel"), maxlength: 60, value: typedOr(view, "text", me.status?.text) }),
    selectField({ id: "plain-expiry", name: "expiry", label: t("status.expiryLabel"), options: Object.entries(EXPIRIES).map(([value, key]) => ({ value, label: t(`status.${key}`) })), value: "never" })),
  box(view, "profile", t("profileEditor.title"), "",
    textareaField({ id: "plain-bio", name: "bio", label: t("profileEditor.bio"), rows: 5, maxlength: 10_000, value: typedOr(view, "bio", me.bio) }),
    Object.entries(PROFILE_FIELDS).map(([name, maxlength]) =>
      inputField({ id: `plain-${name}`, name, label: t(`profileEditor.${name}`), description: t(`profileEditor.${name}Help`), maxlength, value: typedOr(view, name, me[name]) })),
    inputField({ id: "plain-pronouns", name: "pronouns", label: t("profileEditor.pronouns"), maxlength: 24, value: typedOr(view, "pronouns", me.pronouns) }),
    el("fieldset", {}, el("legend", { text: tn("profileEditor.links", SOCIALS.length) }),
      SOCIALS.map(({ key, name }) => inputField({ id: `plain-${key}`, name: `social-${key}`, label: name, maxlength: 120, value: typedOr(view, `social-${key}`, me.socials?.[key]) })))),
]);

const settingsSecurity = settingsPage("security", () => ["/api/me/security"], (view, [{ otherSessions }]) => [
  box(view, "password", t("feed.changePasswordTitle"), t("feed.changePasswordNote"),
    password("plain-old", "currentPassword", t("feed.currentPassword"), "current-password"),
    password("plain-new", "newPassword", t("feed.newPassword"), "new-password", { minlength: setting("min_password_length") })),
  panel(t("account.sessionsTitle"), t("account.sessionsNote"), el("p", { text: otherSessions ? t("account.sessionsCount", { count: otherSessions }) : t("account.sessionsNone") }),
    sendForm(view, `${PLAIN}/settings/devices`, {}, press(t("account.sessionsSignOut"), { look: "danger" }))),
]);

const settingsNotifications = settingsPage("notifications", () => ["/api/me/notification-prefs", "/api/me/auto-translate"], (view, [{ kinds, muted }, { on }]) => [
  box(view, "notifications", t("notifPrefs.title"), t("notifPrefs.help"), Object.entries(KINDS).filter(([kind]) => kinds.includes(kind)).map(([kind, key]) => tick(kind, t(key), !muted.includes(kind)))),
  box(view, "translate", t("autoTranslate.title"), t("autoTranslate.note"), tick("on", t("autoTranslate.toggle"), on)),
]);

const settingsPeople = settingsPage("people", () => ["/api/me/blocks", "/api/me/hide-profile"], (view, [{ blocks }, hide]) => [
  (hide.allowed || hide.hidden) && box(view, "hide-profile", t("hideProfile.title"), t("hideProfile.note"), tick("on", t("hideProfile.toggle"), hide.hidden)),
  // Two buttons: the API doesn't say which one it is now.
  panel(t("feed.presenceTitle"), t("feed.presenceNote"), sendForm(view, `${PLAIN}/settings/presence`, {},
    press(t("feed.presenceVisible"), { name: "visible" }), " ", press(t("feed.presenceInvisible"), { name: "invisible" }))),
  panel(t("blocks.title"), t("blocks.description"), blocks.length ? el("ul", { class: "result-list" }, blocks.map(({ id, username, ownDirection }) =>
    el("li", {}, `${username} `, ownDirection ? sendForm(view, `${PLAIN}/members/${id}/block`, { class: "plain-row" }, hidden("name", username), hidden("on", "0"), press(t("common.unblock"))) : t("blocks.blockedByThem")))) : el("p", { class: "muted", text: t("blocks.empty") })),
]);

// ---- texts: the same as the app's

const TEXTS = Object.freeze({
  rules: "app.pageRules", about: "app.pageAbout", terms: "shell.terms", privacy: "shell.privacy", copyright: "shell.copyright",
  "take-it-down": "shell.takeItDown", leaderboard: "app.pageLeaderboard", tags: "app.pageTags",
});
const text = (name) => ({
  reads: (route) => [PAGE_READS[name](route)],
  title: () => t(TEXTS[name] ?? "app.pageTags"),
  draw: (view, route, [answer]) => PAGE_SCREENS[name]({ name, ...route }, answer, view.user, { url: route.url }),
});

const ROUTES = Object.freeze([
  [/^$/, () => ({ page: home })],
  [/^\/c\/([a-z0-9-]+)$/, (slug) => BOARD_SLUGS.includes(slug) && { page: board, slug }],
  [/^\/posts\/([1-9]\d{0,14})$/, (id) => ({ page: post, id: Number(id) })],
  [/^\/posts\/([1-9]\d{0,14})\/(edit|delete|report)$/, (id, what) => ({ page: { edit, delete: remove, report }[what], id: Number(id) })],
  [/^\/new$/, () => ({ page: newPost })],
  [/^\/search$/, () => ({ page: search })],
  [/^\/users\/([^/]+)$/, (name) => {
    try {
      return { page: profile, username: decodeURIComponent(name) };
    } catch {
      return null;
    }
  }],
  [/^\/mine$/, () => ({ page: mine })],
  [/^\/saved$/, () => ({ page: saved })],
  [/^\/notifications$/, () => ({ page: notifications })],
  [/^\/signin$/, () => ({ page: signin, isOpen: true })],
  [/^\/settings$/, () => ({ page: settingsProfile })],
  [/^\/settings\/(security|notifications|people)$/, (tab) => ({ page: { security: settingsSecurity, notifications: settingsNotifications, people: settingsPeople }[tab] })],
  [/^\/tag\/([a-z0-9-]{2,24})$/, (slug) => ({ page: text("tag"), slug })],
  [new RegExp(`^/(${Object.keys(TEXTS).join("|")})$`), (name) => ({ page: text(name), isOpen: ["terms", "privacy", "copyright", "take-it-down"].includes(name) })],
]);

export const CODE_ROUTE = Object.freeze({ page: code, isOpen: true });
export { signInFirst };

/** The plain page at an address: { page, isOpen (even while the forum is members only), params, ... }, or null. */
export function plainRoute(url) {
  const path = url.pathname.slice(PLAIN.length).replace(/\/$/, "");
  for (const [shape, read] of ROUTES) {
    const found = shape.exec(path);
    const route = found && read(...found.slice(1));
    if (route) return { ...route, params: url.searchParams, url };
  }
  return null;
}
