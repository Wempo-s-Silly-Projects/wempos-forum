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

// What a member searched for lately, on this device only, under the empty
// search box. Guests' searches aren't kept.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { navigate } from "../core/router.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";
import { searchPageAddress } from "./search-address.js";

const PREFIX = "forum-recent-searches:";
const MOST = 8;
const MOST_CHARS = 100;

const keyFor = () => (state.user ? `${PREFIX}u${state.user.id}` : null);
const usable = (query) => typeof query === "string" && query.trim() !== "" && query.trim().length <= MOST_CHARS;

export function recentSearches() {
  const key = keyFor();
  try {
    const list = key && JSON.parse(device.get(key) ?? "[]");
    return Array.isArray(list) ? list.filter(usable).map((query) => query.trim()).slice(0, MOST) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(query) {
  const key = keyFor();
  if (!key || !usable(query)) return;
  const fresh = query.trim();
  const older = recentSearches().filter((item) => item.toLowerCase() !== fresh.toLowerCase());
  device.set(key, JSON.stringify([fresh, ...older].slice(0, MOST)));
}

export const forgetSearches = () => device.removeAll(PREFIX);

/** Hangs the list under the search box in the header. */
export function offerRecentSearches(input) {
  const list = el("div", { class: "recent-searches-list" });
  const hide = () => { box.hidden = true; };
  const clear = () => {
    device.remove(keyFor());
    hide();
    input.focus();
  };
  const box = el("div", { class: "recent-searches", role: "group", "aria-label": t("search.recentTitle"), hidden: true },
    el("span", { class: "recent-searches-title", text: t("search.recentTitle") }), list,
    el("button", { type: "button", class: "button button-quiet recent-searches-clear", icon: "trash", on: { click: clear }, text: t("search.recentClear") }));
  const search = (query) => {
    input.value = query;
    rememberSearch(query);
    hide();
    navigate(searchPageAddress(query));
  };
  const show = () => {
    const recent = input.value ? [] : recentSearches();
    list.replaceChildren(...recent.map((query) => el("button", { type: "button", class: "recent-search-chip", on: { click: () => search(query) }, text: query })));
    box.hidden = !recent.length;
  };
  // A click in the list must not take the keyboard out of the box first.
  box.addEventListener("mousedown", (event) => event.preventDefault());
  input.addEventListener("focus", show);
  input.addEventListener("input", show);
  input.addEventListener("keydown", ({ key }) => { if (key === "Escape") hide(); });
  const around = input.form.parentElement;
  around.append(box);
  around.addEventListener("focusout", ({ relatedTarget }) => { if (!around.contains(relatedTarget)) hide(); });
}
