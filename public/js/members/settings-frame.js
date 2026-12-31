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

// The frame of the settings page: its title, the box that finds a setting, and
// the tabs. Shared with the server, which paints it before the app is up
// (api/first-screen.js); the settings themselves need the app.
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";

/** The tabs, in their order. */
export const GROUPS = Object.freeze(["profile", "account", "security", "twofactor", "appearance", "fun", "notifications", "people", "moderation"]);
const ICONS = Object.freeze({
  profile: "person", account: "database", security: "key-round", twofactor: "shield-check", appearance: "palette", fun: "sparkles", notifications: "bell", people: "users", moderation: "gavel",
});
/** The place of the tab an address asks for (/?settings=fun), or the first. */
export const openGroup = (search) => Math.max(0, GROUPS.indexOf(new URLSearchParams(search).get("settings")));

export const groupTitle = (key) => el("h2", { class: "settings-group-title", id: `settings-group-${key}`, icon: ICONS[key], text: t(`settingsGroups.${key}`) });
export const tabButton = (key) => el("button", {
  type: "button", class: "settings-tab", id: `settings-tab-${key}`, role: "tab", "aria-controls": `settings-pane-${key}`, icon: ICONS[key], text: t(`settingsGroups.${key}`),
});
export const tabRow = (tabs) => el("div", { class: "settings-tabs", role: "tablist", "aria-orientation": "vertical", "aria-label": t("settings.jumpLabel") }, tabs);

const FILTER_ID = "settings-filter-input";
export const filterInput = () => el("input", { type: "search", id: FILTER_ID, autocomplete: "off" });
export const filterBox = (input, ...status) => el("div", { class: "settings-filter" }, el("label", { for: FILTER_ID, text: t("settings.filterLabel") }), input, ...status);
export const hub = (filter, tabs, panes) => el("div", { class: "settings-hub" },
  heading({ icon: "settings", text: t("settings.title") }), filter, el("div", { class: "settings-layout" }, tabs, panes));

export const signInFirst = () => el("div", { class: "settings-sign-in" },
  el("h1", { icon: "settings", text: t("settings.title") }), el("p", { class: "muted", text: t("settings.signIn") }),
  el("a", { class: "button button-secondary", icon: "log-in", href: "/signin", text: t("common.signIn") }));
