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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Wave 5.56 (ORGANIZE #2, feature freeze): the account settings hub. Settings
// used to be a collapsed <details> under the home feed with no nav entry; it
// is now its own view at /?settings (the home page that already hosted it),
// reached from the account menu, with its 13 panels split into 4 groups.
// Nothing new is stored and no panel's controls change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";

const accountActions = new FakeNode("div");
globalThis.document = {
  ...makeFakeDocument(),
  querySelector: (selector) => (selector === "#account-actions" ? accountActions : new FakeNode("div")),
  querySelectorAll: () => [],
};
globalThis.location = { origin: "https://wempos-forum.com", pathname: "/", search: "" };
globalThis.window = { location: globalThis.location };

const { routeForPath } = await import("../public/js/router.js");
const {
  SETTINGS_PATH, SETTINGS_GROUPS, settingsGroupFor, settingsTabPath, buildSettingsHub,
  createSettingsTabs, createSettingsSignIn, createSettingsLinkPanel, groupedSettingsPanels,
} = await import("../public/js/settings-groups.js");
const { renderAccountNavigation } = await import("../public/js/routes/account-nav.js");

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const doc = makeFakeDocument();

// The 20 panels in the order renderAccountSettings builds them (backup codes
// only render while two-factor is on, Accounts v2 only before the upgrade).
// Without a loaded locale t() returns the key, so each heading reads as its
// title key.
const PANEL_TITLES = [
  "feed.appearanceTitle", "fun.title", "notifPrefs.title",
  "newcomer.onboardSettingTitle", "profileEditor.title", "status.label", "profile.pictureTitle",
  "accountsV2.panelTitle",
  "feed.changePasswordTitle", "twofa.title", "security.passkeysTitle", "twofa.backupTitle",
  "account.sessionsTitle", "blocks.title", "follow.title", "feed.presenceTitle",
  "modnotice.historyTitle", "settings.dataTitle", "invite.title", "feed.deleteAccountTitle",
];

// 2026-12-16 (later): smaller tabs, profile first; moderation history got
// its own tab. The five older keys (account, security, appearance,
// notifications, people) are still tabs, so old links keep working.
const EXPECTED_GROUPS = {
  "settingsGroups.profile": ["profileEditor.title", "status.label", "profile.pictureTitle"],
  "settingsGroups.account": ["accountsV2.panelTitle", "settings.dataTitle", "feed.deleteAccountTitle"],
  "settingsGroups.security": ["feed.changePasswordTitle", "account.sessionsTitle"],
  "settingsGroups.twofactor": ["twofa.title", "security.passkeysTitle", "twofa.backupTitle"],
  "settingsGroups.appearance": ["feed.appearanceTitle"],
  "settingsGroups.fun": ["fun.title"],
  "settingsGroups.notifications": ["notifPrefs.title", "newcomer.onboardSettingTitle"],
  "settingsGroups.people": ["blocks.title", "follow.title", "feed.presenceTitle", "invite.title"],
  "settingsGroups.moderation": ["modnotice.historyTitle"],
};
const KEYS = SETTINGS_GROUPS.map((group) => group.key);
const N = KEYS.length;
const onlyAt = (index, on, off) => KEYS.map((_, i) => (i === index ? on : off));

const makePanel = (title) => {
  const panel = new FakeNode("section");
  panel.className = "panel";
  const heading = new FakeNode("h2");
  heading.textContent = title;
  panel.append(heading);
  return panel;
};

const hubFixture = (titles = PANEL_TITLES) => {
  const root = new FakeNode("div");
  const panels = titles.map(makePanel);
  root.append(...panels);
  const groups = buildSettingsHub(doc, root, panels);
  return { root, panels, groups };
};

const groupHeadingText = (group) => group.querySelector("h2.settings-group-title").textContent;
const panelTitlesIn = (group) =>
  Array.from(group.querySelectorAll("section.panel")).map((panel) => panel.querySelector("h2").textContent);

test("/?settings is the settings view on the home page; a search or plain / keeps its route", () => {
  assert.equal(SETTINGS_PATH, "/?settings");
  const url = new URL(SETTINGS_PATH, "https://x.test");
  assert.deepEqual(routeForPath(url.pathname, url.search), { name: "settings" });
  assert.equal(routeForPath("/", "?q=cats&settings").name, "search");
  assert.deepEqual(routeForPath("/", ""), { name: "home" });
});

test("the 20 settings panels land in 9 labelled groups, in a fixed order", () => {
  const { root, groups } = hubFixture();
  assert.equal(groups.length, 9);
  assert.deepEqual(KEYS, ["profile", "account", "security", "twofactor", "appearance", "fun", "notifications", "people", "moderation"]);
  assert.deepEqual(SETTINGS_GROUPS.map((group) => group.titleKey), Object.keys(EXPECTED_GROUPS));
  assert.deepEqual(Array.from(root.children), groups, "the groups replace the flat panel stack");
  for (const group of groups) {
    assert.equal(group.tagName, "SECTION");
    assert.match(group.className, /\bsettings-group\b/);
    const heading = group.querySelector("h2.settings-group-title");
    assert.ok(heading.id, "the group heading carries an id");
    assert.equal(group.getAttribute("role"), "tabpanel");
    assert.equal(group.getAttribute("aria-labelledby"), heading.id, "the group is named by its heading");
    assert.deepEqual(panelTitlesIn(group), EXPECTED_GROUPS[groupHeadingText(group)]);
  }
  const placed = groups.flatMap(panelTitlesIn);
  assert.equal(placed.length, 20);
  assert.deepEqual([...placed].sort(), [...PANEL_TITLES].sort(), "every panel placed exactly once");
});

test("a panel the map does not know still lands in the account group (nothing is lost)", () => {
  const { groups } = hubFixture([...PANEL_TITLES, "some.newPanel"]);
  assert.equal(panelTitlesIn(groups[KEYS.indexOf("account")]).at(-1), "some.newPanel");
  assert.equal(settingsGroupFor(makePanel("some.newPanel")), "account");
  assert.equal(settingsGroupFor(makePanel("blocks.title")), "people");
});

const tabsFixture = (options) => {
  const { root, panels, groups } = hubFixture();
  const picked = [];
  const tabs = createSettingsTabs(doc, groups, { onSelect: (key) => picked.push(key), ...options });
  root.append(tabs.layout);
  const buttons = Array.from(tabs.layout.querySelectorAll("button"));
  return { root, panels, groups, tabs, buttons, picked };
};
const hiddenGroups = (groups) => groups.map((group) => group.hidden);
const selectedTabs = (buttons) => buttons.map((button) => button.getAttribute("aria-selected"));

test("tabs: one tab per group, and only the open tab's group shows", () => {
  const { groups, tabs, buttons, picked } = tabsFixture();
  const list = tabs.layout.querySelector(".settings-tabs");
  assert.equal(list.getAttribute("role"), "tablist");
  assert.equal(list.getAttribute("aria-label"), "settings.jumpLabel");
  assert.deepEqual(buttons.map((button) => button.textContent), Object.keys(EXPECTED_GROUPS));
  buttons.forEach((button, index) => {
    assert.equal(button.getAttribute("role"), "tab");
    assert.equal(button.getAttribute("aria-controls"), groups[index].id);
    assert.ok(groups[index].id, "the group carries the id its tab points at");
  });
  assert.equal(tabs.active, "profile", "opens on the first tab");
  assert.deepEqual(hiddenGroups(groups), onlyAt(0, false, true));
  assert.deepEqual(selectedTabs(buttons), onlyAt(0, "true", "false"));
  assert.deepEqual(buttons.map((button) => button.tabIndex), onlyAt(0, 0, -1), "one tab stop");
  assert.deepEqual(picked, [], "the opening tab is not a pick");
  buttons[2].dispatch("click");
  assert.equal(tabs.active, "security");
  assert.deepEqual(hiddenGroups(groups), onlyAt(2, false, true));
  assert.deepEqual(selectedTabs(buttons), onlyAt(2, "true", "false"));
  assert.deepEqual(picked, ["security"]);
});

test("tabs: a tab named in the address opens first; an unknown name falls back to the first", () => {
  assert.equal(settingsTabPath("security"), "/?settings=security");
  const url = new URL(settingsTabPath("security"), "https://x.test");
  assert.deepEqual(routeForPath(url.pathname, url.search), { name: "settings" });
  const { groups, tabs } = tabsFixture({ initial: "people" });
  assert.equal(tabs.active, "people");
  assert.deepEqual(hiddenGroups(groups), onlyAt(KEYS.indexOf("people"), false, true));
  // Every key the old 5-tab page used still opens its own tab.
  for (const old of ["account", "security", "appearance", "notifications", "people"]) {
    assert.equal(tabsFixture({ initial: old }).tabs.active, old, old);
  }
  assert.equal(tabsFixture({ initial: "moderation" }).tabs.active, "moderation");
  assert.equal(tabsFixture({ initial: "nope" }).tabs.active, "profile");
  assert.equal(tabsFixture({ initial: "" }).tabs.active, "profile");
});

test("tabs: arrow keys, Home and End move between tabs, wrapping, and focus follows", () => {
  const { tabs, buttons } = tabsFixture();
  const press = (index, key) => {
    let prevented = false;
    buttons[index].dispatch("keydown", { key, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(press(0, "ArrowDown"), true);
  assert.equal(tabs.active, "account");
  assert.equal(buttons[1].ownerFocused, true);
  press(1, "ArrowUp");
  press(0, "ArrowUp");
  assert.equal(tabs.active, "moderation", "up from the first tab wraps to the last");
  press(N - 1, "ArrowRight");
  assert.equal(tabs.active, "profile", "and forward from the last wraps to the first");
  press(0, "End");
  assert.equal(tabs.active, "moderation");
  press(N - 1, "Home");
  assert.equal(tabs.active, "profile");
  assert.equal(press(0, "a"), false, "other keys are left alone");
  assert.equal(tabs.active, "profile");
});

test("tabs: while the filter is in use every group with a match shows; picking a tab ends that", () => {
  const { panels, groups, tabs, buttons } = tabsFixture();
  for (const panel of panels) panel.hidden = !["blocks.title", "twofa.title"].includes(panel.querySelector("h2").textContent);
  tabs.showAll(true);
  assert.deepEqual(hiddenGroups(groups), KEYS.map((key) => !["twofactor", "people"].includes(key)));
  for (const panel of panels) panel.hidden = false;
  buttons[2].dispatch("click");
  assert.deepEqual(hiddenGroups(groups), onlyAt(2, false, true));
  tabs.showAll(true);
  tabs.showAll(false);
  assert.deepEqual(hiddenGroups(groups), onlyAt(2, false, true), "back to the open tab");
});

test("an empty group gets no tab (fun stuff when the fun module did not load)", () => {
  const { groups } = hubFixture(PANEL_TITLES.filter((title) => title !== "fun.title"));
  assert.equal(groups.length, 8);
  assert.ok(!groups.some((group) => group.dataset.settingsGroup === "fun"));
});

test("member: every settings panel sits in a group that a tab opens", () => {
  const { root, panels, groups, buttons } = tabsFixture();
  assert.deepEqual(groupedSettingsPanels(groups).map((panel) => panel.querySelector("h2").textContent),
    Object.values(EXPECTED_GROUPS).flat(), "panels follow the tab order");
  for (const title of PANEL_TITLES) {
    const panel = panels.find((candidate) => candidate.querySelector("h2").textContent === title);
    assert.ok(root.contains(panel), `${title} stays in the hub`);
    const group = panel.closest("section.settings-group");
    assert.ok(buttons.some((button) => button.getAttribute("aria-controls") === group.id), `${title} has a tab`);
  }
});

test("guest: the settings view is a sign-in prompt with no groups and no panels", () => {
  const prompt = createSettingsSignIn(doc, "https://accounts.example/sign-in");
  assert.equal(prompt.querySelector("section.settings-group"), null);
  assert.equal(prompt.querySelector("section.panel"), null);
  // v5.60: the prompt's title is the page h1 (was h2; heading-order fix).
  assert.equal(prompt.querySelector("h1").textContent, "settings.title");
  assert.equal(prompt.querySelector("p").textContent, "settings.signIn");
  const link = prompt.querySelector("a");
  assert.equal(link.textContent, "common.signIn");
  assert.equal(link.href, "https://accounts.example/sign-in");
});

test("old entry point: the home page's settings spot now links into the hub", () => {
  const panel = createSettingsLinkPanel(doc);
  const link = panel.querySelector("a");
  assert.equal(link.getAttribute("href"), SETTINGS_PATH);
  assert.ok(link.hasAttribute("data-app-link"), "an in-app link (no full reload)");
  assert.equal(link.textContent, "settings.title");
  const url = new URL(link.getAttribute("href"), "https://x.test");
  assert.notEqual(routeForPath(url.pathname, url.search).name, "not-found");
});

const navLinks = () => Array.from(accountActions.querySelectorAll("a"))
  .map((link) => [link.getAttribute("aria-label"), link.href]);

test("account menu: members get Settings and My posts links; guests get neither", () => {
  renderAccountNavigation({ username: "alice", role: "member" }, 0);
  const member = navLinks();
  assert.ok(member.some(([label, href]) => label === "settings.title" && href === SETTINGS_PATH), "Settings link");
  assert.ok(member.some(([label, href]) => label === "feed.myPosts" && href === "/mine"), "My posts link");
  const labels = member.map(([label]) => label);
  assert.ok(labels.indexOf("nav.savedPosts") < labels.indexOf("feed.myPosts"), "after Saved posts");
  assert.ok(labels.indexOf("feed.myPosts") < labels.indexOf("settings.title"), "My posts, then Settings");
  renderAccountNavigation(null, 0);
  const guest = navLinks().map(([label]) => label);
  assert.ok(!guest.includes("settings.title"));
  assert.ok(!guest.includes("feed.myPosts"));
});

test("the hub is wired: route renderer, page title, home link, grouped settings", () => {
  const app = read("public/js/app.js");
  assert.match(app, /settings: \(\) => renderSettingsRoute\(context, version\)/);
  assert.match(app, /settings: t\("settings\.title"\)/);
  const feed = read("public/js/routes/feed.js");
  assert.match(feed, /async function renderSettingsRoute\(context\s*, version\s*\)/);
  assert.match(feed, /createSettingsSignIn\(document, FORUM_SIGN_IN_PATH\)/);
  assert.match(feed, /buildSettingsHub\(document, account, panels\)/);
  assert.match(feed, /createSettingsTabs\(document, groups, \{/);
  assert.match(feed, /replaceState\(window\.history\.state, "", settingsTabPath\(key\)\)/);
  assert.match(feed, /if \(session\.user\) main\.append\(createSettingsLinkPanel\(document\)\)/);
  assert.doesNotMatch(feed, /if \(session\.user\) renderAccountSettings\(session\)/,
    "home no longer stacks the settings under the feed");
});

test("the grouping is page-view only: no storage, no api()", () => {
  assert.doesNotMatch(read("public/js/settings-groups.js"), /localStorage|sessionStorage|api\(/);
});

test("profile config lives in Settings > Account, and your own profile page links there", () => {
  const profile = read("public/js/routes/profile.js");
  const route = profile.slice(profile.indexOf("async function renderProfileRoute"),
    profile.indexOf("function appendProfileSettings"));
  assert.doesNotMatch(route, /renderProfileEditor\(|createStatusForm\(|dataset\.form = "avatar"/,
    "the profile page no longer draws the editor, status or picture forms");
  assert.match(route, /main\.append\(createEditProfileLink\(document\)\)/);
  assert.match(profile, /export \{ appendProfileSettings, renderProfileRoute \};/);
  assert.doesNotMatch(profile, /renderRoute\(\{ name: "profile", username: state\.currentUser\.username \}\)/,
    "saving keeps you on the page you saved from");
  const feed = read("public/js/routes/feed.js");
  assert.match(feed, /profileModule\.appendProfileSettings\(container, profile\)/);
  assert.match(feed, /appendProfile\?\.\(account\);\n\s+\/\/ Accounts v2/);
  for (const key of ["profileEditor.title", "status.label", "profile.pictureTitle"]) {
    assert.equal(settingsGroupFor(makePanel(key)), "profile", key);
  }
});

// Phones show the tabs as one scrolling row. The open tab has to be scrolled
// into that row (sideways only — the page itself must not jump), both for a
// deep link like /?settings=moderation and when a tab is picked.
const fakeRowGeometry = (tabs, buttons) => {
  const list = tabs.layout.querySelector(".settings-tabs");
  list.clientWidth = 300;
  list.scrollWidth = buttons.length * 120;
  // Like a browser, scrollLeft clamps to the row's scrollable range.
  let scrolled = 0;
  Object.defineProperty(list, "scrollLeft", {
    get: () => scrolled,
    set: (value) => { scrolled = Math.min(Math.max(value, 0), list.scrollWidth - list.clientWidth); },
  });
  list.getBoundingClientRect = () => ({ left: 0, right: 300, width: 300 });
  buttons.forEach((button, index) => {
    button.getBoundingClientRect = () => {
      const left = index * 120 - list.scrollLeft;
      return { left, right: left + 100, width: 100 };
    };
  });
  return list;
};

test("tabs: on a phone's scrolling row the open tab is scrolled into view", () => {
  const queued = [];
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => queued.push(callback);
  try {
    const { tabs, buttons } = tabsFixture({ initial: "moderation" });
    const list = fakeRowGeometry(tabs, buttons);
    queued.forEach((callback) => callback());
    const last = buttons.length - 1;
    const open = buttons[last].getBoundingClientRect();
    assert.ok(open.left >= 0 && open.right <= 300, "the deep-linked tab is in view after mount");
    buttons[0].dispatch("click");
    const first = buttons[0].getBoundingClientRect();
    assert.ok(first.left >= 0 && first.right <= 300, "a picked tab is brought into view");
    const before = list.scrollLeft;
    buttons[1].dispatch("click");
    assert.equal(list.scrollLeft, before, "a tab already in view does not move the row");
  } finally {
    globalThis.requestAnimationFrame = original;
  }
});
