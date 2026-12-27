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

// Post cards for the painted first screen (first-screen.js): what a reader sees
// of a post before the app is up, without the buttons.
import { el } from "../public/js/core/dom.js";
import { t } from "../public/js/core/i18n.js";
import { chips, profileHref } from "../public/js/core/people.js";
import { timeTag } from "../public/js/core/time.js";
import { maskSpoilers } from "../public/js/shared/markdown-core.js";
import { drawText } from "../public/js/text/draw.js";
import { hasPlainLinks } from "../public/js/text/plain-links.js";

// Enough to fill a phone's screen twice.
const MOST_CARDS = 10;
export const CARD = Object.freeze({ characters: 600, blocks: 4 });
export const OPENING = Object.freeze({ characters: 2400, blocks: 16 });
const SIGN_IN = "/signin";

/** A member's picture. The drawing for somebody without one needs a library, so that place stays empty. */
export function picture({ avatarUrl, role }, name = "avatar", alt = "") {
  const image = avatarUrl ? el("img", { class: name, src: avatarUrl, alt }) : el("span", { class: name, "aria-hidden": "true" });
  return role === "owner" ? el("span", { class: "avatar-crowned" }, image) : image;
}

const byline = (author, viewer) => el("div", { class: "post-author" }, author
  ? [picture(author), el("a", { class: "author-name", href: profileHref(author.username), text: author.username }), chips(author, viewer)]
  : el("span", { class: "author-name", text: t("render.removedAccount") }));

export function card(post, viewer, { characters, blocks }) {
  // Covered first, so a cut can't open a spoiler.
  const text = maskSpoilers(String(post.body ?? "")).slice(0, characters);
  return el("article", { class: "post-card" }, el("header", { class: "post-header" }, byline(post.author, viewer), timeTag(post.createdAt, { class: "post-time" })),
    drawText(text, { plainLinks: hasPlainLinks(post.author) }).elements.slice(0, blocks));
}

export const postList = ({ posts }, viewer, empty = t("render.noPosts")) => (posts.length
  ? el("div", { class: "post-list" }, posts.slice(0, MOST_CARDS).map((post) => card(post, viewer, CARD))) : el("p", { class: "empty-state", text: empty }));

export const signInLink = (kind) => el("a", { class: `button button-${kind}`, href: SIGN_IN, text: t("common.signIn") });
/** For a guest on a page that's about them: the title, why, and the way in. */
export const signInPrompt = (title, text) => [title, el("p", { class: "muted", text }), signInLink("secondary")];
