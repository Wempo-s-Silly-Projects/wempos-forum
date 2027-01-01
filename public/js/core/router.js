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

// Goes from page to page without loading the site again, and hands buttons
// and forms to the area that listed them (core/pages.js).
import { pageAt, pageModule } from "../shared/routes.js";
import { api, setCsrfToken } from "./api.js";
import { boardLabel } from "./boards.js";
import { reloadIfOld } from "./build.js";
import { emit } from "./bus.js";
import { el, heading, main, setMessage } from "./dom.js";
import { keepFirstScreen } from "./first-screen.js";
import { t } from "./i18n.js";
import { claimInvite, renderJoinPage } from "./invite.js";
import { followLive } from "./live.js";
import { SIGN_IN_PATH, drawNav, setUnread } from "./nav.js";
import { renderNotFoundPage } from "./not-found.js";
import { createProgressBar, polish } from "./polish.js";
import { fallBack, hasReady, isOutdated, isStandIn, noteWho, openReady, setAside, standsInForMember } from "./ready.js";
import { guestMustSignIn, isServerPath, otherHostUrl, pageModuleOn } from "./site.js";
import { markSessionKnown, state } from "./state.js";
import { paintTitle } from "./tabs.js";
import { reportError } from "./telemetry.js";

const OWN_PAGES = { "not-found": renderNotFoundPage, join: renderJoinPage };
// Something that was deleted is an honest 404, not an error.
const CAN_BE_GONE = ["post", "tag"];

const TITLES = Object.freeze({
  search: "app.pageSearch", settings: "settings.title", mine: "app.pageMine", leaderboard: "app.pageLeaderboard", rules: "app.pageRules",
  terms: "shell.terms", privacy: "shell.privacy", about: "app.pageAbout", users: "app.pageUsers", filter: "app.pageFilter", top: "app.pageTop",
  "published-page": "app.pagePublished", "mcp-setup": "app.pageMcpSetup", tags: "app.pageTags", tag: "app.pageTag", post: "app.pagePost",
  profile: "app.pageProfile", admin: "app.pageAdmin", notifications: "app.pageNotifications", bookmarks: "app.pageBookmarks", setup: "app.pageSetup",
  "not-found": "app.pageNotFound", join: "join.title", signin: "common.signIn", register: "join.signUp", "full-search": "modules.label.search",
  "recover-owner": "ownership.recoverTitle", "app-signin": "appSignIn.title",
});

function titleOf(route) {
  if (route.name === "home") return t("app.siteName");
  const page = route.name === "category" ? boardLabel(route.board) : t(TITLES[route.name] ?? "app.siteName");
  return t("app.titleWithPage", { page });
}

let registry = null;
let actions = {};
let turn = new AbortController();
// Until the first page may be drawn (a sign-in is being checked), and when it
// never may (it was refused), going somewhere is a real page load.
let started = false;
const bar = createProgressBar();

// Every page starts clean: another member's colours must not stay behind.
function emptyMain(route) {
  const root = main();
  root.classList.remove("profile-section", "profile-theme-scope");
  root.classList.toggle("home-page", route.name === "home");
  for (const name of ["--profile-accent", "--banner-color"]) root.style.removeProperty(name);
  if (!keepFirstScreen(root)) root.replaceChildren();
  setMessage();
  return root;
}

// Once there's an owner, setup never comes back, so that answer is kept.
let setupDone = null;
async function setupStatus() {
  if (setupDone) return setupDone;
  const status = await api("/api/setup/status");
  if (status?.required === false) setupDone = status;
  return status;
}

async function readSession(signal) {
  const isReal = !hasReady("/api/session");
  let session;
  try {
    session = await api("/api/session");
  } catch (error) {
    if (signal.aborted || !await fallBack(signal)) throw error;
    return api("/api/session");
  }
  if (!isReal) return session;
  noteWho(Boolean(session?.user));
  // Now that it's a guest for sure, a ready page will do.
  if (!session?.user) await openReady(signal);
  return session;
}

/** Who's looking and whether this page is still the newest build, or null when it isn't worth going on. */
async function whoIsThere(signal) {
  if (!await openReady(signal)) return null;
  const [session, setup, old] = await Promise.all([readSession(signal), setupStatus(), reloadIfOld()]);
  if (signal.aborted || old) return null;
  setCsrfToken(session?.csrfToken);
  const invitedBy = session?.user ? await claimInvite() : null;
  if (signal.aborted) return null;
  state.user = session?.user ? { ...session.user, ...(invitedBy ? { invitedBy } : {}) } : null;
  markSessionKnown();
  drawNav();
  // Nobody signed out: what this browser keeps for its member stays.
  if (isStandIn()) return { session, setup };
  setUnread(state.user ? Number(session.unreadNotifications) : 0);
  registry.tell("onSession", state.user);
  return { session, setup };
}

async function draw(route, signal) {
  const root = emptyMain(route);
  const context = await whoIsThere(signal);
  if (!context) return;
  const { user } = state;
  if (guestMustSignIn(route.name, user)) {
    navigate(SIGN_IN_PATH, { replace: true });
    return;
  }
  const page = { main: root, route, user, signal, navigate, ...context };
  // Only now: an old page must not mix with a new build's scripts.
  const render = OWN_PAGES[route.name] ?? await registry.find("pages", route.name) ?? renderNotFoundPage;
  if (signal.aborted) return;
  document.title = titleOf(route);
  paintTitle(state.unread);
  followLive(user, route.name);
  try {
    await render(page);
  } catch (error) {
    if (error?.code === "not_ready" && !signal.aborted) {
      setAside();
      await draw(route, signal);
      return;
    }
    if (signal.aborted || error?.status !== 404 || !CAN_BE_GONE.includes(route.name)) throw error;
    root.replaceChildren();
    renderNotFoundPage(page);
  }
  if (signal.aborted) return;
  if (standsInForMember()) root.prepend(el("p", { class: "global-notice", role: "status", text: t("ready.busy") }));
  polish(root);
  registry.tell("afterPage", root);
}

function paintFailure(error, title = t("app.errorHeading"), text = error.message) {
  main().replaceChildren(heading(title), el("p", { class: "error-copy", text }));
}

/** Without a line a page may have something kept in this browser to show instead. */
async function isDrawnWithoutLine(route, error, signal) {
  const root = main();
  const answers = await registry.tell("onPageFailure", { main: root, route, error, signal, user: state.user });
  if (signal.aborted) return true;
  const isDrawn = answers.includes(true);
  if (isDrawn) polish(root);
  return isDrawn;
}

/** Draws a page. The one before it is told to stop, and what it still brings is ignored. */
async function show(asked) {
  const elsewhere = otherHostUrl(asked.name);
  if (elsewhere) {
    location.assign(elsewhere);
    return;
  }
  const module = pageModule(asked.name);
  const route = module && !pageModuleOn(module) ? { name: "not-found" } : asked;
  turn.abort();
  turn = new AbortController();
  const { signal } = turn;
  state.page = route;
  bar.start();
  try {
    await draw(route, signal);
  } catch (error) {
    if (signal.aborted || await isDrawnWithoutLine(route, error, signal)) return;
    reportError("route-render", error, route.name);
    setMessage(error.message, true);
    paintFailure(error);
  } finally {
    if (!signal.aborted) bar.done();
  }
}

function showAddress() {
  shownAddress = pageAddress();
  return show(pageAt(location.pathname, location.search));
}

// Following a link to a spot on this page (#reply-…) is a popstate too. When that spot is already there, nothing has to be asked again.
let shownAddress = "";
const pageAddress = () => location.pathname + location.search;
const isSpotHere = () => pageAddress() === shownAddress && location.hash !== "" && document.getElementById(location.hash.slice(1)) !== null;
function onPopState() {
  if (!isSpotHere()) showAddress();
}

/** Goes to a page here. replace: the page you leave can't be gone back to. */
export async function navigate(path, { replace = false } = {}) {
  if (!started) {
    location[replace ? "replace" : "assign"](path);
    return;
  }
  if (replace) history.replaceState({}, "", path);
  else history.pushState({}, "", path);
  await showAddress();
}

/** Draws the page you're on again. */
export const rerender = () => show(state.page);

export function showStartFailure(error) {
  reportError("route-render", error);
  console.error("The forum could not start:", error);
  paintFailure(error, t("app.startupHeading"), t("app.startupBody"));
}

const isPlainClick = (event) => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

function followLink(event) {
  const link = event.target.closest("a");
  if (!started || !link || !isPlainClick(event) || event.defaultPrevented || link.origin !== location.origin) return false;
  if (link.hash || link.hasAttribute("download") || (link.target && link.target !== "_self") || isServerPath(link.pathname)) return false;
  event.preventDefault();
  navigate(link.pathname + link.search);
  return true;
}

async function onClick(event) {
  if (!(event.target instanceof Element) || registry.ask("onClick", event) || followLink(event)) return;
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const after = registry.ask("beforeAction", button);
  try {
    const { action } = button.dataset;
    const run = Object.hasOwn(actions, action) ? actions[action] : await registry.find("actions", action);
    await run?.(button);
  } catch (error) {
    setMessage(error.message, true);
  } finally {
    after?.();
  }
}

async function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.dataset.submitting === "true") return;
  form.dataset.submitting = "true";
  try {
    const values = new FormData(form);
    const run = await registry.find("forms", form.dataset.form);
    // A form nobody listed takes care of itself.
    if (!run) return;
    setMessage(t("app.saving"));
    await run(form, (name) => String(values.get(name) ?? ""), values);
  } catch (error) {
    setMessage(error.message, true);
    if (error.code === "warning_unacknowledged") emit("warning");
  } finally {
    form.dataset.submitting = "false";
  }
}

/** Buttons and forms work from here on; the first page comes with startPages(). */
export function startHandlers(areas, ownActions) {
  registry = areas;
  actions = ownActions;
  document.addEventListener("click", onClick);
  document.addEventListener("submit", onSubmit);
}

export function startPages() {
  started = true;
  addEventListener("popstate", onPopState);
  addEventListener("pageshow", async ({ persisted }) => { if (persisted && await isOutdated()) await showAddress(); });
  return showAddress();
}
