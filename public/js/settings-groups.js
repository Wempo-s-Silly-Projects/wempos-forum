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

// The account settings hub (v5.56, ORGANIZE #2). Settings used to be one
// collapsed <details> under the home feed stacking 14 panels; it is now its
// own view of the home page (/?settings), linked from the account menu, with
// the panels moved (never rebuilt) into labelled groups. 2026-12-16: the
// groups are tabs (a list on the left, one group showing at a time), and
// sign-in settings got their own group. Page-view only: nothing here stores
// or fetches anything. Text via textContent only.
import { t } from "./i18n.js";

export const SETTINGS_PATH = "/?settings";
// A link straight to one tab, e.g. /?settings=security.
export const settingsTabPath = (key        )         => `${SETTINGS_PATH}=${key}`;

const FALLBACK_GROUP = "account";

// Each panel is matched to its group by its heading's title key. A panel the
// map does not know (a future addition, or Accounts v2) lands in the account
// group, so the regroup can never drop a control. 2026-12-16 (later): split
// into smaller tabs (profile, two-factor & passkeys, fun stuff and moderation
// got their own). The five older keys still exist, so old
// /?settings=<key> links keep landing on a real tab.
export const SETTINGS_GROUPS = Object.freeze([
  Object.freeze({
    key: "profile",
    titleKey: "settingsGroups.profile",
    panelTitleKeys: Object.freeze(["profileEditor.title", "status.label", "profile.pictureTitle", "userFields.title", "tutorial.title"]),
  }),
  Object.freeze({
    key: "account",
    titleKey: "settingsGroups.account",
    panelTitleKeys: Object.freeze([
      "accountsV2.panelTitle", "hideProfile.title", "settings.dataTitle", "feed.deleteAccountTitle",
    ]),
  }),
  Object.freeze({
    key: "security",
    titleKey: "settingsGroups.security",
    panelTitleKeys: Object.freeze([
      "feed.changePasswordTitle", "recoveryEmail.title", "account.sessionsTitle", "apiKeys.title",
    ]),
  }),
  Object.freeze({
    key: "twofactor",
    titleKey: "settingsGroups.twofactor",
    panelTitleKeys: Object.freeze(["twofa.title", "security.passkeysTitle", "twofa.backupTitle"]),
  }),
  Object.freeze({
    key: "appearance",
    titleKey: "settingsGroups.appearance",
    panelTitleKeys: Object.freeze(["feed.appearanceTitle", "autoTranslate.title", "sidebarLinks.mine"]),
  }),
  Object.freeze({
    key: "fun",
    titleKey: "settingsGroups.fun",
    panelTitleKeys: Object.freeze(["fun.title", "communityEmoji.title"]),
  }),
  Object.freeze({
    key: "notifications",
    titleKey: "settingsGroups.notifications",
    panelTitleKeys: Object.freeze(["push.title", "notifPrefs.title", "newcomer.onboardSettingTitle"]),
  }),
  Object.freeze({
    key: "people",
    titleKey: "settingsGroups.people",
    panelTitleKeys: Object.freeze(["blocks.title", "follow.title", "feed.presenceTitle", "invite.title"]),
  }),
  Object.freeze({
    key: "moderation",
    titleKey: "settingsGroups.moderation",
    panelTitleKeys: Object.freeze(["modnotice.historyTitle"]),
  }),
]);

                                                         

                               
                         
                            
                                      
                             
 

const panelTitle = (panel            )         => panel.querySelector("h2")?.textContent ?? "";

export function settingsGroupFor(panel            )         {
  const title = panelTitle(panel);
  const group = SETTINGS_GROUPS.find((candidate) =>
    candidate.panelTitleKeys.some((key) => t(key) === title));
  return group?.key ?? FALLBACK_GROUP;
}

function createGroup(doc          , group                  )              {
  const section = doc.createElement("section");
  section.className = "settings-group";
  section.dataset.settingsGroup = group.key;
  const heading = doc.createElement("h2");
  heading.className = "settings-group-title";
  heading.id = "settings-group-" + group.key;
  heading.textContent = t(group.titleKey);
  section.setAttribute("role", "tabpanel");
  section.setAttribute("aria-labelledby", heading.id);
  section.append(heading);
  return section;
}

// Moves every panel (in its current order) into its group and puts the
// groups where the flat stack was. The panels keep their nodes, listeners and
// ids, so the jump list, the filter and each panel's own async fill still
// find them under `root`.
export function buildSettingsHub(doc          , root            , panels                       )                {
  const pairs = SETTINGS_GROUPS.map((group) => [group.key, createGroup(doc, group)]         );
  const groups = pairs.map(([, section]) => section);
  const byKey = new Map                     (pairs);
  for (const panel of panels) {
    byKey.get(settingsGroupFor(panel))?.append(panel);
    // L4 (v5.57 review): a panel's title reads one level below its group's
    // h2. It stays an H2 element (twofa.js, account-security.js and
    // panelTitle above look for "h2"); aria-level carries the outline.
    panel.querySelector("h2")?.setAttribute("aria-level", "3");
  }
  // A group nothing landed in (fun stuff when the fun module failed to load)
  // gets no tab, so there is never an empty tab to click.
  const filled = groups.filter((group) => group.querySelector("section.panel"));
  root.append(...filled);
  return filled;
}

// The panels in on-screen order (group by group), for the jump list and the
// filter.
export const groupedSettingsPanels = (groups                    )                =>
  groups.flatMap((group) => Array.from(group.children).filter((node)                      => node.matches("section.panel")));

const TAB_KEY_STEPS                                   = Object.freeze({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 });

function createTab(doc          , group             )                    {
  const tab = doc.createElement("button");
  tab.type = "button";
  tab.className = "settings-tab";
  tab.id = "settings-tab-" + group.dataset.settingsGroup;
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-controls", group.id);
  tab.textContent = group.querySelector(".settings-group-title")?.textContent ?? "";
  return tab;
}

// The tabs: a list beside the groups, one group showing at a time. Arrow
// keys, Home and End move between tabs and the choice follows focus.
// `showAll(true)` is for the settings filter: it lifts the one-at-a-time
// rule so matches from every tab show, and hides a group the filter emptied
// so no bare heading is left over a blank space. `onSelect(key)` runs when
// the member picks a tab (not for the opening one).
export function createSettingsTabs(
  doc          ,
  groups               ,
  { initial = null, onSelect = null }                                                                         = {},
)               {
  const keys = groups.map((group) => group.dataset.settingsGroup ?? "");
  for (const group of groups) group.id = "settings-pane-" + group.dataset.settingsGroup;
  const tabs = groups.map((group) => createTab(doc, group));
  const list = doc.createElement("div");
  list.className = "settings-tabs";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-orientation", "vertical");
  list.setAttribute("aria-label", t("settings.jumpLabel"));
  list.append(...tabs);
  const panes = doc.createElement("div");
  panes.className = "settings-panes";
  panes.append(...groups);
  const layout = doc.createElement("div");
  layout.className = "settings-layout";
  layout.append(list, panes);

  let active = initial !== null && keys.includes(initial) ? initial : keys[0];
  let showingAll = false;
  const sync = () => {
    groups.forEach((group, index) => {
      const selected = keys[index] === active;
      const tab = tabs[index];
      if (tab) {
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
      }
      const hasMatch = Array.from(group.querySelectorAll             ("section.panel")).some((panel) => !panel.hidden);
      group.hidden = showingAll ? !hasMatch : !selected;
    });
  };
  // On phones the tab list is one sideways-scrolling row; keep the open tab in
  // it. Only the row's scrollLeft moves (scrollIntoView would also jump the
  // page), and a tab already fully in view leaves the row where it is.
  const reveal = () => {
    if (!(list.scrollWidth > list.clientWidth) || !list.getBoundingClientRect) return;
    const row = list.getBoundingClientRect();
    const tab = tabs[active === undefined ? -1 : keys.indexOf(active)]?.getBoundingClientRect?.();
    if (!tab || (tab.left >= row.left && tab.right <= row.right)) return;
    list.scrollLeft += tab.left - row.left - (row.width - tab.width) / 2;
  };
  const select = (key        )       => {
    active = key;
    showingAll = false;
    onSelect?.(key);
    sync();
    reveal();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(keys[index] ?? ""));
    tab.addEventListener("keydown", (event) => {
      const last = tabs.length - 1;
      const step = TAB_KEY_STEPS[event.key];
      let next = -1;
      if (step) next = (index + step + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = last;
      if (next < 0) return;
      event.preventDefault();
      select(keys[next] ?? "");
      tabs[next]?.focus();
    });
  });
  sync();
  // The layout is not in the page yet, so measure after it is mounted.
  globalThis.requestAnimationFrame?.(reveal);
  return {
    layout,
    select,
    get active() { return active; },
    showAll(on         ) { showingAll = Boolean(on); sync(); },
  };
}

// A guest who opens /?settings: a sign-in prompt, like /mine and /bookmarks.
// v5.60: its title is the page's h1 (the route clears the shell's h1, and a
// signed-in member's hub opens at h1 too), so the outline does not start at h2.
export function createSettingsSignIn(doc          , signInHref        )                 {
  const wrapper = doc.createElement("div");
  wrapper.className = "settings-sign-in";
  const heading = doc.createElement("h1");
  heading.textContent = t("settings.title");
  const note = doc.createElement("p");
  note.className = "muted";
  note.textContent = t("settings.signIn");
  const link = doc.createElement("a");
  link.className = "button button-secondary";
  link.href = signInHref;
  link.textContent = t("common.signIn");
  wrapper.append(heading, note, link);
  return wrapper;
}

// The old entry point: where the collapsed settings used to sit under the
// home feed, one in-app link into the hub.
export function createSettingsLinkPanel(doc          )                       {
  const panel = doc.createElement("p");
  panel.className = "settings-home-link";
  const link = doc.createElement("a");
  link.setAttribute("href", SETTINGS_PATH);
  link.setAttribute("data-app-link", "");
  link.textContent = t("settings.title");
  panel.append(link);
  return panel;
}
