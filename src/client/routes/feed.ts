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

// v4.0 plan 4 Task 3: the feed concern — home/search/mine/category/bookmarks
// routes, the feed tabs, and the feed's pagination. Bodies moved verbatim
// out of app.js; the renderRoute and bare renderRoute calls inside moved
// bodies re-read the boot state through the bag (state.renderRoute). The
// composer family (builder, submits, gif/poll dialogs) lives in composer.js
// since the plan 7 follow-up; createComposer's consumers import it there.
import { siteSetting } from "../site-settings.ts";
import { addText, createForm, createInput } from "../forms.ts";
import { api } from "../api.ts";
import {
  addHeading,
  createPanel,
  element,
  mainContent,
  need,
  setMessage,
} from "../dom.ts";
import { state } from "../state.ts";
import { renderHomeAccess } from "./auth.ts";
import { renderTotpSettings } from "./twofa.ts";
import { renderAccountSecurity } from "../account-security.ts";
import { renderRecoveryEmailSettings } from "../recovery-email.ts";
import { createAccountsV2Panel } from "../accounts-v2.ts";
import { renderPasskeySettings } from "../passkeys.ts";
import { renderBlockedSettings } from "./blocks.ts";
import { renderFollowingSettings } from "../follows.ts";
import { createInstallPanel } from "../install-app.ts";
import { renderNotificationPrefs } from "../notification-prefs.ts";
import { createPushPanel } from "../push-settings.ts";
import { createFolderFilter, createFolderManage, decorateSavedCards, folderAdder, folderItemsPath, FOLDERS_PATH } from "../bookmark-folders.ts";
import { createComposer } from "./composer.ts";
// The §4b door-swap: the guests' sign-in prompts (mine/bookmarks gates) are
// the Accounts handoff — the join panel they used to point at is gone.
import { FORUM_SIGN_IN_PATH } from "../sso.ts";
import { appendPostList } from "../render.ts";
import type { RenderPost, RenderViewer } from "../render.ts";
import type { AppRoute } from "../state.ts";
import type { RouteModule } from "../route-modules.ts";
import type { BookmarkFolder as SavedFolder } from "../bookmark-folders.ts";
import type { AccountsV2Status } from "../accounts-v2.ts";
import { maskSpoilers } from "../markdown.ts";
import { appendHighlighted } from "../search-highlight.ts";
import { createSearchFilters, searchApiPath } from "../search-filters.ts";
import { BOARDS, BOARD_BY_SLUG, composerBoardChoices } from "../boards.ts";
import { createQuietBoardIdeas } from "../quiet-board.ts";
import { homepageInterests, homepageIntro } from "../home-intro.ts";
import { askFeaturedLink } from "../featured-link.ts";
import { loadWelcomeBanner } from "../welcome-banner.ts";
import { t } from "../i18n.ts";
import { createTextSizePicker } from "../text-size.ts";
import { createEasyReadingToggle, createFontPicker, createLineSpacingPicker, createLinkUnderlineToggle } from "../reading-comfort.ts";
import { createContrastPicker } from "../high-contrast.ts";
import { createTabUnreadToggle } from "../tab-unread.ts";
import { loadFunExtras } from "../fun-gate.ts";
import { loadRouteModule } from "../route-modules.ts";
import { createAppearanceReset } from "../appearance-reset.ts";
import { createAutoTranslatePanel } from "../auto-translate-pref.ts";
import { siteModuleOn } from "../site-modules.ts";
import { createDataExportPanel, downloadMyData } from "../data-export.ts";
import { renderHideProfileSettings } from "../hide-profile.ts";
import { renderAboutMeSettings } from "../user-fields.ts";
import { renderMyLinksSettings } from "../sidebar-links.ts";
import { renderApiKeysSettings } from "../api-keys.ts";
import { createCommunityEmojiPanel } from "../community-emoji.ts";
import { renderTutorialSettings } from "../tutorial.ts";
import { addSectionAnchors, createSettingsFilter } from "../settings-tools.ts";
import { renderModerationHistory } from "../mod-notices.ts";
import {
  buildSettingsHub,
  createSettingsLinkPanel,
  createSettingsSignIn,
  createSettingsTabs,
  groupedSettingsPanels,
  settingsTabPath,
} from "../settings-groups.ts";
import { createShowcaseGallery } from "../traditions.ts";
import { createOnboardingPanel, renderNewcomerCards } from "../newcomer.ts";
import { createInvitePanel } from "../invite.ts";
import { createFeedViews, effectiveFeedView, feedViewEmptyText, feedViewQuery, topMenuFor } from "../feed-views.ts";
import { numberSuggestionCards } from "../suggestion-rank.ts";
import { createBoardWatchPicker } from "../board-watch.ts";
import { createFeedEnd, reachedFeedEnd } from "../feed-end.ts";
import { createSavedSearch } from "../saved-search.ts";

// The saved list's API path for one page (the cursor is optional).
// A feed page as /api/posts and the saved lists return it.
interface FeedPage {
  readonly posts: RenderPost[];
  readonly nextBefore?: unknown;
}
interface SavedPage {
  readonly bookmarks: RenderPost[];
  readonly nextBefore?: unknown;
}
interface FolderPage {
  readonly folder: SavedFolder;
  readonly posts: RenderPost[];
  readonly nextBefore?: unknown;
}
interface SearchReply {
  readonly parent?: unknown;
  readonly body?: unknown;
  readonly threadId?: unknown;
}
interface SearchUser {
  readonly username: string;
  readonly bio?: string | null;
}
interface SearchResults {
  readonly replies?: SearchReply[];
  readonly users: SearchUser[];
  readonly posts: RenderPost[];
}
interface HomeData {
  readonly search: SearchResults;
  readonly feed: FeedPage;
}
interface FeedUser extends RenderViewer {
  readonly id?: number | string;
  readonly username: string;
  readonly role?: unknown;
  readonly accountsV2?: AccountsV2Status | null;
  readonly [field: string]: unknown;
}
interface FeedSession {
  readonly user: FeedUser | null;
}
interface FeedContext {
  readonly session: FeedSession;
  readonly setupRequired?: unknown;
  readonly setupConfigured?: unknown;
  readonly selfHosted?: unknown;
}
interface FeedRoute extends AppRoute {
  readonly view?: string;
  readonly query?: string;
  readonly board?: string;
  readonly folder?: string;
}
type FunPanel = (doc: Document, storage: Storage | null, options: { win: Window }) => Node;
type ProfileAppender = (container: HTMLElement) => void;
interface ProfileSettingsModule extends RouteModule {
  appendProfileSettings(container: HTMLElement, profile: unknown): void;
}

const savedListPath = (before?: string) => "/api/me/bookmarks" + (before ? "?before=" + encodeURIComponent(before) : "");

// Suggestions board (v2.4.1): the /suggestions route reuses the feed UI, so
// its composer tags root posts with board=suggestions (form dataset flag read
// by submitNewPost) and its empty state speaks the board's copy.
const SUGGESTIONS_BOARD = "suggestions";
const suggestionsEmptyText = () => t("feed.suggestionsEmpty");

function renderIntroduction() {
  const main = mainContent();
  const intro = element("section", "personal-intro");
  addHeading(intro, t("feed.introTitle"), 1);
  addText(document, intro, "p", homepageIntro(), "personal-intro-copy");
  const interests = element("ul", "personal-tags");
  for (const interest of homepageInterests()) interests.append(element("li", "", interest));
  intro.append(interests);
  const doodle = element("span", "intro-doodle", ":3");
  doodle.setAttribute("aria-hidden", "true");
  intro.append(doodle);
  main.append(intro);
}

function renderHomeContent(session: FeedSession, data: HomeData, route: FeedRoute) {
  const main = mainContent();
  if (session.user && route.name === "home") {
    // Newcomer cards (wave 2026-11-21-20): welcome for new accounts, then the
    // tips card; each dismissible, remembered in this browser only.
    const newcomerSlot = element("div", "newcomer-slot");
    main.append(newcomerSlot);
    renderNewcomerCards(document, newcomerSlot, session.user);
    // My posts (v2.5): a tab pair right above the composer (owner spec — NOT
    // a top-bar item, and home only: the search route shares this builder but
    // gets no tabs, per the review). Real routes so tabs are anchors —
    // internal navigation, shareable URLs, working back button. Categories
    // (v3.1) widened the pair: Recent activity, My posts, and every category.
    main.append(renderFeedTabs("all"));
    // The home composer picks its category from a select (members post in
    // every category; the staff-only Updates category appears for staff
    // alone — the server 403s everyone else regardless).
    main.append(createComposer("post-create", t("feed.composerLabel"), t("feed.postMessage"),
      null, null, null, composerBoardChoices(session.user)));
  }
  // Recent activity (v3.1): the homepage mixes every category, 10 posts at a
  // time (the server's no-board feed page size).
  addHeading(main, route.name === "search" ? t("feed.searchResults") : t("feed.recentActivity"), 2);
  if (route.name === "search") {
    addText(document, main, "p", t("feed.searchResultsFor", { query: route.query }), "muted");
    // Wave 5.36: date-range and sort chips (shareable via ?since=&sort=).
    main.append(createSearchFilters(document, route));
    renderSearchResults(main, data.search, route.query);
    return;
  }
  // Feed views (wave 33): Active / Newest / Unanswered chips under the heading.
  main.append(createFeedViews(document, "/", route.view, topMenuFor(document, Boolean(session.user), true)));
  appendPostList(main, data.feed.posts, document, session.user, feedViewEmptyText(route.view));
  if (!data.feed.nextBefore) return;
  const older = element("button", "button button-secondary", t("feed.loadOlderPosts"));
  older.type = "button";
  older.dataset.action = "load-more";
  older.dataset.before = String(data.feed.nextBefore);
  if (route.view) older.dataset.view = route.view;
  main.append(older);
}
function renderAccountSettings(
  session: FeedSession & { readonly user: FeedUser },
  createFunExtrasPanel: FunPanel | null = null,
  appendProfile: ProfileAppender | null = null,
) {
  const main = mainContent();
  // v5.56 hub: the settings are their own view (/?settings), no longer a
  // collapsed <details> under the home feed; the panels below are built
  // exactly as before, then moved into four groups (settings-groups.js).
  const account = document.createElement("div");
  account.className = "settings-hub";
  const title = addHeading(account, t("settings.title"), 1);
  // Appearance: the square-corners pref (v2.5) - a checkbox in the account
  // settings panel; stored client-side like the theme choice.
  const corners = document.createElement("label");
  corners.className = "corner-pref";
  const cornersBox = document.createElement("input");
  cornersBox.type = "checkbox";
  try { cornersBox.checked = window.localStorage.getItem("forum-corners") === "square"; } catch { /* storage blocked: keep the default */ }
  cornersBox.dataset.actionPref = "corners";
  corners.append(cornersBox, document.createTextNode(" " + t("feed.squareCorners")));
  cornersBox.addEventListener("change", () => {
    const square = cornersBox.checked;
    try { window.localStorage.setItem("forum-corners", square ? "square" : "round"); } catch { /* storage blocked: the pref stays session-only */ }
    document.documentElement.dataset.corners = square ? "square" : "round";
  });
  // Appearance panel (wave 2026-11-21-4; trim list #10): every display
  // choice in one panel, stored only in this browser: corners, text size,
  // then the reading-comfort controls (wave 5.27: line spacing, underlined
  // links, easy reading, high contrast).
  const appearance = createPanel(t("feed.appearanceTitle"), t("feed.appearanceNote"));
  let storage = null;
  try { storage = window.localStorage; } catch { /* storage blocked: storage stays null */ }
  appearance.append(corners, createTextSizePicker(document, storage));
  appearance.append(createLineSpacingPicker(document, storage));
  addText(document, appearance, "p", t("readingComfort.lineSpacingHelp"), "muted reading-comfort-help");
  appearance.append(createFontPicker(document, storage));
  addText(document, appearance, "p", t("readingComfort.fontHelp"), "muted reading-comfort-help");
  appearance.append(createLinkUnderlineToggle(document, storage));
  addText(document, appearance, "p", t("readingComfort.underlineLinksHelp"), "muted reading-comfort-help");
  appearance.append(createEasyReadingToggle(document, storage));
  addText(document, appearance, "p", t("readingComfort.easyReadingHelp"), "muted reading-comfort-help");
  appearance.append(createContrastPicker(document, storage, window));
  addText(document, appearance, "p", t("readingComfort.contrastHelp"), "muted reading-comfort-help");
  // Wave 5.7 F3: one button that puts every display choice back, last.
  appearance.append(createAppearanceReset(document, storage, appearance));
  account.append(appearance);
  // Auto-translate off switch (2026-12-20): only while AI translation exists.
  if (siteModuleOn("translate")) account.append(createAutoTranslatePanel(document, { storage }));
  // Fun extras (Batch M): opt-in effects, all off by default, this device only.
  // v5.84: fun/ is imported by the settings route (fun-gate.js), not at boot.
  if (createFunExtrasPanel) account.append(createFunExtrasPanel(document, storage, { win: window }));
  // Community emoji (2026-12-18): upload your own, an admin approves it.
  account.append(createCommunityEmojiPanel(document));
  // Notification preferences (v5.40.0): one checkbox per kind, saved on the
  // server (it skips muted kinds when notifications are created). The opt-in
  // unread count in the tab title (wave 5.3, this device only) rides along
  // at the top; quiet hours were removed on 2026-12-15 (owner's call).
  void renderNotificationPrefs(account, {
    extras: [createTabUnreadToggle(document, storage, () => state.unreadNotifications)],
  });
  // The forum as an app, with its own icon and window.
  account.append(createInstallPanel(document));
  // Phone notifications (Web Push): off until the member taps the switch.
  account.append(createPushPanel(document));
  // Welcome tips (v5.96.0 Part D): the first-week onboarding cards' switch,
  // kept in this browser's per-account dismiss map.
  account.append(createOnboardingPanel(document, session.user));

  // 2026-12-16: profile config (bio, socials, colours, status, picture) moved
  // here from your own profile page; appended first so it heads the Account
  // group.
  appendProfile?.(account);
  // Accounts v2 (2026-12-15): the upgrade form, or a done note once upgraded.
  if (session.user.accountsV2) account.append(createAccountsV2Panel(document, session.user.accountsV2));
  const passwordPanel = createPanel(t("feed.changePasswordTitle"), t("feed.changePasswordNote"));
  passwordPanel.append(createForm(document, "password", [
    createInput(document, {
      id: "current-password", name: "currentPassword", label: t("feed.currentPassword"),
      type: "password", autoComplete: "current-password", required: true, minLength: 12, maxLength: 128,
    }),
    createInput(document, {
      id: "new-password", name: "newPassword", label: t("feed.newPassword"),
      type: "password", autoComplete: "new-password", required: true,
      minLength: siteSetting("min_password_length"), maxLength: 128,
    }),
  ], t("feed.updatePassword")));
  account.append(passwordPanel);
  // Recovery email (2026-12-20, public/js/recovery-email.js): optional,
  // for password resets and security notices only.
  renderRecoveryEmailSettings(account);
  // Delete account control (v2.4.1 feature): lives in the signed-in account
  // settings area only (this renderer never runs for guests), confirming
  // through the shared confirm dialog whose copy spells out the blast radius —
  // including other people's replies inside the account's own threads — before
  // anything is sent. The confirm button is disabled while the request is
  // pending (see the confirm-ok handler).
  // Two-factor sign-in (v4.0.1): the section lives in routes/twofa.js — the
  // off branch stages an authenticator secret, the on branch takes a disable
  // code. No recovery exists, by the feature's own spec.
  renderTotpSettings(account, session);
  // Batch F: passkeys as an additional sign-in method (public/js/passkeys.js).
  renderPasskeySettings(account);
  // Wave 5.14: backup codes left (fills the 2FA backup panel) + signed-in
  // devices with "Sign out everywhere else" (public/js/account-security.js).
  renderAccountSecurity(account);
  // Blocks (v4.4): the blocked-members list + Unblock controls ride the
  // account settings area right after the two-factor section.
  void renderBlockedSettings(account, session);
  // Follows (v5.39.0): the member's own Following list with Unfollow.
  void renderFollowingSettings(account, session);
  // Invisible-mode toggle (day-2 misc): the roster honors presence.invisible
  // server-side; this is the member-facing seat. The read arm is the FLAG-LESS
  // heartbeat POST /api/presence (who-online.js already sends it) — its
  // response carries the stored invisible flag back, so the pair marks the
  // member's current choice straight from the server, never a localStorage
  // guess; a failed read just leaves both buttons unmarked. No roster wiring
  // rides here: an invisible member drops off the list on its next refresh.
  renderInvisibleToggle(account);
  // Hide my profile (D8): only while staff allow it (public/js/hide-profile.js).
  renderHideProfileSettings(account);
  // About me (D7, module user-fields): lands on the profile tab by its heading.
  renderAboutMeSettings(account).catch(() => {});
  // My links (custom menu links, G4): lands on the appearance tab by its heading.
  renderMyLinksSettings(account).catch(() => {});
  // API keys (G7, module user-api-keys): lands on the security tab by its heading.
  renderApiKeysSettings(account).catch(() => {});
  // Getting started (C14, module discourse-narrative-bot): lands on the profile tab by its heading.
  renderTutorialSettings(account).catch(() => {});
  // Moderation v4: the member's own cases, with appeals (mod-notices.js).
  renderModerationHistory(account);
  // Download my data (v4.23): explicit button; nothing is fetched until the
  // member presses it.
  account.append(createDataExportPanel(document));
  // Invite a friend (v5.34): the member's own /join?ref= link + Copy.
  account.append(createInvitePanel(document, window.location.origin, session.user.username));
  const deletePanel = createPanel(t("feed.deleteAccountTitle"), t("feed.deleteAccountNote"));
  const deleteButton = element("button", "button button-danger", t("feed.deleteAccount"));
  deleteButton.type = "button";
  deleteButton.dataset.action = "delete-account";
  deletePanel.append(deleteButton);
  account.append(deletePanel);
  // v4.23: every section is appended synchronously above, so the anchors
  // and the filter see the whole set right after the title. 2026-12-16: the
  // groups are tabs (settings-groups.js), which replaced the jump list. The
  // open tab rides in the address (/?settings=security) so a reload or a
  // link lands on it; typing in the filter shows matches from every tab, and
  // picking a tab clears the filter.
  const panels = (Array.from(account.children) as HTMLElement[]).filter((node) => node.matches("section.panel"));
  const groups = buildSettingsHub(document, account, panels);
  const grouped = groupedSettingsPanels(groups);
  addSectionAnchors(grouped);
  const filter = createSettingsFilter(document, grouped);
  const filterInput = need(filter.querySelector("input"), "settings filter input");
  const tabs = createSettingsTabs(document, groups, {
    initial: new URLSearchParams(window.location.search).get("settings"),
    onSelect: (key) => {
      if (filterInput.value) {
        filterInput.value = "";
        filterInput.dispatchEvent(new Event("input"));
      }
      window.history.replaceState(window.history.state, "", settingsTabPath(key));
    },
  });
  filterInput.addEventListener("input", () => tabs.showAll(filterInput.value.trim() !== ""));
  title.after(filter);
  account.append(tabs.layout);
  main.append(account);
}

// 2026-12-16: the profile panels need your profile and the profile module's
// glue; if either fails to load, the rest of the settings still render.
async function loadProfileSettings(username: string): Promise<ProfileAppender | null> {
  try {
    const [profile, profileModule] = await Promise.all([
      api(`/api/users/${encodeURIComponent(username)}`),
      loadRouteModule("profile") as Promise<ProfileSettingsModule>,
    ]);
    return (container) => profileModule.appendProfileSettings(container, profile);
  } catch {
    return null;
  }
}

// Account settings hub (v5.56): /?settings. Guests get a sign-in prompt,
// like /mine and /bookmarks.
async function renderSettingsRoute(context: FeedContext, version: number) {
  const main = mainContent();
  if (version !== state.renderVersion) return;
  if (!context.session.user) {
    main.append(createSettingsSignIn(document, FORUM_SIGN_IN_PATH));
    return;
  }
  // v5.84: the fun extras panel's module loads with this view (and installs
  // the easter eggs); offline, the rest of the settings still render.
  const profilePending = loadProfileSettings(context.session.user.username);
  const fun = await loadFunExtras().catch(() => null);
  const profileSettings = await profilePending;
  if (version !== state.renderVersion) return;
  renderAccountSettings({ user: context.session.user }, (fun?.createFunExtrasPanel ?? null) as FunPanel | null, profileSettings);
}

function renderHome(context: FeedContext, data: HomeData, route: FeedRoute) {
  const { session } = context;
  const main = mainContent();
  if (route.name === "home") {
    // Welcome banner (Discourse-parity D11): guests and new members only;
    // the server decides, the slot stays empty otherwise.
    const welcomeSlot = element("div", "welcome-slot");
    main.append(welcomeSlot);
    void loadWelcomeBanner({ doc: document, slot: welcomeSlot });
  }
  renderIntroduction();
  renderHomeAccess(session, {
    setupRequired: Boolean(context.setupRequired),
    setupConfigured: Boolean(context.setupConfigured),
    selfHosted: Boolean(context.selfHosted),
  });
  renderHomeContent(session, data, route);
  // v5.56: where the collapsed settings used to sit, one link into the hub.
  if (session.user) main.append(createSettingsLinkPanel(document));
}

// The invisible toggle's two buttons (visible / invisible), each carrying its
// own flag in dataset.invisible so ONE action handler serves both arms. The
// active button is marked aria-pressed + the shared highlight class; the mark
// comes from wherever the latest truth came from (the heartbeat's echo on
// visit, the write response after a click).
const presenceInvisibleMark = (choice: number, toggles: Iterable<HTMLElement>) => {
  for (const toggle of toggles) {
    toggle.setAttribute("aria-pressed",
      String(toggle.dataset.invisible === String(choice)));
  }
};

function renderInvisibleToggle(account: HTMLElement) {
  const panel = createPanel(t("feed.presenceTitle"), t("feed.presenceNote"));
  const toggles = element("div", "presence-toggle");
  const visibleButton = element("button", "button button-secondary presence-invisible-toggle",
    t("feed.presenceVisible"));
  visibleButton.type = "button";
  visibleButton.dataset.action = "presence-invisible";
  visibleButton.dataset.invisible = "0";
  const invisibleButton = element("button", "button button-secondary presence-invisible-toggle",
    t("feed.presenceInvisible"));
  invisibleButton.type = "button";
  invisibleButton.dataset.action = "presence-invisible";
  invisibleButton.dataset.invisible = "1";
  toggles.append(visibleButton, invisibleButton);
  panel.append(toggles);
  account.append(panel);
  // The read arm: the flag-less heartbeat carries the stored flag back. On
  // failure the pair stays unmarked — the click still works, nothing breaks.
  api<{ invisible?: unknown }>("/api/presence", { method: "POST", body: {} })
    .then((data) => presenceInvisibleMark(data.invisible ? 1 : 0,
      account.querySelectorAll<HTMLElement>(".presence-invisible-toggle")))
    .catch(() => {});
}
function renderSearchResults(container: HTMLElement, results: SearchResults, query = "") {
  // Deep reply results (v2.5): a Replies section under the Posts one.
  if (Array.isArray(results.replies)) {
    addHeading(container, t("feed.repliesTitle"), 2);
    if (!results.replies.length) {
      addText(document, container, "p", t("feed.noReplyMatches"), "empty-state");
    } else {
      const replyList = element("div", "reply-search-results");
      for (const reply of results.replies) {
        const miniCard = element("article", "reply-search-card");
        miniCard.append(element("a", "reply-search-thread",
          reply.parent ? t("feed.replyThreadByParent") : t("feed.replyThreadBySomeone")));
        const bodyBlock = element("p", "reply-search-body");
        // Mask first, then highlight: a search hit never reveals a spoiler.
        appendHighlighted(document, bodyBlock, maskSpoilers(reply.body), query);
        const link = element("a", "button button-quiet", t("feed.openThread"));
        link.href = "/posts/" + String(reply.threadId);
        link.setAttribute("data-app-link", "");
        miniCard.append(bodyBlock, link);
        replyList.append(miniCard);
      }
      container.append(replyList);
    }
  }
  const people = createPanel(t("feed.peopleTitle"));
  if (results.users.length) {
    const list = element("ul", "result-list");
    for (const user of results.users) {
      const item = element("li");
      const link = appendHighlighted(document, element("a", ""), user.username, query);
      link.href = `/users/${encodeURIComponent(user.username)}`;
      item.append(link);
      if (user.bio) addText(document, item, "p", user.bio, "muted");
      list.append(item);
    }
    people.append(list);
  } else {
    addText(document, people, "p", t("feed.noUserMatches"), "empty-state");
  }
  container.append(people);
  addHeading(container, t("feed.postsTitle"), 2);
  appendPostList(container, results.posts, document, state.currentUser);
}
const withView = (route: FeedRoute, view: string | null | undefined): FeedRoute => {
  const next: { -readonly [K in keyof FeedRoute]: FeedRoute[K] } = { ...route };
  delete next.view;
  return view ? { ...next, view } : next;
};
async function renderHomeRoute(givenRoute: FeedRoute, context: FeedContext, version: number) {
  // Top menu (G5): a bare "/" opens on default_homepage's view.
  const route = givenRoute.name === "home"
    ? withView(givenRoute, effectiveFeedView(givenRoute.view, topMenuFor(document, Boolean(context.session?.user), true)))
    : givenRoute;
  const data = (route.name === "search"
    ? { search: await api(searchApiPath(route)) }
    : { feed: await api("/api/posts" + (feedViewQuery(route.view) ? "?" + feedViewQuery(route.view) : "")) }) as unknown as HomeData;
  if (version !== state.renderVersion) return;
  renderHome(context, data, route);
}

// Suggestions board route (v2.4.1): the existing feed UI, pointed at
// /api/posts?board=suggestions — same post cards, same decorators, same
// pagination pattern, with the board's composer flag and empty-state copy.
// The general feed route is untouched; the server treats a missing board as
// 'general', so Home never changes shape.
// My posts (v2.5): the tab pair above the composer — anchors styled as tabs;
// the active tab is aria-selected (the owner's "right above the start a
// conversation box" placement, not a top-bar item).
function renderFeedTabs(active: string) {
  const tabs = element("div", "feed-tabs");
  // Categories (v3.1, tab style): the tab row above the composer is the
  // category navigation — Recent activity (every category mixed, 10 at a
  // time), then each category as its own route. `active` is the category
  // slug on category pages ("all" home, "mine" on /mine, where no tab is
  // lit); a slug match highlights that category's tab. Trim list #16: My
  // posts left this row; the header and phone bar link /mine already.
  const spec: (readonly [string, string, boolean, string])[] = [
    ["/", t("feed.recentActivity"), active === "all", ""],
    ...BOARDS.map((board) => ["/c/" + board.slug, board.label, active === board.slug, board.blurb] as const),
  ];
  for (const [href, label, isActive, blurb] of spec) {
    const tab = element("a", "feed-tab", label);
    tab.href = href;
    // Quiet boards: hovering a board tab says what the board is for.
    if (blurb) tab.title = blurb;
    tab.setAttribute("data-app-link", "");
    tab.setAttribute("aria-selected", isActive ? "true" : "false");
    tabs.append(tab);
  }
  return tabs;
}
async function renderMineRoute(context: FeedContext, version: number) {
  const main = mainContent();
  if (!context.session.user) {
    // A hand-typed /mine URL while signed out: a sign-in prompt, not an error.
    addHeading(main, t("feed.myPosts"), 2);
    addText(document, main, "p", t("feed.signInMine"), "muted");
    const signIn = element("a", "button button-secondary", t("common.signIn"));
    signIn.href = FORUM_SIGN_IN_PATH;
    main.append(signIn);
    return;
  }
  const data = { feed: await api<FeedPage>("/api/posts?mine=1") };
  if (version !== state.renderVersion) return;
  main.append(renderFeedTabs("mine"));
  main.append(createComposer("post-create", t("feed.composerLabel"), t("feed.postMessage")));
  addHeading(main, t("feed.myPosts"), 2);
  appendPostList(main, data.feed.posts, document, context.session.user);
  if (!data.feed.nextBefore || data.feed.posts.length !== 20) return;
  const older = element("button", "button button-secondary", t("feed.loadOlderPosts"));
  older.type = "button";
  older.dataset.action = "load-more";
  older.dataset.before = String(data.feed.nextBefore);
  older.dataset.mine = "1";
  main.append(older);
}
// Category routes (v3.1, tab style): /c/<slug> (plus the /suggestions alias).
// One renderer for every category — the tab pair with this category active, a
// composer locked to the category (signed-in only, and staff-only on
// Updates), and the board's feed. Suggestions keeps its score sort
// server-side and carries the resolved/declined chips + staff status
// controls through the post payloads.
async function renderCategoryRoute(route: FeedRoute, context: FeedContext, version: number) {
  const main = mainContent();
  const board = need(BOARD_BY_SLUG[route.board ?? ""] ?? null, "category");
  // api() returns the parsed body UNWRAPPED ({posts, nextBefore}), so the
  // route wraps it in the exact { feed: ... } shape renderHomeRoute builds —
  // the feed routes stay structurally identical, and the shared
  // data.feed.* reads below are correct.
  const viewQuery = feedViewQuery(route.view);
  const data = { feed: await api<FeedPage>("/api/posts?board=" + encodeURIComponent(board.slug) +
    (viewQuery ? "&" + viewQuery : "")) };
  if (version !== state.renderVersion) return;
  main.append(renderFeedTabs(board.slug));
  const user = context.session.user;
  const isStaff = Boolean(user && (user.role === "owner" || user.role === "admin"));
  if (user && (!board.staffOnly || isStaff)) {
    main.append(createComposer(
      "post-create",
      board.staffOnly ? t("feed.postSiteUpdate") : t("feed.startThreadIn", { board: board.label }),
      board.staffOnly ? t("feed.postUpdate") : t("feed.postMessage"),
      null, null, board.slug,
    ));
  }
  addHeading(main, board.label, 2);
  addText(document, main, "p", board.blurb, "muted");
  // Watch or mute this board (A18, module category-notification-levels).
  const watchPicker = createBoardWatchPicker(document, board.slug, Boolean(user));
  if (watchPicker) main.append(watchPicker);
  if (board.slug === "showcase") void renderShowcaseGallery();
  // Feed views (wave 33): not on Suggestions, which has its own order.
  if (board.slug !== SUGGESTIONS_BOARD) main.append(createFeedViews(document, "/c/" + board.slug, route.view, topMenuFor(document, Boolean(user), false)));
  appendPostList(main, data.feed.posts, document, user,
    board.slug === SUGGESTIONS_BOARD
      ? suggestionsEmptyText()
      : (feedViewEmptyText(route.view) || t("feed.categoryEmpty", { board: board.label })));
  // Quiet-board ideas: example openers while a board is still near-empty,
  // for members who can post there (default view only).
  if (user && !board.staffOnly && !route.view) {
    const ideas = createQuietBoardIdeas(document, board.slug, data.feed.posts.length);
    if (ideas) main.append(ideas);
  }
  // Suggestion rank (wave 34): each card shows its place in the vote order.
  if (board.slug === SUGGESTIONS_BOARD) numberSuggestionCards(document, main);
  if (!data.feed.nextBefore) return;
  const older = element("button", "button button-secondary", t("feed.loadOlderPosts"));
  older.type = "button";
  older.dataset.action = "load-more";
  older.dataset.before = String(data.feed.nextBefore);
  older.dataset.board = board.slug;
  if (route.view) older.dataset.view = route.view;
  main.append(older);
}

async function renderShowcaseGallery() {
  const main = mainContent();
  const panel = createPanel(t("traditions.galleryTitle"));
  panel.classList.add("showcase-gallery-panel");
  main.append(panel);
  const version = state.renderVersion;
  let data: { items?: unknown } | null | undefined;
  try {
    data = await api<{ items?: unknown }>("/api/traditions/showcase");
  } catch {
    if (version === state.renderVersion) panel.append(element("p", "empty-state", t("traditions.galleryLoadFailed")));
    return;
  }
  if (version !== state.renderVersion) return;
  panel.append(createShowcaseGallery(document, Array.isArray(data?.items) ? data.items : []));
}

// Bookmarks (C4): the private "Saved" page — the member's own saved list.
// Guests get a sign-in prompt (the API 401s the private list regardless).
function appendOlderSaved(nextBefore: unknown, folder?: unknown) {
  const main = mainContent();
  const older = element("button", "button button-secondary", t("feed.loadOlderSaved"));
  older.type = "button";
  older.dataset.action = "load-more-bookmarks";
  older.dataset.before = String(nextBefore);
  if (folder) older.dataset.folder = String(folder);
  main.append(older);
}
// v5.39.0 bookmark folders: the member's folders ride every /bookmarks render
// (a failed read just shows no folder controls); the page keeps them for the
// per-card controls on load-more pages.
let savedFolders: SavedFolder[] = [];
const loadSavedFolders = (): Promise<SavedFolder[]> => api<{ folders?: unknown }>(FOLDERS_PATH).then((data) => (Array.isArray(data?.folders) ? data.folders as SavedFolder[] : []), () => []);
function decorateSaved(folderId: number | string | null | undefined) {
  const main = mainContent();
  decorateSavedCards(main, document, {
    folders: savedFolders, activeFolderId: folderId || null,
    onAdd: folderAdder({ folders: savedFolders, setMessage }),
  });
}
// The folder chips row; "All saved" leads back to the whole list.
function createSavedFilterRow(folders: SavedFolder[], folderId: number | string | null | undefined) {
  const row = element("div", "saved-filters");
  row.append(createFolderFilter(document, folders, folderId));
  return row;
}
async function renderFolderRoute(route: FeedRoute, version: number) {
  const main = mainContent();
  const [data, folders] = await Promise.all([api<FolderPage>(folderItemsPath(route.folder)), loadSavedFolders()]);
  if (version !== state.renderVersion) return;
  savedFolders = folders;
  addHeading(main, data.folder.name, 2);
  addText(document, main, "p", t("feed.savedPrivate"), "muted");
  main.append(createSavedFilterRow(folders, route.folder));
  main.append(createFolderManage(document, data.folder));
  appendPostList(main, data.posts, document, state.currentUser, t("folders.empty"));
  decorateSaved(route.folder);
  if (data.nextBefore) appendOlderSaved(data.nextBefore, route.folder);
}
async function renderBookmarksRoute(route: FeedRoute | null | undefined, context: FeedContext, version: number) {
  const main = mainContent();
  if (!context.session.user) {
    addHeading(main, t("feed.savedTitle"), 2);
    addText(document, main, "p", t("feed.signInSaved"), "muted");
    const signIn = element("a", "button button-secondary", t("common.signIn"));
    signIn.href = FORUM_SIGN_IN_PATH;
    main.append(signIn);
    return;
  }
  if (route?.folder) {
    await renderFolderRoute(route, version);
    return;
  }
  const [data, folders] = await Promise.all([api<SavedPage>(savedListPath()), loadSavedFolders()]);
  if (version !== state.renderVersion) return;
  savedFolders = folders;
  addHeading(main, t("feed.savedTitle"), 2);
  // Privacy note: this list belongs to the signed-in account.
  addText(document, main, "p", t("feed.savedPrivate"), "muted");
  main.append(createSavedFilterRow(folders, null));
  // L2 wave: full-text search over the saved cards on the page (MiniSearch).
  if (data.bookmarks.length) main.append(createSavedSearch(document, main));
  appendPostList(main, data.bookmarks, document, context.session.user,
    t("feed.bookmarksEmpty"));
  decorateSaved(null);
  // Pagination (fix round 1): the composite (bookmarked_at, id) cursor.
  if (!data.nextBefore || data.bookmarks.length !== 20) return;
  appendOlderSaved(data.nextBefore);
}
async function loadMorePosts(button: HTMLButtonElement) {
  const main = mainContent();
  // Board-aware (v2.4.1): the suggestions route's button carries dataset.board
  // and adds the board param; the home button keeps the original URL shape.
  // The emitted cursor is board-native (score_id for suggestions), so pages
  // keep walking the same keyset they started on.
  const board = button.dataset.board;
  const mine = button.dataset.mine;
  const view = button.dataset.view;
  const viewQuery = feedViewQuery(view);
  const older = await api<FeedPage>("/api/posts?before=" + button.dataset.before +
    (board ? "&board=" + board : "") + (mine ? "&mine=" + mine : "") +
    (viewQuery ? "&" + viewQuery : ""));
  if (older.posts.length) appendPostList(main, older.posts, document, state.currentUser,
    board === SUGGESTIONS_BOARD ? suggestionsEmptyText() : undefined);
  if (board === SUGGESTIONS_BOARD) numberSuggestionCards(document, main);
  button.remove();
  // Wave 35: the final page closes the list with End of feed + Back to top.
  if (reachedFeedEnd(older, { olderPage: true })) main.append(createFeedEnd(document, main));
  if (older.posts.length !== 20 || !older.nextBefore) return;
  const next = element("button", "button button-secondary",
    board === SUGGESTIONS_BOARD ? t("feed.loadOlderSuggestions") : t("feed.loadOlderPosts"));
  next.type = "button";
  next.dataset.action = "load-more";
  next.dataset.before = String(older.nextBefore);
  if (board) next.dataset.board = board;
  if (mine) next.dataset.mine = mine;
  if (view) next.dataset.view = view;
  main.append(next);
}

// The registration seam: FORM_HANDLERS merges into submitForm's dispatch map;
// ACTIONS merges into handleButtonAction's dispatch map; the renderer functions
// ride renderRoute's table by name.

// Task 9: the card actions that ride every feed surface (reactions, the
// bookmark/subscribe toggles, suggestion status) moved here from app.js —
// the route re-render refetches fresh state, never trusting the echo.
async function submitReaction(button: HTMLButtonElement) {
  // Stateful toggle: an "active" button carries the viewer's own reaction, so
  // clicking it retracts (DELETE); otherwise it sets the value (PUT).
  if (button.dataset.state === "active") {
    await api("/api/posts/" + button.dataset.postId + "/reaction", { method: "DELETE" });
  } else {
    await api("/api/posts/" + button.dataset.postId + "/reaction", {
      method: "PUT",
      body: { value: button.dataset.value },
    });
  }
  await state.renderRoute?.(state.activeRoute);
}

export const ACTIONS = {
  "load-more": (button: HTMLButtonElement) => loadMorePosts(button),
  reaction: (button: HTMLButtonElement) => submitReaction(button),
  "toggle-bookmark": async (button: HTMLButtonElement) => {
    // Bookmarks (C4): both directions are idempotent server-side; the
    // route re-render refetches the payload's fresh state.
    const bookmarked = button.dataset.bookmarked === "1";
    await api("/api/posts/" + button.dataset.postId + "/bookmark", {
      method: bookmarked ? "DELETE" : "PUT",
    });
    await state.renderRoute?.(state.activeRoute);
    setMessage(bookmarked ? t("feed.bookmarkRemoved") : t("feed.bookmarkSaved"));
  },
  "toggle-subscribe": async (button: HTMLButtonElement) => {
    const subscribed = button.dataset.subscribed === "1";
    await api("/api/posts/" + button.dataset.postId + "/subscribe", {
      method: subscribed ? "DELETE" : "POST",
    });
    await state.renderRoute?.(state.activeRoute);
    setMessage(subscribed ? t("feed.unsubscribed") : t("feed.subscribed"));
  },
  // Mute a thread (v5.46.0): idempotent both ways server-side; the re-render
  // refetches viewerMuted rather than trusting the click.
  // Pin options (A4): unpin this post for me; re-render so the card drops
  // back into the feed's normal order.
  "pin-clear": async (button: HTMLButtonElement) => {
    await api("/api/threads/" + button.dataset.postId + "/pin-clear", { method: "POST" });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t("pinOptions.cleared"));
  },
  // Link posts (A11): one prompt; a blank answer removes the link.
  "featured-link-edit": async (button: HTMLButtonElement) => {
    const answer = askFeaturedLink(window, button.dataset.featuredLink || "");
    if (!answer) return;
    if ("error" in answer) return setMessage(answer.error, true);
    const path = "/api/posts/" + button.dataset.postId + "/featured-link";
    await api(path, "clear" in answer ? { method: "DELETE" } : { method: "PUT", body: { url: answer.url } });
    await state.renderRoute?.(state.activeRoute);
    setMessage("clear" in answer ? t("featuredLink.removed") : t("featuredLink.saved"));
  },
  "toggle-thread-mute": async (button: HTMLButtonElement) => {
    const muted = button.dataset.muted === "1";
    await api("/api/posts/" + button.dataset.postId + "/mute", {
      method: muted ? "DELETE" : "PUT",
    });
    await state.renderRoute?.(state.activeRoute);
    setMessage(muted ? t("feed.threadUnmuted") : t("feed.threadMuted"));
  },
  // Suggestion status (v3.1): staff flip resolved/declined/open; the
  // route re-render refetches the payload so the chip and buttons come
  // back from the server, never from the echo.
  "suggestion-status": async (button: HTMLButtonElement) => {
    await api("/api/posts/" + button.dataset.postId + "/suggestion-status", {
      method: "POST",
      body: { status: button.dataset.status },
    });
    await state.renderRoute?.(state.activeRoute);
    setMessage(button.dataset.status === "open"
      ? t("feed.suggestionReopened")
      : button.dataset.status === "declined"
        ? t("feed.suggestionDeclined")
        : t("feed.suggestionResolved"));
  },
  "presence-invisible": async (button: HTMLButtonElement) => {
    // One handler for both arms (dataset.invisible picks 0/1 as a boolean per
    // the chat.mjs contract); the response's stored flag, never the echo
    // click, marks the pair — every toggle on the page, in case two render.
    const data = await api<{ invisible?: unknown }>("/api/presence", {
      method: "POST",
      body: { invisible: button.dataset.invisible === "1" },
    });
    presenceInvisibleMark(data.invisible ? 1 : 0,
      document.querySelectorAll<HTMLElement>(".presence-invisible-toggle"));
  },
  "download-my-data": async (button: HTMLButtonElement) => {
    button.disabled = true;
    setMessage(t("settings.dataPreparing"));
    try {
      const { missingImages } = await downloadMyData({ api });
      setMessage(missingImages > 0
        ? t("data.imagesMissing", { count: missingImages })
        : t("data.zipReady"));
    } finally {
      button.disabled = false;
    }
  },
  "load-more-bookmarks": async (button: HTMLButtonElement) => {
  const main = mainContent();
    const folder = Number(button.dataset.folder) || null;
    if (folder) {
      const page = await api<FolderPage>(folderItemsPath(folder, button.dataset.before));
      appendPostList(main, page.posts, document, state.currentUser, t("folders.empty"));
      decorateSaved(folder);
      button.remove();
      if (page.nextBefore) appendOlderSaved(page.nextBefore, folder);
      return;
    }
    const older = await api<SavedPage>(savedListPath(button.dataset.before));
    appendPostList(main, older.bookmarks, document, state.currentUser,
      t("feed.bookmarksEmpty"));
    decorateSaved(null);
    button.remove();
    if (!older.nextBefore || older.bookmarks.length !== 20) return;
    appendOlderSaved(older.nextBefore);
  },
};

// The registration seam: ACTIONS merges into handleButtonAction's dispatch
// map (only the card actions; the composer family's entries live in
// composer.js); the renderer functions ride renderRoute's table by name.

export {
  renderHomeRoute,
  renderSettingsRoute,
  renderMineRoute,
  renderCategoryRoute,
  renderBookmarksRoute,
};
