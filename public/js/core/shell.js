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

// The parts around the page: the footer's links and the strips on top.
import { safeLegalUrl } from "../shared/legal-url.js";
import { api } from "./api.js";
import { el, main } from "./dom.js";
import { t } from "./i18n.js";
import { moduleOptedIn, setting, sourceUrl } from "./site.js";
import { device } from "./storage.js";

const BETA_HOST = "beta.wempos-forum.com";
const DISMISSED_KEY = "wempo:banner-dismissed";
const OWNERS_LINKS = [["tos_url", "shell.terms"], ["privacy_policy_url", "shell.privacy"], ["faq_url", "shell.faq"]];
// The law wants these two on every page, so they aren't a setting.
const ALWAYS_LINKS = [["/copyright", "shell.copyright"], ["/take-it-down", "shell.takeItDown"]];
const LINK_ICONS = Object.freeze({ "shell.terms": "file-text", "shell.privacy": "shield", "shell.faq": "circle-help", "shell.copyright": "scale", "shell.takeItDown": "flag" });

const header = () => document.querySelector(".site-header");

/** The exact source of what's running (AGPL, section 13). The address in index.html is the fallback. */
export function paintSourceLink() {
  const url = safeLegalUrl(sourceUrl());
  if (url && !url.startsWith("/")) document.querySelector("a[data-source-link]")?.setAttribute("href", url);
}

/** The owner's one line on top of every page. */
export function paintNotice() {
  const text = setting("global_notice").trim();
  if (text) header().after(el("div", { class: "global-notice", role: "note", text }));
}

export function paintBetaStrip() {
  if (location.hostname !== BETA_HOST) return;
  document.body.prepend(el("div", { class: "beta-banner", role: "note" }, el("strong", { class: "beta-banner-text", text: t("app.betaBanner") })));
}

export function paintLegalLinks() {
  const links = [...OWNERS_LINKS.map(([key, label]) => [safeLegalUrl(setting(key)), label]), ...ALWAYS_LINKS].filter(([href]) => href);
  document.querySelector(".site-footer p").append(el("span", { class: "legal-links" }, links.map(([href, label]) => [
    " · ", el("a", { icon: LINK_ICONS[label], href, rel: href.startsWith("/") ? null : "noopener noreferrer", text: t(label) }),
  ])));
}

let banner = null;
/** The post in the banner, for the desk. */
export const bannerPostId = () => banner?.postId ?? null;

/** The staff button on a post: make it the banner, or take the banner down. */
export function paintBannerButton(button) {
  const isBanner = bannerPostId() === Number(button.dataset.postId);
  button.textContent = t(isBanner ? "banner.remove" : "banner.make");
  button.dataset.action = isBanner ? "banner-clear" : "banner-set";
}

/** The post staff put on top of every page (module "banner"). Closing it hides that one on this device. */
export async function loadBanner() {
  if (!moduleOptedIn("banner")) return;
  // A guest on a members-only forum is refused: no banner.
  banner = (await api("/api/banner").catch(() => null))?.banner ?? null;
  // A post can be on screen before this answer is in.
  document.querySelectorAll('[data-action="banner-set"], [data-action="banner-clear"]').forEach(paintBannerButton);
  document.querySelector(".site-banner")?.remove();
  const id = String(banner?.postId);
  if (!banner || device.get(DISMISSED_KEY) === id) return;
  const bar = el("aside", { class: "site-banner", "aria-label": t("banner.label") },
    el("p", { class: "site-banner-text", text: banner.excerpt }),
    el("a", { class: "site-banner-link", icon: "arrow-right", href: `/posts/${Number(banner.postId)}`, text: t("banner.readIt") }),
    el("button", {
      type: "button", class: "button button-quiet site-banner-dismiss", icon: "x", text: t("banner.dismiss"),
      on: { click: () => { device.set(DISMISSED_KEY, id); bar.remove(); } },
    }));
  (document.querySelector(".global-notice") ?? header()).after(bar);
}

/** Moves the focus without touching the address, which would draw the page again. */
export function startSkipLink() {
  document.querySelector("a.skip-link").addEventListener("click", (event) => {
    event.preventDefault();
    main().focus();
  });
}
