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

// Link posts (Discourse-parity A11, opt-in module "featured-link"): a
// root post can carry one outside link, shown as a host chip on its card.
// The author or staff set it from the post's menu. Server side:
// api/featured-link.ts.
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";
import { createPlainLink, hasPlainLinks } from "./plain-links.ts";
import { featuredLinkHost, safeFeaturedLink } from "./featured-link-url.ts";

export const FEATURED_LINK_MODULE = "featured-link";
export const featuredLinkOn = (doc = globalThis.document) => siteModuleOptedIn(FEATURED_LINK_MODULE, doc);

// The chip: <a href rel target>host</a>, or null. The href is checked again
// here even though the server only stores checked links.
/** The parts of a post the featured-link chip and button read. */
export interface FeaturedLinkPost {
  id?: unknown;
  parent?: unknown;
  featuredLink?: unknown;
  author?: { id?: unknown; isNew?: unknown; role?: unknown } | null;
}

/** The signed-in member, as far as the edit button cares. */
export interface FeaturedLinkViewer {
  id?: unknown;
  role?: unknown;
}

export function createFeaturedLinkChip(doc: Document, post: FeaturedLinkPost): HTMLElement | null {
  if (post.parent || !featuredLinkOn(doc)) return null;
  const href = safeFeaturedLink(post.featuredLink);
  const host = href ? featuredLinkHost(href) : "";
  if (!host) return null;
  if (hasPlainLinks(post.author)) return createPlainLink(doc, host);
  const link = doc.createElement("a");
  link.className = "featured-link";
  link.setAttribute("href", href);
  link.setAttribute("rel", "nofollow ugc noopener noreferrer"); // i18n-ignore: link relation tokens
  link.setAttribute("target", "_blank");
  link.setAttribute("aria-label", t("featuredLink.aria", { host }));
  link.textContent = host;
  return link;
}

// "add a link" / "change link" for the author or staff, roots only.
export function createFeaturedLinkButton(doc: Document, post: FeaturedLinkPost, currentUser: FeaturedLinkViewer | null | undefined): HTMLButtonElement | null {
  if (!currentUser || post.parent || !featuredLinkOn(doc)) return null;
  const isStaff = currentUser.role === "owner" || currentUser.role === "admin";
  if (!isStaff && Number(currentUser.id) !== Number(post.author?.id)) return null;
  const button = doc.createElement("button");
  button.className = "button button-quiet";
  button.type = "button";
  button.textContent = post.featuredLink ? t("featuredLink.change") : t("featuredLink.add");
  button.dataset.action = "featured-link-edit";
  button.dataset.postId = String(post.id);
  if (post.featuredLink) button.dataset.featuredLink = String(post.featuredLink);
  return button;
}

// The prompt: { url } to save, { clear: true } for a blank answer, null on
// Cancel, { error } for something that isn't a link.
export function askFeaturedLink(win: Pick<Window, "prompt">, current = ""): { clear: true } | { url: string } | { error: string } | null {
  const text = win.prompt(t("featuredLink.prompt"), current);
  if (text === null) return null;
  if (!text.trim()) return { clear: true };
  const url = safeFeaturedLink(text);
  return url ? { url } : { error: t("featuredLink.bad") };
}
