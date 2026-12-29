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

// Light or dark. A choice made here wins; otherwise the device decides.
// theme-preload.js puts it on the page before the first paint.
import { emit, on } from "./bus.js";
import { t } from "./i18n.js";
import { icon } from "./icons.js";
import { device } from "./storage.js";

const KEY = "forum-theme";
const BROWSER_COLORS = Object.freeze({ light: "#f7efdc", dark: "#131b27" });

const deviceTheme = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
const chosenTheme = () => {
  const stored = device.get(KEY);
  return stored === "light" || stored === "dark" ? stored : deviceTheme();
};

function show(theme) {
  document.documentElement.dataset.theme = theme;
  // The phone's own bar around the page.
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = BROWSER_COLORS[theme];
  const toggle = document.querySelector("#theme-toggle");
  const label = t(theme === "dark" ? "theme.switchToLight" : "theme.switchToDark");
  toggle.setAttribute("aria-label", label);
  toggle.title = label;
  toggle.replaceChildren(icon(theme === "dark" ? "moon" : "sun"));
}

export function startTheme() {
  document.documentElement.dataset.corners = device.get("forum-corners") === "square" ? "square" : "round";
  show(chosenTheme());
  on("remote-theme", show);
  document.querySelector("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    show(next);
    // Back to what the device uses means following the device again.
    device.set(KEY, next === deviceTheme() ? "system" : next);
    emit("theme", next);
  });
}
