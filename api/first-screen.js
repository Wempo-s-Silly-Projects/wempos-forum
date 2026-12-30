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

// The first screen, painted into the page. On a slow phone the scripts need a
// second or more; the posts are there as soon as the page and its styles are.
// The app draws over it when it's ready (public/js/core/first-screen.js).
//
// Nothing is read here. The page brings the answers of its own API reads along
// (boot-island.js), made for exactly this visitor, and this only draws them: a
// post the API doesn't show can't be on the page. The page is never cached.
import { boardBlurb, boardLabel } from "../public/js/core/boards.js";
import { el, heading, panel } from "../public/js/core/dom.js";
import { form, inputField } from "../public/js/core/forms.js";
import { createTranslator, directionOf, matchLocale, pickLocale, t, tn } from "../public/js/core/i18n.js";
import { chips, profileHref } from "../public/js/core/people.js";
import { brand, moduleOptedIn, setting } from "../public/js/core/site.js";
import { isStaff } from "../public/js/core/state.js";
import { timeTag } from "../public/js/core/time.js";
import { boardTabs, feedPath, introduction, ownMenu, viewChips, viewOf } from "../public/js/read/feed-top.js";
import { leaderboardAddress, leaderboardParts } from "../public/js/read/leaderboard.js";
import { maskSpoilers } from "../public/js/shared/markdown-core.js";
import { drawText } from "../public/js/text/draw.js";
import { hasPlainLinks } from "../public/js/text/plain-links.js";
import { onPaper } from "./core/paper.js";

// Enough to fill a phone's screen twice.
const MOST_CARDS = 10;
const MOST_REPLIES = 5;
const CARD = Object.freeze({ characters: 600, blocks: 4 });
const OPENING = Object.freeze({ characters: 2400, blocks: 16 });
const MOST_LANGUAGES = 8;
const SITE_TEXTS = "site-texts";
const SIGN_IN = "/signin";

// ---- The posts

function byline(author, viewer) {
  if (!author) return el("div", { class: "post-author" }, el("span", { class: "author-name", text: t("render.removedAccount") }));
  // The drawing for a member without a picture needs a library.
  const picture = author.avatarUrl ? el("img", { class: "avatar", src: author.avatarUrl, alt: "" }) : el("span", { class: "avatar", "aria-hidden": "true" });
  return el("div", { class: "post-author" }, author.role === "owner" ? el("span", { class: "avatar-crowned" }, picture) : picture,
    el("a", { class: "author-name", href: profileHref(author.username), text: author.username }), chips(author, viewer));
}

function card(post, viewer, { characters, blocks }) {
  // Covered first, so a cut can't open a spoiler.
  const text = maskSpoilers(String(post.body ?? "")).slice(0, characters);
  return el("article", { class: "post-card" }, el("header", { class: "post-header" }, byline(post.author, viewer), timeTag(post.createdAt, { class: "post-time" })),
    drawText(text, { plainLinks: hasPlainLinks(post.author) }).elements.slice(0, blocks));
}

const postList = ({ posts }, viewer, empty = t("render.noPosts")) => (posts.length
  ? el("div", { class: "post-list" }, posts.slice(0, MOST_CARDS).map((post) => card(post, viewer, CARD))) : el("p", { class: "empty-state", text: empty }));

/** What a guest sees where a member's own posts are. */
const signInFirst = (title, text) => [heading(title, 2), el("p", { class: "muted", text }), signInLink("secondary")];
const signInLink = (kind) => el("a", { class: `button button-${kind}`, href: SIGN_IN, text: t("common.signIn") });
const passkeyButton = () => el("button", { type: "button", class: "button button-quiet passkey-sign-in", text: t("security.passkeySignIn") });

function profileScreen({ unavailable, hidden, banned, username, avatarUrl, bio, postsCount, repliesCount }) {
  const nothing = (title, text) => [heading(title), el("p", { class: "empty-state", text })];
  if (unavailable) return nothing(t("profile.unavailableTitle"), t("profile.unavailableBody"));
  if (hidden) return nothing(username, t("profile.hiddenBody"));
  // The time a ban has left keeps running, so that's for the app.
  if (banned) return null;
  const counts = [tn("counts.posts", Number(postsCount) || 0), tn("counts.replies", Number(repliesCount) || 0)].join(t("counts.separator"));
  const name = "avatar profile-avatar";
  return [el("section", { class: "profile-heading" },
    avatarUrl ? el("img", { class: name, src: avatarUrl, alt: t("profile.avatarOf", { name: username }) }) : el("span", { class: name, "aria-hidden": "true" }),
    el("h1", { class: "page-heading profile-name", text: username }), el("p", { class: "profile-post-counts", text: counts })),
  el("p", { class: "profile-bio", text: bio || t("profile.noBio") })];
}

// ---- The pages: what's on them first, in the order the app has it

const SCREENS = Object.freeze({
  home(route, feed, user) {
    const menu = ownMenu(user, true);
    return [introduction(), user ? boardTabs("all") : panel(t("auth.doorTitle"), t("auth.signInBody"), signInLink("primary"), passkeyButton()),
      heading(t("feed.recentActivity"), 2), viewChips("/", viewOf(route, menu), menu), postList(feed, user)];
  },
  category(route, feed, user) {
    const [{ board }, menu] = [route, ownMenu(user, false)];
    const isIdeas = board === "suggestions";
    return [boardTabs(board), heading(boardLabel(board), 2), el("p", { class: "muted", text: boardBlurb(board) }),
      !isIdeas && viewChips(`/c/${board}`, viewOf(route, menu), menu),
      postList(feed, user, isIdeas ? t("feed.suggestionsEmpty") : t("feed.categoryEmpty", { board: boardLabel(board) }))];
  },
  mine: (_, feed, user) => (user ? [boardTabs("mine"), heading(t("feed.myPosts"), 2), postList(feed, user)]
    : signInFirst(t("feed.myPosts"), t("feed.signInMine"))),
  // A folder has a name of its own, and its own read: that's for the app.
  bookmarks: ({ folder }, saved, user) => !folder && (user
    ? [heading(t("feed.savedTitle"), 2), el("p", { class: "muted", text: t("feed.savedPrivate") }), postList({ posts: saved.bookmarks }, user, t("feed.bookmarksEmpty"))]
    : signInFirst(t("feed.savedTitle"), t("feed.signInSaved"))),
  leaderboard: (_, reply) => [heading(t("pages.leaderboardTitle"), 2), leaderboardParts(reply)],
  profile: (_, member) => profileScreen(member),
  // A member goes home from here.
  join: (_, __, user) => !user && [el("section", { class: "panel join-panel" }, el("h1", { text: t("join.title") }), el("p", { text: t("join.body") }),
    el("a", { class: "button", href: SIGN_IN, text: t("join.signUp") }))],
  post: (_, post, user) => [heading(t("post.conversationTitle")), card(post, user, OPENING), heading(t("post.repliesTitle"), 2),
    post.replies?.length ? el("div", { class: "post-list replies-list" }, post.replies.slice(0, MOST_REPLIES).map((reply) => card(reply, user, CARD)))
      : el("p", { class: "empty-state", text: t("post.noReplies") })],
  // Somebody can start typing: the app takes over what's in the fields.
  signin: (_, __, user) => !user && [panel(t("common.signIn"), t("auth.signInBody"), form("signin", [
    inputField({ id: "signin-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true, minlength: 3, maxlength: 24 }),
    inputField({ id: "signin-password", name: "password", label: t("auth.password"), type: "password", autocomplete: "current-password", required: true, maxlength: 128 }),
  ], t("common.signIn")), passkeyButton())],
});

const FIRST_READS = Object.freeze({
  home: (route) => feedPath({ view: viewOf(route, ownMenu(null, true)) }),
  category: ({ board, view }) => feedPath({ board, view }),
  mine: (_, user) => user && feedPath({ mine: 1 }),
  bookmarks: ({ folder }, user) => user && !folder && "/api/me/bookmarks",
  leaderboard: leaderboardAddress,
  profile: ({ username }) => `/api/users/${encodeURIComponent(username)}`,
  post: ({ id }) => Number.isSafeInteger(id) && `/api/posts/${id}`,
});

/** What the app asks the API for first on this page, or null. metas: what the page's head says about the forum. */
export const firstRead = (page, metas, user) =>
  (Object.hasOwn(FIRST_READS, page.name) && onPaper({ metas }, () => FIRST_READS[page.name](page, user))) || null;

// ---- The reader's language

/** "de-AT,de;q=0.9,en;q=0.5" -> ["de-AT", "de", "en"], the best one first. */
export const acceptedLanguages = (header) => String(header ?? "").split(",").map((part) => {
  const [tag, ...params] = part.split(";").map((piece) => piece.trim());
  const quality = params.find((param) => param.startsWith("q="));
  return { tag, quality: quality ? Number(quality.slice(2)) : 1 };
}).filter(({ tag, quality }) => tag && tag !== "*" && quality > 0).sort((one, other) => other.quality - one.quality).map(({ tag }) => tag).slice(0, MOST_LANGUAGES);

// The texts only change with a deploy, and that starts new isolates.
const tables = new Map();
function textsOf(assets, code) {
  if (!tables.has(code)) {
    const reading = assets.fetch(new Request(`https://assets.local/locales/${code}.json`)).then((file) => file.json());
    tables.set(code, reading);
    reading.catch(() => tables.delete(code));
  }
  return tables.get(code);
}

/** Where the owner's own wording for this reader comes from, or null when there's none. */
export const siteTextsRead = (languageCode, metas) => (onPaper({ metas }, () => moduleOptedIn(SITE_TEXTS)) ? `/api/site-texts?locale=${languageCode}` : null);

/** The language somebody without a saved choice gets. The choice itself stays on their device, where the server can't see it. */
export function readerLanguage(request, metas) {
  const owners = onPaper({ metas }, () => setting("default_locale"));
  return pickLocale(null, matchLocale(owners) ? [owners] : acceptedLanguages(request.headers.get("Accept-Language")));
}

async function translatorFor(code, env, metas, own) {
  const [english, texts] = await Promise.all(["en", code].map((language) => textsOf(env.ASSETS, language)));
  // Copying all the texts takes a while, so only for an owner who changed some.
  const withOwn = (shipped, changed) => (changed ? { ...shipped, ...changed } : shipped);
  return createTranslator(code, withOwn(texts, own?.texts), withOwn(english, own?.fallback), onPaper({ metas }, brand));
}

// ---- Into the page

const MAIN = /(<main id="main-content" class="main-content)("[^>]*>)[\s\S]*?(<\/main>)/;

// The API leaves hidden posts out for members. Staff can get them, and a copy in the page is one too many.
const holdsHidden = (value) => Boolean(value) && typeof value === "object" && (value.visibility === "hidden" || Object.values(value).some(holdsHidden));

/** `html` with the first screen in it, or as it was when there's nothing to paint. answers: the data of the reads that went well, by address. */
export async function withFirstScreen(html, page, { env, metas, answers, language }) {
  const { user = null } = answers["/api/session"] ?? {};
  const path = firstRead(page, metas, user);
  const data = path ? answers[path] : {};
  const isReady = Object.hasOwn(SCREENS, page.name) && answers["/api/session"] && !answers["/api/setup/status"]?.required && data;
  if (!isReady || isStaff(user) || holdsHidden(data)) return html;
  try {
    const translator = await translatorFor(language, env, metas, answers[siteTextsRead(language, metas)]);
    const screen = onPaper({ metas, translator }, () => {
      const parts = SCREENS[page.name](page, data, user);
      return parts && String(el("div", { class: "first-screen", lang: language, dir: directionOf(language) }, parts));
    });
    return screen ? html.replace(MAIN, (_, start, end, close) => `${start}${page.name === "home" ? " home-page" : ""}${end}${screen}${close}`) : html;
  } catch (error) {
    console.error("the first screen is missing:", error instanceof Error ? error.message : "unknown");
    return html;
  }
}
