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

// The feeds: home, a board and your own posts.
import { api } from "../core/api.js";
import { BOARD_SLUGS, boardBlurb, boardChoices, boardLabel } from "../core/boards.js";
import { emit } from "../core/bus.js";
import { el, heading, panel } from "../core/dom.js";
import { selectField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn, setting } from "../core/site.js";
import { isStaff } from "../core/state.js";
import { device } from "../core/storage.js";
import { BOARDS } from "../shared/boards.js";
import { HOMEPAGE_VIEWS, TOP_MENU_MODULE, homepageView, topMenuItems } from "../shared/top-menu.js";
import { composer } from "../write/composer.js";
import { boardHint } from "./board-hint.js";
import { PAGE_SIZE, addOlder, feedEnd, olderButton, postList, signInPrompt } from "./post-list.js";

const SUGGESTIONS = "suggestions";

/** An empty spot that another part of the forum fills. */
function spot(name, className) {
  const box = el("div", { class: className });
  emit("place", name, box);
  return box;
}

// ---- What's on top of home

const INTERESTS = ["Online", "Themes", "Flairs", "Banners", "More"];
const introduction = () => el("section", { class: "personal-intro" },
  heading(t("feed.introTitle")),
  el("p", { class: "personal-intro-copy", text: t("intro.welcome") }),
  el("ul", { class: "personal-tags" }, INTERESTS.map((name) => el("li", { text: t(`intro.interest${name}`) }))),
  el("span", { class: "intro-doodle", "aria-hidden": "true", text: ":3" }));

const WELCOME_KEY = "wempo:welcome-banner-dismissed";
/** The owner's hello (module "welcome"). Closing it hides this text on this device; a new text shows again. */
async function welcome(box, signal) {
  if (!moduleOptedIn("welcome")) return;
  const { banner } = await api("/api/welcome", { signal });
  if (!banner) return;
  const text = banner.text?.trim() || (banner.name ? t("welcome.bannerMember", { name: banner.name }) : t("welcome.bannerGuest"));
  if (device.get(WELCOME_KEY) === text) return;
  const close = () => {
    device.set(WELCOME_KEY, text);
    box.replaceChildren();
  };
  box.append(el("aside", { class: "welcome-banner", "aria-label": t("welcome.label") },
    el("p", { class: "welcome-banner-text", text }),
    el("button", { type: "button", class: "button button-quiet welcome-banner-dismiss", on: { click: close }, text: t("banner.dismiss") })));
}

/** Home's top. The search results have it too, without the welcome. */
export function homeTop({ route, signal }) {
  const hello = route.name === "home" && el("div", { class: "welcome-slot" });
  // No welcome is fine as well.
  if (hello) welcome(hello, signal).catch(() => {});
  return [hello, introduction(), spot("home-access")];
}
export const homeEnd = (user) => user && spot("settings-link");

// ---- The boards, and writing a post

const tab = (href, label, active, title) => el("a", { class: "feed-tab", href, title, "aria-selected": String(active), text: label });
const boardTabs = (active) => el("div", { class: "feed-tabs" },
  tab("/", t("feed.recentActivity"), active === "all"),
  BOARD_SLUGS.map((slug) => tab(`/c/${slug}`, boardLabel(slug), active === slug, boardBlurb(slug))));

function newPost({ label = t("feed.composerLabel"), submitLabel = t("feed.postMessage"), board = null, choices = null } = {}) {
  const fields = choices ? [selectField({ id: "post-create-new-board", name: "board", label: t("composer.category"), options: choices })] : [];
  const form = composer({ name: "post-create", id: "post-create-new-body", label, submitLabel, fields });
  if (board) form.dataset.board = board;
  if (choices) boardHint(form.querySelector("[name='board']"), form.querySelector("[name='body']"));
  return panel(t(board === SUGGESTIONS ? "composer.shareSuggestion" : "composer.startConversation"), "", form);
}

// ---- Active or newest

/** The chips of the owner's own menu (module "top-menu"), or null for the usual two. */
function ownMenu(user, isHome) {
  if (!moduleOptedIn(TOP_MENU_MODULE)) return null;
  const items = topMenuItems(setting("top_menu"), Boolean(user));
  return isHome
    ? { items, home: homepageView(setting("top_menu"), setting("default_homepage")) }
    : { items: items.filter((item) => HOMEPAGE_VIEWS.includes(item)), home: "latest" };
}
/** "new" or "latest" */
const viewOf = (route, menu) => route.view ?? menu?.home ?? "latest";

const CHIPS = {
  latest: ["feed.viewActive", (base, home) => (home === "new" ? `${base}?view=latest` : base)],
  new: ["feed.viewNewest", (base) => `${base}?view=new`],
  bookmarks: ["nav.savedPosts", () => "/bookmarks"],
  posted: ["feed.myPosts", () => "/mine"],
};
const viewChips = (base, view, menu) => el("nav", { class: "feed-views", "aria-label": t("feed.viewLabel") },
  (menu?.items ?? HOMEPAGE_VIEWS).map((item) => {
    const [label, address] = CHIPS[item];
    return el("a", { class: "feed-view", href: address(base, menu?.home), "aria-current": item === view ? "page" : null, text: t(label) });
  }));

// ---- The posts

const feedPath = ({ board, mine, view, before }) => "/api/posts?" + new URLSearchParams(Object.entries({
  board, mine, sort: view === "new" ? "new" : null, before,
}).filter(([, value]) => value));

const olderPosts = (label, { nextBefore }, data) => olderButton(t(label), { ...data, before: nextBefore });

/** Ideas are listed by likes, so each one says its place. */
function numberIdeas(root) {
  root.querySelectorAll(".post-list > .post-card").forEach((card, index) => {
    if (card.dataset.suggestionRank) return;
    const rank = index + 1;
    card.dataset.suggestionRank = rank;
    card.querySelector(".post-author").prepend(
      el("span", { class: "suggestion-rank", "aria-hidden": "true", text: `#${rank}` }),
      el("span", { class: "visually-hidden", text: t("feed.suggestionRank", { rank }) }));
  });
}

async function home(page) {
  const { main, route, user, signal } = page;
  const menu = ownMenu(user, true);
  const view = viewOf(route, menu);
  const feed = await api(feedPath({ view }), { signal });
  main.append(...homeTop(page).filter(Boolean));
  if (user) main.append(spot("newcomer", "newcomer-slot"), boardTabs("all"), newPost({ choices: boardChoices(user) }));
  main.append(heading(t("feed.recentActivity"), 2), viewChips("/", view, menu), postList(feed.posts));
  if (feed.nextBefore) main.append(olderPosts("feed.loadOlderPosts", feed, { view: view === "new" ? view : null }));
  if (user) main.append(homeEnd(user));
}

// ---- A board

const QUIET_BELOW = 5;
const DAY_MS = 86_400_000;
const IDEAS_SHOWN = [0, 1];
const IDEAS = { showcase: "showcase", suggestions: "suggestions", "game-dev": "gameDev", help: "help" };
const IDEAS_EACH = 3;
/** Two things to post about on a board with few posts; other ones tomorrow. */
function ideas(board, posts) {
  if (!Object.hasOwn(IDEAS, board) || posts >= QUIET_BELOW) return null;
  const today = Math.floor(Date.now() / DAY_MS);
  return el("aside", { class: "quiet-board-ideas" }, el("p", { class: "quiet-board-ideas-title", text: t("quietBoard.title") }),
    el("ul", {}, IDEAS_SHOWN.map((step) => el("li", { text: t(`quietBoard.${IDEAS[board]}${((today + step) % IDEAS_EACH) + 1}`) }))));
}

const WATCH_LEVELS = ["normal", "first", "watch", "mute"];
/** What you hear about from this board (module "category-notification-levels"). */
function watchPicker(board, signal) {
  const status = el("span", { class: "board-watch-status", role: "status" });
  const select = el("select", { class: "board-watch-select", disabled: true }, WATCH_LEVELS.map((level) => el("option", { value: level, text: t(`boardWatch.${level}`) })));
  let saved = "normal";
  const failed = () => {
    select.value = saved;
    status.textContent = t("boardWatch.failed");
  };
  api("/api/board-watch", { signal }).then(({ levels }) => {
    saved = WATCH_LEVELS.includes(levels?.[board]) ? levels[board] : saved;
    select.value = saved;
    select.disabled = false;
  }).catch(failed);
  select.addEventListener("change", async () => {
    const level = select.value;
    select.disabled = true;
    try {
      await api("/api/board-watch", { method: "PUT", body: { board, level } });
      saved = level;
      status.textContent = t("boardWatch.saved");
    } catch {
      failed();
    }
    select.disabled = false;
  });
  return el("p", { class: "board-watch" }, el("label", { class: "board-watch-label" }, `${t("boardWatch.label")} `, select), status);
}

function boardComposer(slug) {
  const { staffOnly } = BOARDS[slug];
  return newPost({
    board: slug,
    label: staffOnly ? t("feed.postSiteUpdate") : t("feed.startThreadIn", { board: boardLabel(slug) }),
    submitLabel: t(staffOnly ? "feed.postUpdate" : "feed.postMessage"),
  });
}

async function category({ main, route, user, signal }) {
  const slug = route.board;
  const isIdeas = slug === SUGGESTIONS;
  const feed = await api(feedPath({ board: slug, view: route.view }), { signal });
  const { staffOnly } = BOARDS[slug];
  main.append(boardTabs(slug));
  if (user && (!staffOnly || isStaff(user))) main.append(boardComposer(slug));
  main.append(heading(boardLabel(slug), 2), el("p", { class: "muted", text: boardBlurb(slug) }));
  if (user && moduleOptedIn("category-notification-levels")) main.append(watchPicker(slug, signal));
  if (slug === "showcase") main.append(spot("showcase-gallery"));
  const menu = ownMenu(user, false);
  if (!isIdeas) main.append(viewChips(`/c/${slug}`, viewOf(route, menu), menu));
  main.append(postList(feed.posts, isIdeas ? t("feed.suggestionsEmpty") : t("feed.categoryEmpty", { board: boardLabel(slug) })));
  const suggestions = user && !staffOnly && route.view !== "new" && ideas(slug, feed.posts.length);
  if (suggestions) main.append(suggestions);
  if (isIdeas) numberIdeas(main);
  if (feed.nextBefore) main.append(olderPosts("feed.loadOlderPosts", feed, { board: slug, view: route.view }));
}

// ---- Your own posts

async function mine({ main, user, signal }) {
  if (!user) {
    main.append(...signInPrompt(t("feed.myPosts"), t("feed.signInMine")));
    return;
  }
  const feed = await api(feedPath({ mine: 1 }), { signal });
  main.append(boardTabs("mine"), newPost(), heading(t("feed.myPosts"), 2), postList(feed.posts));
  if (feed.nextBefore && feed.posts.length === PAGE_SIZE) main.append(olderPosts("feed.loadOlderPosts", feed, { mine: 1 }));
}

async function loadMore(button) {
  const { board, mine: own, view, before } = button.dataset;
  const isIdeas = board === SUGGESTIONS;
  const root = button.parentElement;
  const feed = await api(feedPath({ board, mine: own, view, before }));
  addOlder(button, feed.posts);
  if (isIdeas) numberIdeas(root);
  const more = feed.posts.length === PAGE_SIZE && feed.nextBefore;
  button.replaceWith(more ? olderPosts(isIdeas ? "feed.loadOlderSuggestions" : "feed.loadOlderPosts", feed, { board, mine: own, view }) : feedEnd(root));
}

export const PAGES = { home, category, mine };
export const ACTIONS = { "load-more": loadMore };
