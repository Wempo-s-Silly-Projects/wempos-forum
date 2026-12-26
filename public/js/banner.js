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

// Banner (Discourse-parity A3, docs/modules.md): the bar under the header
// that shows the post staff made the site banner (api/banner.ts). Opt-in
// module "banner", off by default. Plain text only (textContent), never
// HTML: Discourse's GHSA-5mm6-j5vq-6884 was a name painted as HTML in a
// banner. Dismissing it hides that banner in this browser until staff pick
// another post.
import { api } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const BANNER_MODULE = "banner";
export const BANNER_DISMISS_KEY = "wempo:banner-dismissed";

                                                                                  
                                                                             

let current                    = null;

export const bannerPostId = () => current?.postId ?? null;

function safeStorage(storage               )                {
  try { return storage ?? globalThis.localStorage ?? null; } catch { return null; }
}

function dismissedId(storage               )                {
  try { return storage?.getItem(BANNER_DISMISS_KEY) ?? null; } catch { return null; }
}

// paintBanner(doc, banner, storage) -> the bar, or null when there is none,
// it was dismissed, or the page has no header.
export function paintBanner(doc          , banner                   , storage                )                     {
  doc?.querySelector?.(".site-banner")?.remove();
  const header = doc?.querySelector?.(".site-header");
  const store = safeStorage(storage);
  if (!banner || !header || dismissedId(store) === String(banner.postId)) return null;
  const bar = doc.createElement("aside");
  bar.className = "site-banner";
  bar.setAttribute("aria-label", t("banner.label"));
  const text = doc.createElement("p");
  text.className = "site-banner-text";
  text.textContent = banner.excerpt;
  const link = doc.createElement("a");
  link.className = "site-banner-link";
  link.href = "/posts/" + Number(banner.postId);
  link.textContent = t("banner.readIt");
  const close = doc.createElement("button");
  close.type = "button";
  close.className = "button button-quiet site-banner-dismiss";
  close.textContent = t("banner.dismiss");
  close.addEventListener("click", () => {
    try { store?.setItem(BANNER_DISMISS_KEY, String(banner.postId)); } catch { /* private mode: hide for now */ }
    bar.remove();
  });
  bar.append(text, link, close);
  (doc.querySelector(".global-notice") ?? header).after(bar);
  return bar;
}

// The staff button on a post: make it the banner, or take the banner down.
export function paintBannerButton(button             , postId        )       {
  const isBanner = Number(bannerPostId()) === postId;
  button.textContent = isBanner ? t("banner.remove") : t("banner.make");
  button.dataset.action = isBanner ? "banner-clear" : "banner-set";
  button.dataset.postId = String(postId);
}

// A post can be on screen before the banner's answer is in, so buttons that
// are already there get checked again.
function repaintBannerButtons(doc          )       {
  for (const button of doc?.querySelectorAll?.             ('[data-action="banner-set"], [data-action="banner-clear"]') ?? []) {
    paintBannerButton(button, Number(button.dataset.postId));
  }
}

// loadBanner({ doc, fetcher, storage }) -> the banner this viewer may see.
// Off module, guests on a login-required forum (403) and network trouble
// all mean no banner.
                             
                 
                                               
                          
 

export async function loadBanner({ doc = globalThis.document, fetcher = api, storage }                    = {})                             {
  if (!siteModuleOptedIn(BANNER_MODULE, doc)) {
    current = null;
    paintBanner(doc, null, storage);
    return null;
  }
  try {
    current = ((await fetcher("/api/banner"))                                         )?.banner ?? null;
  } catch {
    current = null;
  }
  paintBanner(doc, current, storage);
  repaintBannerButtons(doc);
  return current;
}
