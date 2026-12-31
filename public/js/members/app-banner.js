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

// The bar that tells people on a phone about the app. It's there only once the
// owner has put in where that phone's app is (settings android_app_url and
// ios_app_url), and closing it keeps it closed on this device.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { icon, iconButton } from "../core/icons.js";
import { onAdminHost, setting } from "../core/site.js";
import { device } from "../core/storage.js";
import { safeLegalUrl } from "../shared/legal-url.js";
import { isApple, isInstalled } from "./install.js";

const CLOSED_KEY = "wempo:app-banner-closed";

/** Where this device gets the app, or "" when there's none for it. */
export function appLink(browser, { android, ios }) {
  if (isApple(browser)) return safeLegalUrl(ios);
  return /Android/.test(browser.userAgent) ? safeLegalUrl(android) : "";
}

export function showAppBanner() {
  const href = appLink(navigator, { android: setting("android_app_url"), ios: setting("ios_app_url") });
  if (!href || onAdminHost() || isInstalled() || device.get(CLOSED_KEY)) return;
  const bar = el("aside", { class: "app-banner", "aria-labelledby": "app-banner-text" },
    icon("smartphone"),
    el("p", { id: "app-banner-text", class: "app-banner-text", text: t("appBanner.text") }),
    el("a", { class: "button button-primary", href, rel: href.startsWith("/") ? null : "noopener noreferrer" }, icon("download"), t("appBanner.get")),
    iconButton("x", { label: t("banner.dismiss"), on: { click: close } }));

  function close() {
    device.set(CLOSED_KEY, "1");
    bar.remove();
  }
  document.querySelector(".site-footer").after(bar);
}
