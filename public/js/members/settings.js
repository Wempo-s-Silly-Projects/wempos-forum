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

// Your settings: tabs down the side, one group of panels at a time, and a box
// that finds a setting in any of them. A group is a list of panels, each made
// by a function that answers one, nothing, or a promise of either.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { SIGN_IN_PATH } from "../core/nav.js";
import { deletePanel, exportPanel, upgradePanel } from "./account.js";
import { appearancePanel } from "./appearance.js";
import { installPanel } from "./install.js";
import { historyPanel } from "./mod-notices.js";
import { emojiPanel } from "./my-emoji.js";
import { linksPanel } from "./my-links.js";
import { newcomerCardsPanel, notificationPrefsPanel } from "./notify-settings.js";
import { ownershipPanel } from "./ownership.js";
import { passkeyPanel } from "./passkeys.js";
import { blocksPanel, followingPanel } from "./people.js";
import { hideProfilePanel, invitePanel, presencePanel } from "./privacy.js";
import { editorPanel, picturePanel, statusPanel } from "./profile-editor.js";
import { pushPanel } from "./push.js";
import { apiKeysPanel, devicesPanel, passwordPanel, recoveryPanel, showDevices } from "./security.js";
import { backupPanel, showCodesLeft, twoStepPanel } from "./two-step.js";
import { aboutMePanel } from "./user-fields.js";

/** A panel another area fills in. */
const place = (name) => {
  const box = el("div");
  emit("place", name, box);
  return box;
};

function profilePanels(user) {
  // Without your profile there's nothing to edit; the rest still works.
  const profile = api(`/api/users/${encodeURIComponent(user.username)}`).catch(() => null);
  const withProfile = (build) => async () => {
    const answer = await profile;
    return answer && build(answer);
  };
  return [withProfile(editorPanel), withProfile(statusPanel), withProfile(picturePanel)];
}

function groupsFor(user) {
  const devices = devicesPanel();
  const backups = user.totpEnabled ? backupPanel() : null;
  api("/api/me/security").then(({ otherSessions, totpEnabled, backupCodesLeft }) => {
    showDevices(devices, otherSessions);
    if (totpEnabled && backups) showCodesLeft(backups, backupCodesLeft);
  // Then there's just no count.
  }).catch(() => {});
  return {
    profile: [...profilePanels(user), aboutMePanel, () => place("tutorial")],
    account: [() => upgradePanel(user.accountsV2), hideProfilePanel, installPanel, pushPanel, exportPanel, deletePanel],
    security: [passwordPanel, recoveryPanel, () => devices, apiKeysPanel, () => ownershipPanel(user)],
    twofactor: [() => twoStepPanel(user.totpEnabled), () => backups, passkeyPanel],
    appearance: [appearancePanel, () => place("auto-translate-setting"), linksPanel],
    fun: [() => place("fun-switches"), emojiPanel],
    notifications: [notificationPrefsPanel, () => newcomerCardsPanel(user)],
    people: [blocksPanel, followingPanel, presencePanel, () => invitePanel(user.username)],
    moderation: [historyPanel],
  };
}

/** What a builder answers, now or as soon as it's there. */
function slot(build) {
  const answer = build();
  if (!(answer instanceof Promise)) return answer;
  const spot = el("div", { hidden: true });
  answer.then((node) => (node ? spot.replaceWith(node) : spot.remove()));
  return spot;
}

const panelsIn = (root) => [...root.querySelectorAll("section.panel")];

/** "Change password" -> "settings-change-password". Titles in other scripts go by their place. */
export function anchorFor(title, position, taken) {
  const words = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const base = `settings-${words || `section-${position}`}`;
  let id = base;
  for (let copy = 2; taken.has(id); copy += 1) id = `${base}-${copy}`;
  return id;
}

/** Every panel can be linked to, and its title is one level under the group's. */
function tidy(panes) {
  const panels = panelsIn(panes);
  const taken = new Set(panels.map(({ id }) => id));
  panels.forEach((panel, index) => {
    const title = panel.querySelector("h2");
    if (!title || title.hasAttribute("aria-level")) return;
    panel.id = anchorFor(title.textContent, index + 1, taken);
    taken.add(panel.id);
    title.setAttribute("aria-level", "3");
    title.tabIndex = -1;
  });
}

const STEPS = Object.freeze({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 });
/** Which tab a key goes to, or null. */
export function nextTab(key, index, count) {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return Object.hasOwn(STEPS, key) ? (index + STEPS[key] + count) % count : null;
}

// On a phone the tabs are one row that scrolls sideways. scrollIntoView would
// move the page as well.
function reveal(list, tab) {
  if (list.scrollWidth <= list.clientWidth) return;
  const [row, box] = [list.getBoundingClientRect(), tab.getBoundingClientRect()];
  if (box.left < row.left || box.right > row.right) list.scrollLeft += box.left - row.left - (row.width - box.width) / 2;
}

function makeTabs(groups, onSelect) {
  const keys = Object.keys(groups);
  const panes = keys.map((key) => el("section", {
    class: "settings-group", id: `settings-pane-${key}`, role: "tabpanel", "aria-labelledby": `settings-group-${key}`, data: { settingsGroup: key },
  }, el("h2", { class: "settings-group-title", id: `settings-group-${key}`, text: t(`settingsGroups.${key}`) }), groups[key].map(slot)));
  const tabs = keys.map((key) => el("button", {
    type: "button", class: "settings-tab", id: `settings-tab-${key}`, role: "tab", "aria-controls": `settings-pane-${key}`, text: t(`settingsGroups.${key}`),
  }));
  const list = el("div", { class: "settings-tabs", role: "tablist", "aria-orientation": "vertical", "aria-label": t("settings.jumpLabel") }, tabs);

  const asked = new URLSearchParams(location.search).get("settings");
  let open = Math.max(0, keys.indexOf(asked));
  let searching = false;
  const paint = () => panes.forEach((pane, index) => {
    tabs[index].setAttribute("aria-selected", String(index === open));
    tabs[index].tabIndex = index === open ? 0 : -1;
    pane.hidden = searching ? panelsIn(pane).every((panel) => panel.hidden) : index !== open;
  });
  const select = (index) => {
    open = index;
    history.replaceState(history.state, "", `/?settings=${keys[index]}`);
    onSelect();
    paint();
    reveal(list, tabs[index]);
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => select(index));
    tab.addEventListener("keydown", (event) => {
      const next = nextTab(event.key, index, tabs.length);
      if (next === null) return;
      event.preventDefault();
      select(next);
      tabs[next].focus();
    });
  });
  paint();
  return {
    list,
    panes: el("div", { class: "settings-panes" }, panes),
    showMatches: (on) => {
      searching = on;
      paint();
    },
    reveal: () => reveal(list, tabs[open]),
  };
}

function finder() {
  const input = el("input", { type: "search", id: "settings-filter-input", autocomplete: "off" });
  const empty = el("p", { class: "muted settings-filter-empty", hidden: true, text: t("settings.filterEmpty") });
  // Something that stops being hidden isn't read out, so it's said here too.
  const status = el("p", { class: "visually-hidden settings-filter-status", role: "status" });
  return {
    input,
    box: el("div", { class: "settings-filter" }, el("label", { for: input.id, text: t("settings.filterLabel") }), input, empty, status),
    run(panels) {
      const words = input.value.trim().toLocaleLowerCase();
      for (const panel of panels) panel.hidden = words !== "" && !panel.textContent.toLocaleLowerCase().includes(words);
      const none = panels.every((panel) => panel.hidden);
      empty.hidden = !none;
      status.textContent = none ? t("settings.filterEmpty") : "";
      return words !== "";
    },
  };
}

const signInFirst = () => el("div", { class: "settings-sign-in" },
  el("h1", { text: t("settings.title") }), el("p", { class: "muted", text: t("settings.signIn") }),
  el("a", { class: "button button-secondary", href: SIGN_IN_PATH, text: t("common.signIn") }));

function settingsPage({ main, user, signal }) {
  if (!user) {
    main.append(signInFirst());
    return;
  }
  const find = finder();
  const search = () => tabs.showMatches(find.run(panelsIn(tabs.panes)));
  const tabs = makeTabs(groupsFor(user), () => {
    if (!find.input.value) return;
    find.input.value = "";
    search();
  });
  const settle = () => {
    tidy(tabs.panes);
    if (find.input.value.trim()) search();
  };
  find.input.addEventListener("input", search);
  // Some panels come in later, or are filled by another area.
  const watcher = new MutationObserver(settle);
  watcher.observe(tabs.panes, { childList: true, subtree: true });
  signal.addEventListener("abort", () => watcher.disconnect());
  settle();
  main.append(el("div", { class: "settings-hub" },
    heading(t("settings.title")), find.box, el("div", { class: "settings-layout" }, tabs.list, tabs.panes)));
  tabs.reveal();
}

export const PAGES = { settings: settingsPage };
