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

<<<<<<< HEAD
import { loadCommunityEmoji, onCommunityEmojiChange, upgradeCommunityShortcodes } from "./community-emoji.js";
import { isServerOnlyPath, otherHostUrl } from "./admin-host.js";
import { api, fieldOf, setCsrfToken } from "./api.js";
import { holdFirstScreen } from "./first-screen.js";
import { i18nReady, t } from "./i18n.js";
import { createVersionProbe, reloadIfStaleBuild } from "./build-guard.js";
import { prepareRouteModule } from "./route-preparation.js";
import { addText } from "./forms.js";
import { renderBannedScreen } from "./banned.js";
import { boardLabel } from "./boards.js";
import { isPlainLeftClick, OPT_IN_PAGE_MODULES, routeModuleId, startRouter } from "./router.js";
import { buildNotFoundLinks } from "./not-found.js";
import { applyCornerPreference, initTheme } from "./theme.js";
// v4.0 plan 4 Task 1: the shell singletons + panel helpers live in dom.js.
import {
  addHeading,
  clearConfirmHandler,
  confirmDialog,
  confirmBlock,
  confirmDelete,
  createPanel,
  element,
  getConfirmHandler,
  mainContent,
  need,
  setMessage,
} from "./dom.js";
// v5.84 load order: every route module except the header chrome is
// imported on demand (route-modules.js) — when a route renders it or a click
// or submit needs one of its handlers — instead of all of them at boot.
import {
  ROUTE_OWNERS,
  lazyHandler,
  loadRouteModule,
  loadedRouteModule,
} from "./route-modules.js";
                                                      
                                                  
                                           
                                                         
import { showFactsPrompt } from "./member-facts.js";

// v4.0 plan 4 Task 2: the boot state lives in state.js (route modules read
// and write the same bag). renderRoute is hoisted, so it can be published
// here at module scope before any route module runs.
import { markSessionKnown, state } from "./state.js";
state.renderRoute = renderRoute;
// The §4b door-swap: the boot-level ?wt redemption (before the router
// mounts) and every Accounts URL ride the pure sso.js helpers.
import { FORUM_SIGN_IN_PATH, markSsoStarted, redeemReturnTicket, wempoAccountsSignInUrl } from "./sso.js";
// Invite links (v5.34): the /join landing and the one-time claim.
import { claimPendingInvite, createJoinPage, rememberInviteRef } from "./invite.js";
// The feed, composer, two-factor, post, profile, pages, appeals,
// notifications, desk, reports and blocks modules (v4.0 plan 4 Tasks 3-9,
// v4.0.1, v4.4) are loaded through route-modules.js since v5.84.
// Wave 5.14: "Sign out everywhere else" lives in account-security.js.
import { ACTIONS as accountSecurityActions } from "./account-security.js";
import { showAccountsV2Banner, submitAccountsV2Upgrade } from "./accounts-v2.js";
// Batch F: passkeys (settings section + the guest door button).
import { ACTIONS as passkeyActions, FORM_HANDLERS as passkeyFormHandlers } from "./passkeys.js";
import { FORM_HANDLERS as recoveryEmailFormHandlers } from "./recovery-email.js";
// v4.0 profile wall: its module owns the render + the post/pin registrations.
import {
  ACTIONS as wallActions,
  FORM_HANDLERS as wallFormHandlers,
} from "./wall.js";

// v4.0 plan 4 Task 9: the header chrome (mobile bar + site-section icons +
// logout) lives in routes/account-nav.js; it paints on every route, so it
// stays on the boot path.
import {
  ACTIONS as accountNavActions,
  renderAccountNavigation,
} from "./routes/account-nav.js";

// v5.39.0: member follows and bookmark folders.
import { createFollowActions } from "./follows.js";
import { createFolderActions } from "./bookmark-folders.js";
import { stopReadingProgress } from "./reading-progress.js";
import { applyTabUnread, normaliseTabCount, pageStorage } from "./tab-unread.js";
import "./tab-badge.js"; // subscribes the favicon badge to the bus
import { startVitals } from "./vitals.js";
import { EVENTS, bus } from "./event-bus.js";
import { createTabSync } from "./tab-sync.js";
import { updateBell } from "./notifications.js";
import { paintSourceLink } from "./source-link.js";
// Module-owned pages exist only while their module is on (site-modules-off meta).
import { siteModuleOn, siteModuleOptedIn } from "./site-modules.js";
import { userCardClick } from "./user-card.js";
import { guestMustSignIn, paintGlobalNotice, paintLegalLinks } from "./site-settings.js";
import { loadBanner } from "./banner.js";
import { paintBetaBanner } from "./beta-banner.js";
import { attachRecentSearches } from "./recent-searches.js";
import { wireSkipLink } from "./skip-link.js";
import { registerServiceWorker } from "./sw-register.js";
import { keepPushFresh, pushMember } from "./push-settings.js";
import { renderOfflineFallback, startOfflineSync, syncOfflineSession } from "./offline-app.js";
import { followLive, liveConnected, onLive } from "./live.js";
import { captureMoreFocus, restoreMoreFocus } from "./thread-actions.js";
// Batch J: route progress bar, after-render polish, global shortcuts,
// the hiding header on small screens and badge tooltips.
import { createRouteProgress } from "./route-progress.js";
import { enhanceRoute } from "./route-enhance.js";
import { initGlobalKeys } from "./global-keys.js";
import { initHeaderHeadroom } from "./header-headroom.js";
import { initTooltips } from "./tooltips.js";

const routeProgress = createRouteProgress();
// Batch M: opt-in fun extras (all off by default; public/js/fun/). v5.84:
// fun-gate.js imports fun/ only once a switch is on.
import { enhanceFunView, noteUnreadCount, startFunExtras } from "./fun-gate.js";
import { syncAutoTranslateFromSession } from "./auto-translate-pref.js";
import { startSharedPoll } from "./shared-poll.js";

// One /api/version answer per minute, shared by the route guard, the
// version tag and the stale-build timer (each ask is a Worker request).
                                                                               
const versionProbe = createVersionProbe({ api, held: document.documentElement.dataset.heldBuild })                                                 ;

                       
                              
                                      
                                                
                                
 
                       
                                
                          
                                                
                              
                                                                                   
                                   
                                    
 
                   
                               
                                    
                                         
 
                        
                            
                                  
                                
                               
 
// The render function each ROUTE_OWNERS module exports (route-modules.ts).
                                          
                                                
                                                 
                                               
                                                   
                                               
                                                      
                                                
                                                
                                                     
                                              
                                                
                                                
                                                 
                                              
                                                        
                                                   
                                               
                                              
                                                   
                                               
                                                  
                                                
                                                        
                                                    
                                                     
 
                                                                              
                                              
                                                                
                                                       
 
                                                                                                        
// Clicks only reach handleButtonAction through button[data-action], so the action is set.
                                                                                                                 
                                                       
                                                                                                          

// Once the owner account exists, setup can never be required again, so the
// tab keeps that answer instead of asking on every route change.
let finishedSetup                     = null;
function readSetupStatus()                       {
  if (finishedSetup) return Promise.resolve(finishedSetup);
  return api             ("/api/setup/status").then((setup) => {
    if (setup && setup.required === false) finishedSetup = setup;
    return setup;
  });
}

const servedBuild = ()         => document.querySelector                 ('meta[name="app-build"]')?.content || "";

async function prepareRouteContext(version         )                               {
  const [sessionReply, setup, staleBuild] = await Promise.all([
    api("/api/session"),
    readSetupStatus(),
    reloadIfStaleBuild({
      api: versionProbe,
      servedBuild: servedBuild(),
      reload: () => location.reload(),
    }),
  ]);
  if (version !== state.renderVersion || staleBuild) return null;
  let session = sessionReply           ;
  // The invite claim below is a mutating POST, so the session's CSRF token
  // is stored first (v5.37 L1: set after it, the first load back from
  // sign-up sent no X-CSRF-Token and the claim was refused).
  setCsrfToken(session.csrfToken);
  // Invite links (v5.34): a ref this tab kept from /join is claimed once,
  // right after sign-in; the welcome card then names the inviter.
  if (session.user) {
    const inviter = await claimPendingInvite(api);
    if (inviter) session = { ...session, user: { ...session.user, invitedBy: inviter } };
    if (version !== state.renderVersion) return null;
  }
  state.currentUser = session.user;
  // Offline copies + reply outbox belong to this member (wiped on a change).
  syncOfflineSession(session.user);
  if (pushFreshFor !== session.csrfToken) {
    pushFreshFor = session.csrfToken;
    const { user, csrfToken } = session;
    (user ? pushMember(user.id, csrfToken) : Promise.resolve(null)).then((who) => keepPushFresh(who)).catch(() => {});
  }
  // Auto-translate off switch: a member's account choice wins on this device.
  syncAutoTranslateFromSession(session.user);
  markSessionKnown();
  state.unreadNotifications = session.user ? normaliseTabCount(session.unreadNotifications) : 0;
  noteUnreadCount(state.unreadNotifications);
  renderAccountNavigation(session.user, session.unreadNotifications ?? 0);
  // Moderation v4: an unread warning or removal notice sits above the page.
  if (session.user && !state.modNoticesShown) {
    state.modNoticesShown = true;
    showModNotices();
  }
  // Accounts v2: a legacy account sees the countdown banner once per page load.
  if (session.user?.accountsV2 && !state.accountsV2BannerShown) {
    state.accountsV2BannerShown = true;
    showAccountsV2Banner(document, session.user.accountsV2);
  }
  // Member facts (0131): the quick check bar for anything still missing.
  if (session.user?.facts && !state.factsPromptShown) {
    state.factsPromptShown = true;
    showFactsPrompt(document, session.user.facts);
  }
  return {
    session,
    setupRequired: setup.required,
    setupLock: !setup.passwordSecurityConfigured ? "secrets" : setup.secretConfigured ? "open" : "code",
    selfHosted: setup.selfHosted === true,
  };
}

function setRouteTitle(route          ) {
  const pageNames                         = {
    home: t("app.siteName"),
    search: t("app.pageSearch"),
    settings: t("settings.title"),
    suggestions: t("app.pageSuggestions"),
    mine: t("app.pageMine"),
    leaderboard: t("app.pageLeaderboard"),
    rules: t("app.pageRules"),
    terms: t("shell.terms"),
    privacy: t("shell.privacy"),
    about: t("app.pageAbout"),
    users: t("app.pageUsers"),
    filter: t("app.pageFilter"),
    top: t("app.pageTop"),
    "published-page": t("app.pagePublished"),
    "mcp-setup": t("app.pageMcpSetup"),
    tags: t("app.pageTags"),
    tag: t("app.pageTag"),
    post: t("app.pagePost"),
    profile: t("app.pageProfile"),
    admin: t("app.pageAdmin"),
    appeals: t("app.pageAppeals"),
    notifications: t("app.pageNotifications"),
    bookmarks: t("app.pageBookmarks"),
    setup: t("app.pageSetup"),
    "not-found": t("app.pageNotFound"),
    join: t("join.title"),
    signin: t("common.signIn"),
    "full-search": t("modules.label.search"),
  };
  document.title = route.name === "home"
    ? t("app.siteName")
    : route.name === "category"
      // Categories (v3.1): the title carries the category's display name.
      ? t("app.titleWithPage", { page: route.board ? boardLabel(String(route.board)) : t("app.pageCategory") })
      : t("app.titleWithPage", { page: pageNames[route.name] || pageNames.home });
}

// Invite landing (v5.34): keep the ref for this tab, then either show the
// sign-up door (signed out) or claim it now and go home (signed in).
async function renderJoinRoute(route          , context              ) {
  const main = mainContent();
  rememberInviteRef(undefined, route.ref);
  if (context.session.user) {
    await claimPendingInvite(api);
    state.router?.navigate("/", { replace: true });
    return;
  }
  main.append(createJoinPage(document, FORUM_SIGN_IN_PATH));
}

function renderNotFoundRoute() {
  // v5.2 (owner order "not found should say 404"): a large 404 above the
  // heading. The numerals are universal, so no string key; aria-hidden keeps
  // the h1 ("Page not found") as what assistive tech announces.
  const main = mainContent();
  const code = document.createElement("p");
  code.className = "not-found-code";
  code.setAttribute("aria-hidden", "true");
  code.textContent = "404";
  main.append(code);
  addHeading(main, t("app.notFoundHeading"), 1);
  addText(document, main, "p", t("app.notFoundBody"), "muted");
  main.append(buildNotFoundLinks(document, t, location.pathname));
}

// Anonymous client exceptions are sent to the same-origin Worker. The
// server fingerprints the payload and retains only daily aggregates.
let clientErrorReportingInstalled = false;
function boundedClientErrorPayload(fields                                                               ) {
  const encoder = new TextEncoder();
  const stack = Array.from(fields.stack);
  let low = 0;
  let high = stack.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = JSON.stringify({ ...fields, stack: stack.slice(0, middle).join("") });
    if (encoder.encode(candidate).byteLength <= 4000) low = middle;
    else high = middle - 1;
  }
  return JSON.stringify({ ...fields, stack: stack.slice(0, low).join("") });
}

function reportClientError(kind        , error               , routeName                = null) {
  if (navigator.globalPrivacyControl === true || navigator.doNotTrack === "1") return;
  const route = routeName ?? state.activeRoute?.name;
  const safeRoute = typeof route === "string" && route !== "not-found" ? route : "home";
  const message = typeof error === "string" ? error :
    typeof error?.message === "string" ? error.message : "Unknown client exception"; // i18n-ignore -- error-report payload, never painted
  const payload = boundedClientErrorPayload({
    route: safeRoute,
    kind,
    message: message.slice(0, 500),
    stack: typeof error === "object" && typeof error?.stack === "string" ? error.stack.slice(0, 2000) : "",
    build: document.querySelector                 ('meta[name="app-build"]')?.content || "",
  });
  try {
    const body = new Blob([payload], { type: "application/json" });
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/client-errors", body)) return;
  } catch { /* fall through to the keepalive request */ }
  fetch("/api/client-errors", {
    method: "POST",
    body: payload,
    keepalive: true,
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
  }).catch(() => {});
}

function installClientErrorReporting() {
  if (clientErrorReportingInstalled) return;
  clientErrorReportingInstalled = true;
  window.addEventListener("error", (event) => {
    reportClientError("window-error", event.error || event.message || "Window error"); // i18n-ignore -- error-report payload
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportClientError("unhandled-rejection", event.reason);
  });
}

const pageModuleOn = (id        )          => (OPT_IN_PAGE_MODULES.includes(id) ? siteModuleOptedIn(id) : siteModuleOn(id));

async function renderRoute(route          )                {
  const main = mainContent();
  // The admin panel has its own host (2026-12-17): the desk opens there, and
  // the admin host sends every other page back to the forum.
  const elsewhere = otherHostUrl(route.name);
  if (elsewhere) {
    location.assign(elsewhere);
    return;
  }
  // An off module's page is the not-found page; its module never loads.
  const pageModule = routeModuleId(route.name);
  if (pageModule && !pageModuleOn(pageModule)) return renderRoute({ name: "not-found" });
  const version = ++state.renderVersion;
  // Reading progress (wave 5.26 F2): the bar and its listeners leave too.
  stopReadingProgress();
  state.activeRoute = route;
  main.classList.toggle("home-page", route.name === "home");
  // Profile themes (v2.5): main outlives routes — a member's accent class
  // must never tint another route (the review caught exactly that).
  main.classList.remove("profile-section");
  // Profile accent + banner (any hex, v3.0.2): both ride CSS custom
  // properties on main — main outlives routes, so a member's colors must
  // never tint another route (the review caught exactly that for classes).
  main.style.removeProperty("--profile-accent");
  main.style.removeProperty("--banner-color");
  // Custom profile CSS (v2.5): the tracked <link> lives in routes/profile.js
  // (applyProfileTheme removes it at the next profile render — the scoped
  // selectors are inert elsewhere); the scope class must be dropped here so
  // the class never tints a non-profile route (the review caught exactly
  // that for the accent).
  main.classList.remove("profile-theme-scope");
  // v5.84: a profile theme can only be applied once routes/profile.js has
  // loaded; before that there is nothing to clear.
  (loadedRouteModule("profile")                             )?.clearProfileTheme();
  // First screen: the server's painted posts stay until this render's own
  // content goes in (first-screen.ts), instead of a blank main meanwhile.
  if (!holdFirstScreen(main)) main.replaceChildren();
  setMessage();

  // A deploy can happen while this tab is open. Check its build stamp
  // before importing a lazy route module: otherwise WebKit can combine an
  // old module already in its module map with a newer route module and fail
  // named-export linking (for example, vendorIcon).
  const owner = (ROUTE_OWNERS                                    )[route.name] ?? null;
  const prepared = await prepareRouteModule({
    version,
    prepareContext: prepareRouteContext,
    loadModule: () => owner ? loadRouteModule(owner) : null,
  });
  if (!prepared) return;
  const { context, view } = prepared;
  // login_required (docs/site-settings.md): a guest only gets the sign-in pages.
  if (version === state.renderVersion && guestMustSignIn(route.name, context.session)) {
    state.router?.navigate("/signin", { replace: true });
    return;
  }
  if (version !== state.renderVersion) return;
  setRouteTitle(route);
  applyTabUnread(document, state.unreadNotifications, pageStorage());
  followLive(context.session.user, route.name);
  bus.emit(EVENTS.unread, "notifications", state.unreadNotifications);

  // `view` is the route's own module (route-modules.js ROUTE_OWNERS); only
  // the render function its ROUTE_OWNERS entry names is called.
  const {
    renderSetupRoute, renderSignInRoute, renderHomeRoute, renderSettingsRoute, renderMineRoute, renderLeaderboardRoute,
    renderRulesRoute, renderLegalRoute, renderTakeItDownRoute, renderKidRoute, renderAboutRoute, renderUsersRoute, renderFilterRoute, renderTopRoute, renderPublishedPageRoute, renderMcpSetupRoute, renderTagsRoute, renderTagRoute, renderCategoryRoute, renderPostRoute,
    renderProfileRoute, renderAdminRoute, renderNotificationsRoute, renderBookmarksRoute,
    renderFullSearchRoute,
  } = (view ?? {})              ;
  const renderers                                = {
    setup: () => renderSetupRoute(context),
    signin: () => renderSignInRoute(context),
    home: () => renderHomeRoute(route, context, version),
    search: () => renderHomeRoute(route, context, version),
    settings: () => renderSettingsRoute(context, version),
    mine: () => renderMineRoute(context, version),
    leaderboard: () => renderLeaderboardRoute(context, version),
    rules: () => renderRulesRoute(context, version),
    terms: () => renderLegalRoute("terms", version),
    privacy: () => renderLegalRoute("privacy", version),
    copyright: () => renderLegalRoute("copyright", version),
    "take-it-down": () => renderTakeItDownRoute(version),
    "kids-consent": () => renderKidRoute("kids-consent", version),
    "kids-setup": () => renderKidRoute("kids-setup", version),
    "kids-parent": () => renderKidRoute("kids-parent", version),
    "kids-review": () => renderKidRoute("kids-review", version),
    about: () => renderAboutRoute(context, version),
    users: () => renderUsersRoute(route, context, version),
    filter: () => renderFilterRoute(route, context, version),
    top: () => renderTopRoute(route, context, version),
    "published-page": () => renderPublishedPageRoute(route, version),
    "mcp-setup": () => renderMcpSetupRoute(version),
    tags: () => renderTagsRoute(context, version),
    tag: () => renderTagRoute(route, context, version),
    category: () => renderCategoryRoute(route, context, version),
    post: () => renderPostRoute(route, context, version),
    profile: () => renderProfileRoute(route, context, version),
    admin: () => renderAdminRoute(route, context, version),
    notifications: () => renderNotificationsRoute(context, version),
    bookmarks: () => renderBookmarksRoute(route, context, version),
    "full-search": () => renderFullSearchRoute(route, context, version),
    "not-found": () => renderNotFoundRoute(),
    join: () => renderJoinRoute(route, context),
  };
  const renderPage = renderers[route.name] || renderNotFoundRoute;
  try {
    await renderPage();
  } catch (caught) {
    const error = caught                                           ;
    // A post that no longer exists (deleted, or a stale link/history entry)
    // is a 404 page, not an error bar (wave 5.6 F1).
    // An unknown tag (v5.44) is the same 404 page.
    if ((route.name !== "post" && route.name !== "tag") || error?.status !== 404 || version !== state.renderVersion) throw caught;
    main.replaceChildren();
    renderNotFoundRoute();
  }
  if (version === state.renderVersion) void enhanceRoute(main);
  if (version === state.renderVersion) void enhanceFunView(main);
}

function readForm(form                 ) {
  return new FormData(form);
}

async function submitForm(form                 ) {
  const values = readForm(form);
  const type = form.dataset.form ?? "";
  const text = (name        ) => String(values.get(name) ?? "");

  const handlers                          = {
    ...wallFormHandlers,
    ...passkeyFormHandlers,
    ...recoveryEmailFormHandlers,
    "accounts-v2-upgrade": (form                 , formText                          ) => submitAccountsV2Upgrade(form, formText, {
      rerender: () => state.renderRoute?.(state.activeRoute),
      setMessage,
    }),
  };
  // v5.84: the route modules' submits (auth setup, composer create/reply,
  // post edit, profile, site search, appeals, desk, report, two-factor) are
  // found through route-modules.js FORM_OWNERS, loading the module if needed.
  const handler = handlers[type] ?? await lazyHandler("form", type);
  // Forms this layer does not own (the chat lobby's) handle their own submit;
  // painting Saving… for them left it stuck on the status bar (wave 5.6 F3).
  if (!handler) return;
  setMessage(t("app.saving"));
  // Route-module handlers take (form, text, values); entries still owned in
  // app.js are zero-arg closures that ignore the arguments — call uniformly.
  await (handler               )(form, text, values);
}

function handleInternalNavigation(event            ) {
  if (!isPlainLeftClick(event)) return false;
  const anchor = (event.target           ).closest("a");
  if (!anchor || anchor.origin !== location.origin || !anchor.pathname.startsWith("/") ||
      anchor.hash || anchor.hasAttribute("download") || isServerOnlyPath(anchor.pathname)) return false;
  event.preventDefault();
  state.router?.navigate(anchor.pathname + anchor.search);
  return true;
}

async function handleButtonAction(button              ) {
  // v5.84: the route modules' actions (feed cards, composer, post, profile,
  // pages, notifications, desk, report dialog, unblock, two-factor) are found
  // through route-modules.js ACTION_OWNERS below, loading the module if needed.
  const handlers                          = {
    // Profile wall actions (v4.0).
    ...wallActions,
    // The header's sign-out lives in routes/account-nav.js.
    ...accountNavActions,
    // Follows and bookmark folders (v5.39.0).
    ...createFollowActions({ setMessage }),
    ...createFolderActions({ setMessage, prompt: (text, value) => window.prompt(text, value), confirm: (text) => window.confirm(text) }),
    ...passkeyActions,
    // Signed-in devices (wave 5.14) live in account-security.js.
    ...accountSecurityActions,
    "confirm-block": async () => {
      const handler = getConfirmHandler();
      if (!handler || !confirmBlock) return;
      // Disabled while pending: a double confirm can't fire the destructive
      // request twice while it is in flight. A REQUEST FAILURE keeps the
      // handler armed (the dialog stays open, the error bar carries the
      // message) so the user can retry the same confirm without closing the
      // dialog first; success clears it via the handler itself.
      confirmBlock.disabled = true
      try {
        await handler();
        clearConfirmHandler();
      } finally {
        confirmBlock.disabled = false
      }
    },
    "confirm-delete": async () => {
      const handler = getConfirmHandler();
      if (!handler || !confirmDelete) return;
      // Disabled while pending: a double confirm can't fire the destructive
      // request twice while it is in flight. A REQUEST FAILURE keeps the
      // handler armed (the dialog stays open, the error bar carries the
      // message) so the user can retry the same confirm without closing the
      // dialog first; success clears it via the handler itself.
      confirmDelete.disabled = true
      try {
        await handler();
        clearConfirmHandler();
      } finally {
        confirmDelete.disabled = false
      }
    },
    "confirm-cancel": () => {
      clearConfirmHandler();
      confirmDialog?.close();
    },
  };
  const handler = handlers[button.dataset.action] ?? await lazyHandler("action", button.dataset.action);
  // Pass the button: handlers written as (button) => {} MUST get it — calling
  // them bare crashes with "reading 'dataset' of undefined" (the live
  // resolve-profile-report/css-desk breakage).
  if (handler) await (handler                 )(button);
}

async function handleClick(event            ) {
  // User cards (D5, opt-in): a post's author name/avatar opens a card instead.
  if (userCardClick(event, { doc: document, viewer: state.currentUser })) return;
  if (handleInternalNavigation(event)) return;
  const button = (event.target           ).closest              ("button[data-action]");
  if (!button) return;
  // L5 (v5.57 review): an action inside the thread's More menu re-renders the
  // page; More reopens and focus returns to the control afterwards.
  const moreFocus = captureMoreFocus(button);
  try {
    await handleButtonAction(button);
  } catch (caught) {
    const error = caught                        ;
    setMessage(error.message, true);
  } finally {
    restoreMoreFocus(document, moreFocus);
  }
}
document.addEventListener("click", handleClick);
// v5.40.0: "Skip to content" moves focus to <main> without a URL change.
wireSkipLink(document);
// The attachment lightbox wires its own close/step listeners on first open
// (lightbox.js, wave 21); Escape is native to <dialog>.
// Composer file inputs: folder/picker selections are folded into the form's
// chosen list at change time (cap + size messages surface on the status bar).
document.addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  // v5.84: a composer input exists only once routes/composer.js has painted
  // it, so this import resolves from the module map at once.
  if (input.dataset.composerInput === "images") {
    loadRouteModule("composer").then((module) => (module                  ).handleComposerFileSelection(input))
      .catch((error) => setMessage(error.message, true));
  } else if (input.dataset.composerInput === "gif-marketplace") {
    loadRouteModule("composer").then((module) => (module                  ).uploadCommunityGif(input))
      .catch((error) => setMessage(error.message, true));
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  
  if (!(form instanceof HTMLFormElement)) return;
  
  event.preventDefault();
  
  if (form.dataset.submitting == "true") return;

  form.dataset.submitting = "true";
  try {
    await submitForm(form);
  } catch (caught) {
    const error = caught                                        ;
    setMessage(error.message, true);
    // A blocked post because of an unread warning: show the warning.
    if (error && error.code === "warning_unacknowledged") showModNotices();
  } finally {
    form.dataset.submitting = "false";
  }
=======
// Where the forum starts in the browser.
import { keepBuild, watchBuild } from "./core/build.js";
import { on } from "./core/bus.js";
import { ACTIONS as questionActions } from "./core/dialogs.js";
import { forgetCustomEmoji, loadCustomEmoji, onCustomEmoji, upgradeEmoji } from "./core/emoji.js";
import { i18nReady } from "./core/i18n.js";
import { forgetInvite } from "./core/invite.js";
import { startKeys } from "./core/keys.js";
import { onLive, startLive } from "./core/live.js";
import { setUnread, signOut, startNav } from "./core/nav.js";
import { createRegistry } from "./core/pages.js";
import { startHidingHeader } from "./core/polish.js";
import { forgetPolls } from "./core/poll.js";
import { navigate, showStartFailure, startHandlers, startPages } from "./core/router.js";
import { loadBanner, paintBetaStrip, paintLegalLinks, paintNotice, paintSourceLink, startSkipLink } from "./core/shell.js";
import { state } from "./core/state.js";
import { startIconBadge, startTabSync } from "./core/tabs.js";
import { reportError, startVitals, watchErrors } from "./core/telemetry.js";
import { startTheme } from "./core/theme.js";
import { startTooltips } from "./core/tooltips.js";
import desk from "./desk/index.js";
import fun from "./fun/index.js";
import members from "./members/index.js";
import offline from "./offline/index.js";
import online from "./online/index.js";
import read from "./read/index.js";
import text from "./text/index.js";
import write from "./write/index.js";

const areas = createRegistry([read, write, members, desk, online, fun, text, offline], {
  onHookError(hook, error) {
    console.error(`${hook}:`, error);
    reportError("unhandled-rejection", error);
  },
>>>>>>> origin/claude/project-thread-d14gsv
});

// Drafts, read marks, picks: they leave with the member. How the device looks stays.
async function forgetMember() {
  for (const forget of [forgetPolls, forgetCustomEmoji, forgetInvite]) forget();
  await areas.tell("onSignOut");
}

// Nice to have: the forum works without them.
const quietly = (work) => work.catch((error) => console.warn("Skipped:", error));

function followUnread() {
  const show = (count) => { if (state.user && count !== state.unread) setUnread(count); };
  on("remote-unread", (source, count) => { if (source === "notifications") show(count); });
  onLive("unread", ({ count }) => show(count));
  // Signed out in another tab: this one has nothing left to show.
  on("remote-signout", () => location.reload());
}

async function start() {
  paintSourceLink();
  paintNotice();
  startSkipLink();
  await i18nReady();
  paintBetaStrip();
  paintLegalLinks();
  startHandlers(areas, { ...questionActions, logout: () => signOut(forgetMember) });
  startTheme();
  startIconBadge();
  startTabSync();
  startLive();
  startNav();
  followUnread();
  quietly(loadBanner());
  quietly(watchBuild());
  quietly(keepBuild());
  areas.tell("onStart");
  onCustomEmoji(() => upgradeEmoji(document));
  loadCustomEmoji();
  startPages();
  quietly(startVitals());
  startKeys({ navigate });
  startHidingHeader();
  startTooltips();
}

watchErrors();
start().catch(showStartFailure);
