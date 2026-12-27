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

// Where else somebody can be found. The server checks every handle again
// (SOCIAL_PLATFORMS in api/core/shapers.js; a test compares the two lists).
import { el } from "../core/dom.js";
import { tn } from "../core/i18n.js";
import { hasPlainLinks } from "../text/plain-links.js";

// key, name, what a handle looks like, and the address around it. Without an
// address the handle stays plain text. In the order of the form and the profile.
const site = (key, name, pattern, before, after = "") => Object.freeze({
  key, name, pattern, url: before && ((handle) => before + encodeURIComponent(handle) + after),
});

export const SOCIALS = Object.freeze([
  site("youtube", "YouTube", /^[A-Za-z0-9._-]{1,60}$/, "https://www.youtube.com/@"),
  site("x", "X", /^[A-Za-z0-9_]{1,15}$/, "https://x.com/"),
  site("reddit", "Reddit", /^[A-Za-z0-9_-]{3,20}$/, "https://www.reddit.com/user/"),
  site("github", "GitHub", /^[A-Za-z0-9-]{1,39}$/, "https://github.com/"),
  site("discord", "Discord", /^[A-Za-z0-9._#-]{2,64}$/),
  site("gitlab", "GitLab", /^[A-Za-z0-9_.]{1,30}$/, "https://gitlab.com/"),
  site("instagram", "Instagram", /^[A-Za-z0-9_.]{1,30}$/, "https://www.instagram.com/"),
  site("tiktok", "TikTok", /^[A-Za-z0-9_.]{1,24}$/, "https://www.tiktok.com/@"),
  site("twitch", "Twitch", /^[A-Za-z0-9_]{1,25}$/, "https://www.twitch.tv/"),
  site("facebook", "Facebook", /^[A-Za-z0-9.]{5,50}$/, "https://www.facebook.com/"),
  site("tumblr", "Tumblr", /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?$/, "https://", ".tumblr.com"),
  site("substack", "Substack", /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "https://", ".substack.com"),
  site("soundcloud", "SoundCloud", /^[a-z0-9_-]{3,25}$/, "https://soundcloud.com/"),
  site("spotify", "Spotify", /^[A-Za-z0-9]{22}$/, "https://open.spotify.com/artist/"),
  site("linktree", "Linktree", /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/, "https://linktr.ee/"),
  site("beacons", "Beacons", /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/, "https://beacons.ai/"),
  site("cameo", "Cameo", /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,40}$/, "https://www.cameo.com/"),
  site("shopify", "Shopify", /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, "https://", ".myshopify.com"),
  site("kickstarter", "Kickstarter", /^[A-Za-z0-9_-]{1,40}$/, "https://www.kickstarter.com/profile/"),
  site("indiegogo", "Indiegogo", /^[a-z0-9-]{1,80}$/, "https://www.indiegogo.com/projects/"),
  // Links for tips. The forum has nothing to do with the money.
  site("patreon", "Patreon", /^[A-Za-z0-9_-]{1,64}$/, "https://www.patreon.com/"),
  site("kofi", "Ko-fi", /^[A-Za-z0-9_]{1,40}$/, "https://ko-fi.com/"),
  site("buymeacoffee", "Buy Me a Coffee", /^[A-Za-z0-9_]{1,50}$/, "https://buymeacoffee.com/"),
  site("paypal", "PayPal", /^[A-Za-z0-9]{1,20}$/, "https://www.paypal.me/"),
  site("cashapp", "Cash App", /^[A-Za-z][A-Za-z0-9_-]{0,19}$/, "https://cash.app/$"),
  site("venmo", "Venmo", /^[A-Za-z0-9_-]{5,30}$/, "https://venmo.com/u/"),
  site("polytoria", "Polytoria", /^[A-Za-z0-9_]{1,24}$/, "https://polytoria.com/u/"),
]);

/** The payment note goes under this one. */
export const LAST_PAYMENT = "venmo";

/** People paste a cashtag with its $. */
export const cleanHandle = (key, typed) => {
  const handle = typed.trim();
  return key === "cashapp" ? handle.replace(/^\$/, "") : handle;
};

/** For <input pattern>, where a - at the end of a [class] has to be escaped. */
export function inputPattern({ key, pattern }) {
  const source = pattern.source.replaceAll("-]", "\\-]").slice(1, -1);
  return key === "cashapp" ? `\\$?${source}` : source;
}

/** [{ name, handle, url }] for the handles somebody filled in; no url for one that looks wrong. */
export function socialLinks({ socials, polytoriaUsername }) {
  const handles = { ...socials, polytoria: socials?.polytoria || polytoriaUsername };
  return SOCIALS.filter(({ key }) => handles[key] && typeof handles[key] === "string").map(({ key, name, pattern, url }) => ({
    name, handle: handles[key], url: url && pattern.test(handles[key]) ? url(handles[key]) : null,
  }));
}

/** The list on a profile, open on your own. Null when there's nothing in it. */
export function socialsBox(profile, own) {
  const links = socialLinks(profile);
  const clickable = !hasPlainLinks(profile);
  return links.length ? el("details", { class: "socials-details", open: own },
    el("summary", { class: "socials-summary", text: tn("profileEditor.links", links.length) }),
    el("ul", { class: "profile-socials" }, links.map(({ name, handle, url }) => el("li", { class: "profile-social" },
      el("span", { class: "social-label", text: `${name}: ` }),
      url && clickable ? el("a", { class: "social-handle", href: url, rel: "me nofollow noopener ugc", text: handle }) : el("span", { class: "social-handle", text: handle }))))) : null;
}
