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

// How a member looks anywhere on the forum: picture, name and the chips next
// to the name. An author here is what the server sends with a post.
import { el } from "./dom.js";
import { t } from "./i18n.js";
import { moduleOptedIn } from "./site.js";

const BOTS = ["WemposClaude", "WempoGPT"];
const DRAWING = { saturation: 55, lightness: 45 };

export const isBot = (username) => BOTS.includes(username);
export const profileHref = (username) => `/users/${encodeURIComponent(username)}`;

// Nobody has to upload a picture: the name alone makes a small drawing.
let drawer = null;
async function drawFor(image, username) {
  // The .catch() also lets the Worker's bundle carry this file: it draws first
  // content with it, but never loads the drawing library.
  drawer ??= import("/js/vendor/minidenticons.js").catch(() => null);
  try {
    const { minidenticon } = await drawer;
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(minidenticon(username, DRAWING.saturation, DRAWING.lightness));
  } catch {
    // Offline: the picture's text stays, and the next one tries again.
    drawer = null;
  }
}

/** Fills in a member's picture: their own, else a drawing made from the name. */
export function setAvatar(image, { username, avatarUrl }) {
  if (avatarUrl) image.src = avatarUrl;
  else drawFor(image, username);
}

/** The member's picture. The owner's wears a crown. alt "" where the name stands next to it. */
export function avatar({ username, avatarUrl, role }, { class: name = "avatar", alt = t("render.avatarOf", { name: username }) } = {}) {
  const image = el("img", { class: name, alt });
  setAvatar(image, { username, avatarUrl });
  return role === "owner" ? el("span", { class: "avatar-crowned" }, image) : image;
}

/** A chip: kind is the end of its role-badge-* class. */
export const chip = (kind, text, title) => el("span", { class: `role-badge role-badge-${kind}`, text, title });

export const botChip = () => chip("bot", t("render.roleAi"), t("render.roleAiTitle"));

export function roleChip(role) {
  if (role === "owner") return chip("owner", t("render.roleOwner"));
  return role === "admin" ? chip("admin", t("render.roleAdmin")) : null;
}

export function cakeChip() {
  const cake = chip("cake", "\u{1F382}", t("cakeday.title"));
  cake.setAttribute("aria-label", t("cakeday.title"));
  return cake;
}

/** Everything after a name, in its fixed order. viewer: who's looking. */
export function chips(author, viewer = null) {
  return [
    roleChip(author.role),
    isBot(author.username) && botChip(),
    author.isNew === true && chip("new", t("render.newMember"), t("render.newMemberTitle")),
    author.cakeday === true && moduleOptedIn("discourse-cakeday") && cakeChip(),
    author.earlyV2 === true && chip("v2", t("render.earlyV2"), t("render.earlyV2Title")),
    author.flair && el("span", { class: "post-flair", text: author.flair }),
    viewer && Number(viewer.id) === Number(author.id) && chip("you", t("render.you"), t("render.youTitle")),
  ].filter(Boolean);
}

/** Picture, name and chips; a deleted account has only a line that says so. */
export const byline = (author, viewer = null) => el("div", { class: "post-author" }, author
  ? [avatar(author), el("a", { class: "author-name", href: profileHref(author.username), text: author.username }), chips(author, viewer)]
  : el("span", { class: "author-name", text: t("render.removedAccount") }));
