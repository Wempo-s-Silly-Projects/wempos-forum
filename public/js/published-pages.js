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

// Published pages (Discourse-parity A27, module page-publishing;
// api/published-pages.ts): the /pub/<slug> reading page, and on a post the
// "published page" link plus, for staff, the address box with publish and
// unpublish. All text goes in with textContent; the body goes through the
// same renderer as posts.
import { api } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const PAGE_PUBLISHING_MODULE = "page-publishing";
export const PUBLISHED_PAGES_ROUTE = "/api/published-pages";
export const SLUG_MIN = 3;
export const SLUG_MAX = 100;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
                                                                                                         
                                                                                                
                                
                                                                                                      
 
                                                             

const text = (key        , params                          )         => String(t(key, params));
const defaultRequest              = (path, init) => api(path, init);

export const pagePublishingOn = (doc          )          => Boolean(siteModuleOptedIn(PAGE_PUBLISHING_MODULE, doc));
export const isSlug = (value        )          => value.length >= SLUG_MIN && value.length <= SLUG_MAX && SLUG_PATTERN.test(value);
export const publishedPagePath = (slug        )         => "/pub/" + slug;
export const publishedPageApiPath = (slug        )         => PUBLISHED_PAGES_ROUTE + "/" + encodeURIComponent(slug);

// suggestSlug(title) -> a starting address from the post's first line:
// ASCII letters and digits, dashes between words, at most 60 characters.
export function suggestSlug(title        )         {
  const slug = title.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return isSlug(slug) ? slug : "";
}

export function readPublishedPage(data         )                       {
  const raw = (data                                             )?.page;
  if (!raw || typeof raw !== "object") return null;
  const slug = typeof raw.slug === "string" ? raw.slug : "";
  const postId = Number(raw.postId);
  if (!isSlug(slug) || !Number.isSafeInteger(postId) || postId <= 0 || typeof raw.body !== "string") return null;
  const author = (raw.author                                 )?.username;
  return {
    slug, postId, title: typeof raw.title === "string" ? raw.title : "", body: raw.body,
    author: typeof author === "string" && author ? author : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
  };
}

function link(doc          , href        , label        , className        )                    {
  const node = doc.createElement("a");
  node.className = className;
  node.setAttribute("href", href);
  node.textContent = label;
  return node;
}

// The /pub/<slug> page body: byline, the post body, a link to the discussion.
export function createPublishedPage(doc          , page               , renderBody              )              {
  const article = doc.createElement("article");
  article.className = "published-page";
  if (page.author) {
    const byline = doc.createElement("p");
    byline.className = "published-page-byline";
    byline.textContent = text("publishedPage.byline", { name: page.author });
    article.append(byline);
  }
  const body = doc.createElement("div");
  body.className = "published-page-body post-body";
  renderBody({ body: page.body }, doc, body);
  article.append(body, link(doc, "/posts/" + page.postId, text("publishedPage.discussion"), "published-page-discussion"));
  return article;
}

function button(doc          , key        , className        )                    {
  const node = doc.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = text(key);
  return node;
}

// The post-page control: the link for everyone once there's a page, and for
// staff the address box. Repaints itself after each change.
export function paintPublishControls(
  card             , doc          , state                                              ,
  request              = defaultRequest, title = "",
)                     {
  card.publishUi?.remove();
  if (!state.slug && !state.canPublish) return null;
  const box = doc.createElement("div");
  box.className = "published-page-controls";
  if (state.slug) box.append(link(doc, publishedPagePath(state.slug), text("publishedPage.link"), "published-page-link"));
  if (state.canPublish) {
    const input = doc.createElement("input");
    input.className = "published-page-slug";
    input.setAttribute("aria-label", text("publishedPage.slugLabel"));
    input.setAttribute("maxlength", String(SLUG_MAX));
    input.value = state.slug ?? suggestSlug(title);
    const save = button(doc, state.slug ? "publishedPage.update" : "publishedPage.publish", "published-page-save");
    const status = doc.createElement("p");
    status.className = "published-page-status";
    status.setAttribute("role", "status");
    const route = PUBLISHED_PAGES_ROUTE + "?post=" + card.dataset.postId;
    const run = async (work                              , done                                 )                => {
      for (const node of Array.from(box.querySelectorAll("button"))) node.disabled = true;
      try {
        const slug = await work();
        const next = { slug, canPublish: true };
        paintPublishControls(card, doc, next, request, title)?.querySelector(".published-page-status")
          ?.append(doc.createTextNode(done(slug)));
      } catch {
        for (const node of Array.from(box.querySelectorAll("button"))) node.disabled = false;
        status.textContent = text("publishedPage.failed");
      }
    };
    save.addEventListener("click", () => {
      const slug = input.value.trim();
      if (!isSlug(slug)) {
        status.textContent = text("publishedPage.badSlug");
        return;
      }
      run(async () => {
        const answer = (await request(route, { method: "PUT", body: { slug } }))                             ;
        return typeof answer?.slug === "string" ? answer.slug : slug;
      }, (saved) => text("publishedPage.saved", { path: publishedPagePath(saved ?? slug) })).catch(() => {});
    });
    box.append(input, save);
    if (state.slug) {
      const remove = button(doc, "publishedPage.unpublish", "published-page-remove");
      remove.addEventListener("click", () => {
        run(async () => { await request(route, { method: "DELETE" }); return null; }, () => text("publishedPage.removed")).catch(() => {});
      });
      box.append(remove);
    }
    box.append(status);
  }
  card.publishUi = box;
  const actions = card.querySelector             (".post-actions");
  if (actions) actions.after(box);
  else card.append(box);
  return box;
}

// The post page: one read for the root post. Resolves to the painted box, or
// null when the module is off or there's nothing to show.
export async function attachPagePublishing(
  rootCard         , doc          , { request = defaultRequest, title = "" }                                            = {},
)                              {
  if (!pagePublishingOn(doc)) return null;
  const card = rootCard                      ;
  if (!card?.dataset?.postId) return null;
  const data = (await request(PUBLISHED_PAGES_ROUTE + "?post=" + card.dataset.postId))                                                   ;
  const slug = typeof data?.slug === "string" && isSlug(data.slug) ? data.slug : null;
  return paintPublishControls(card, doc, { slug, canPublish: data?.canPublish === true }, request, title);
}
