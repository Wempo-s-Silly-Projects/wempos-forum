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

// The menus: the header on a wide screen, the bar at the bottom of a phone or
// down the side of a tablet.
// Both are drawn from this one list, so they can't drift apart.
import { api, setCsrfToken } from "./api.js";
import { BOARD_SLUGS, boardBlurb, boardIcon, boardLabel } from "./boards.js";
import { emit } from "./bus.js";
import { disclosure, el } from "./dom.js";
import { LOCALES } from "../shared/locales.js";
import { currentLocale, setLocale, t } from "./i18n.js";
import { icon, iconButton } from "./icons.js";
import { SIGN_IN_PATH, SIGN_UP_PATH, signInLink, signUpLink } from "./join-panel.js";
import { loadMenuLinks, menuLinkGroups, menuLinksVersion } from "./menu-links.js";
import { shortcutSheet } from "./keys.js";
import { noteWho } from "./ready.js";
import { deskHref } from "./site.js";
import { isStaff, state } from "./state.js";
import { paintTitle } from "./tabs.js";

export { SIGN_IN_PATH } from "./join-panel.js";

// who:    all, guest, member or staff
// header: brand (the logo, in index.html), direct, browse (menu), account (menu)
// phone:  bar, more (menu)
// label, then phoneLabel (its name in the bar) and short (the words under its icon)
export const NAV_ITEMS = Object.freeze([
  { id: "home", href: "/", icon: "home", who: "all", header: "brand", phone: "bar", label: "shell.home", phoneLabel: "shell.home", short: "shell.home" },
  { id: "suggestions", href: "/suggestions", icon: "lightbulb", who: "all", header: "browse", phone: "more", label: "nav.suggestions" },
  { id: "leaderboard", href: "/leaderboard", icon: "trophy", who: "all", header: "browse", phone: "more", label: "nav.leaderboard" },
  { id: "rules", href: "/rules", icon: "scroll", who: "all", header: "browse", phone: "more", label: "nav.rules" },
  { id: "tags", href: "/tags", icon: "tag", who: "all", header: "browse", phone: "more", label: "nav.tags" },
  { id: "saved", href: "/bookmarks", icon: "bookmarks", who: "member", header: "direct", phone: "more", label: "nav.savedPosts" },
  { id: "mine", href: "/mine", icon: "list", who: "member", header: "direct", phone: "bar", label: "feed.myPosts", phoneLabel: "shell.myPosts", short: "shell.myPosts" },
  { id: "settings", href: "/?settings", icon: "sliders", who: "member", header: "direct", phone: "more", label: "settings.title" },
  { id: "notifications", href: "/notifications", icon: "bell", who: "member", header: "direct", phone: "bar", label: "bell.label", phoneLabel: "shell.notifications", short: "shell.alertsShort" },
  { id: "signup", href: SIGN_UP_PATH, icon: "user-plus", who: "guest", header: "direct", phone: "bar", label: "join.signUp", phoneLabel: "join.signUp", short: "join.signUp" },
  { id: "signin", href: SIGN_IN_PATH, icon: "log-in", who: "guest", header: "direct", phone: "bar", label: "common.signIn", phoneLabel: "shell.signIn", short: "shell.signIn" },
  { id: "profile", icon: "person", who: "member", header: "account", phone: "bar", label: "nav.profileOf", phoneLabel: "common.profile", short: "common.profile" },
  { id: "desk", href: "/admin", icon: "shield", who: "staff", header: "account", phone: "more", label: "nav.moderationDesk" },
  { id: "shortcuts", who: "member", header: "account", phone: "more", label: "shortcuts.title" },
  { id: "logout", action: "logout", icon: "logout", who: "member", header: "account", phone: "more", label: "common.signOut" },
].map(Object.freeze));

/** The items this viewer has, in the header and on a phone alike. */
export function itemsFor(user) {
  const shown = {
    all: () => true,
    guest: () => !user,
    member: () => Boolean(user),
    staff: () => isStaff(user),
  };
  return NAV_ITEMS.filter((item) => shown[item.who](item));
}

const hrefOf = ({ id, href }) => {
  if (id === "profile") return "/users/" + encodeURIComponent(state.user?.username ?? "");
  return id === "desk" ? deskHref() : href;
};
const DOORS = ["signin", "signup"];
// Signing in is a real page load, and so is a desk on another host.
const staysHere = (item) => !DOORS.includes(item.id) && hrefOf(item).startsWith("/");
function isCurrent(item) {
  if (DOORS.includes(item.id)) return false;
  if (item.id === "home") return location.pathname === "/" && !new URLSearchParams(location.search).has("settings");
  return location.pathname === hrefOf(item);
}
const linkTo = (item) => ({ href: hrefOf(item), "data-app-link": staysHere(item), "aria-current": isCurrent(item) ? "page" : null });

function menuEntry(item) {
  if (item.id === "shortcuts") return shortcutSheet();
  const inside = [item.icon && icon(item.icon), el("span", { text: t(item.label, { name: state.user?.username ?? "" }) })];
  const look = { class: "button button-quiet nav-menu-item" };
  return item.action ? el("button", { ...look, type: "button", data: { action: item.action } }, inside) : el("a", { ...look, ...linkTo(item) }, inside);
}

/** A button that opens a panel over the page. It closes when you go elsewhere. */
function menu(kind, label, toggleClass, name, ...content) {
  const { wrap, toggle, setOpen } = disclosure({
    id: `nav-${kind}-panel`, label, wrapClass: `nav-menu nav-${kind}`, toggleClass: `${toggleClass} nav-menu-toggle`, panelClass: "nav-menu-panel",
  }, ...content);
  if (name) {
    toggle.setAttribute("aria-label", name);
    toggle.title = name;
  }
  wrap.addEventListener("focusout", ({ relatedTarget }) => {
    if (relatedTarget && !wrap.contains(relatedTarget)) setOpen(false);
  });
  return { wrap, toggle, setOpen };
}

const groupIn = (scope) => (name, heading, entries, extraClass = "") => {
  const id = `nav-${scope}-group-${name}`;
  return el("div", { class: ["nav-group", extraClass, `nav-group-${name}`].filter(Boolean).join(" "), role: "group", "aria-labelledby": id },
    el("span", { id, class: "nav-group-label", text: heading }), entries);
};

const boardLinks = () => BOARD_SLUGS.map((slug) => el("a", { class: "button button-quiet nav-menu-item", href: `/c/${slug}`, title: boardBlurb(slug), "data-app-link": true },
  icon(boardIcon(slug)), el("span", { text: boardLabel(slug) })));

function languagePicker() {
  const select = el("select", { name: "language", title: t("language.label"), on: { change: () => setLocale(select.value) } },
    LOCALES.map(({ code, name }) => el("option", { value: code, lang: code, text: name })));
  select.value = currentLocale();
  return el("label", { class: "language-picker" }, el("span", { class: "visually-hidden", text: t("language.label") }), select);
}

const bellLabel = (count) => (count ? t("bell.labelUnread", { count }) : t("bell.label"));
// The number is in its name; what you see is a dot.
const unreadDot = () => el("span", { class: "notification-badge", data: { notificationCount: "true" }, hidden: state.unread === 0 });
const bell = () => el("a", { id: "notification-bell", class: "button button-secondary notification-bell icon-button", href: "/notifications", "aria-label": bellLabel(state.unread) },
  icon("bell"), unreadDot());

function headerItem(item) {
  if (item.id === "notifications") return bell();
  // Two buttons with words: without their icons the search box keeps its room.
  if (item.id === "signup") return signUpLink({ icon: null });
  if (item.id === "signin") return signInLink({ icon: null });
  return iconButton(item.icon, { class: "button button-secondary icon-button", href: hrefOf(item), label: t(item.label), "data-app-link": true });
}

function drawHeader() {
  const items = itemsFor(state.user);
  const inPlace = (place) => items.filter(({ header }) => header === place);
  const group = groupIn("header");
  const menus = [menu("browse", [icon("compass"), t("nav.browse")], "button button-secondary", null,
    inPlace("browse").map(menuEntry), group("boards", t("nav.boards"), boardLinks()), menuLinkGroups(group))];
  const account = inPlace("account").map(menuEntry);
  if (account.length) menus.push(menu("account", icon("person"), "button button-secondary icon-button", t("nav.account"), account));
  const [browse, own] = menus.map(({ wrap }) => wrap);
  document.querySelector("#account-actions").replaceChildren(browse, ...inPlace("direct").map(headerItem), ...(own ? [own] : []), languagePicker());
  return menus;
}

function barItem(item) {
  const label = t(item.phoneLabel);
  return el("a", { class: "mobile-bar-item", id: ["signup", "signin", "profile"].includes(item.id) ? `mobile-${item.id}` : null, "aria-label": label, title: label, ...linkTo(item) },
    icon(item.icon), el("span", { text: t(item.short) }), item.id === "notifications" && unreadDot());
}

function drawPhoneBar() {
  const items = itemsFor(state.user);
  const more = items.filter(({ phone }) => phone === "more");
  const [browse, account] = [more.filter(({ header }) => header === "browse"), more.filter(({ header }) => header !== "browse")];
  const group = groupIn("mobile");
  const made = menu("mobile-more", [icon("dots"), el("span", { text: t("nav.more") })], "mobile-bar-item", null,
    group("browse", t("nav.browse"), browse.map(menuEntry)),
    account.length > 0 && group("account", t("nav.account"), account.map(menuEntry)),
    group("boards", t("nav.boards"), boardLinks()), menuLinkGroups(group),
    group("language", t("language.label"), languagePicker()));
  document.querySelector(".mobile-bar").replaceChildren(...items.filter(({ phone }) => phone === "bar").map(barItem), made.wrap);
  return [made];
}

let drawn = { key: null, menus: [] };
const isOpen = ({ toggle }) => toggle.getAttribute("aria-expanded") === "true";

/** Draws the menus for state.user, unless nothing in them changed. An open menu closes. */
export function drawNav() {
  const { user } = state;
  const key = JSON.stringify([user?.username, user?.role, location.pathname, location.search, menuLinksVersion()]);
  if (key !== drawn.key || drawn.menus.some(isOpen)) drawn = { key, menus: [...drawHeader(), ...drawPhoneBar()] };
  paintUnread();
  loadMenuLinks(user ? `member:${user.username}` : "guest", drawNav);
}

function paintUnread() {
  // In the header and in the bar: only one of them is on the screen.
  for (const link of document.querySelectorAll('#notification-bell, .mobile-bar-item[href="/notifications"]')) {
    link.setAttribute("aria-label", bellLabel(state.unread));
    link.querySelector("[data-notification-count]").hidden = state.unread === 0;
  }
}

/** A new number of unread notifications: the bell, the tab's title, its icon and the other tabs. */
export function setUnread(count) {
  state.unread = Number.isSafeInteger(count) && count > 0 ? count : 0;
  paintUnread();
  paintTitle(state.unread);
  emit("unread", "notifications", state.unread);
}

export function startNav() {
  document.addEventListener("click", ({ target }) => {
    for (const open of drawn.menus) if (isOpen(open) && !open.wrap.contains(target)) open.setOpen(false);
  });
}

/** forgetAll() removes what this browser remembers for the member. It runs even when the server can't be reached. */
export async function signOut(forgetAll) {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } finally {
    await forgetAll();
  }
  emit("signout");
  setCsrfToken("");
  noteWho(false);
  location.assign("/");
}
