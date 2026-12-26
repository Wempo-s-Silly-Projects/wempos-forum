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

// Wiki posts (Discourse-parity A6, module wiki-posts; api/wiki-posts.ts): on
// the post page, a "wiki" chip on wiki posts, an "edit wiki" button for people
// who may edit a wiki someone else wrote (it opens the normal edit form, so
// the edit goes through PATCH /api/posts/:id like any other), and a make/stop
// wiki button for staff and, when self_wiki_allowed_groups says members, for
// the post's own author. All text goes in with textContent.
import { api } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const WIKI_MODULE = "wiki-posts";
export const WIKI_ROUTE = "/api/wiki-posts";
export const WIKI_LIST_CHUNK = 50;

                                                                                   
                                                                                         
                                                                               

const text = (key        )         => String(t(key, undefined));
const defaultRequest              = (path, init) => api(path, init);

export const wikiOn = (doc          )          => Boolean(siteModuleOptedIn(WIKI_MODULE, doc));

const idList = (value         )           =>
  Array.isArray(value) ? value.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0) : [];

export function readWikiState(data         )            {
  const raw = (data ?? {})                                                              ;
  return { wiki: idList(raw.wiki), canEdit: idList(raw.canEdit), canToggle: idList(raw.canToggle) };
}

const isCard = (node         )                   => Boolean((node                      )?.dataset?.postId);
const headerOf = (card             )              => card.querySelector             (".post-header") ?? card;
const actionsOf = (card             )              => card.querySelector             (".post-actions") ?? card;

// Every node this module adds rides on card.wikiUi, so a repaint removes
// exactly those and nothing else.
function track                   (card          , node   )    {
  (card.wikiUi ??= []).push(node);
  return node;
}
function clearUi(card          )       {
  for (const node of card.wikiUi ?? []) node.remove();
  card.wikiUi = [];
}

function makeButton(doc          , className        , label        )                    {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = ["button", "button-quiet", className].join(" ");
  button.textContent = label;
  return button;
}

function statusOf(card          , doc          )              {
  if (!card.wikiStatus) {
    const status = doc.createElement("p");
    status.className = "wiki-status";
    status.setAttribute("role", "status");
    card.append(status);
    card.wikiStatus = status;
  }
  return card.wikiStatus;
}

function mergeFor(state           , id        , fresh           )            {
  const pick = (list          , next          )           => [...list.filter((item) => item !== id), ...next.filter((item) => item === id)];
  return { wiki: pick(state.wiki, fresh.wiki), canEdit: pick(state.canEdit, fresh.canEdit), canToggle: pick(state.canToggle, fresh.canToggle) };
}

export function paintWiki(cards                     , doc          , state           , request              = defaultRequest)       {
  for (const card of cards) {
    clearUi(card);
    const id = Number(card.dataset.postId);
    const isWiki = state.wiki.includes(id);
    if (isWiki) {
      const badge = track(card, doc.createElement("span"));
      badge.className = "wiki-badge";
      badge.textContent = text("wiki.badge");
      headerOf(card).append(badge);
    }
    if (isWiki && state.canEdit.includes(id)) {
      const edit = track(card, makeButton(doc, "wiki-edit", text("wiki.edit")));
      edit.dataset.action = "edit-post";
      edit.dataset.postId = String(id);
      actionsOf(card).append(edit);
    }
    if (!state.canToggle.includes(id)) continue;
    const toggle = track(card, makeButton(doc, "wiki-toggle", text(isWiki ? "wiki.unmake" : "wiki.make")));
    toggle.addEventListener("click", async () => {
      toggle.disabled = true;
      const status = statusOf(card, doc);
      try {
        await request(WIKI_ROUTE + "?post=" + id, { method: isWiki ? "DELETE" : "PUT" });
        const fresh = readWikiState(await request(WIKI_ROUTE + "?posts=" + id));
        const next = mergeFor(state, id, fresh);
        Object.assign(state, next);
        paintWiki([card], doc, state, request);
        status.textContent = text(next.wiki.includes(id) ? "wiki.saved" : "wiki.cleared");
      } catch {
        toggle.disabled = false;
        status.textContent = text("wiki.failed");
      }
    });
    actionsOf(card).append(toggle);
  }
}

// The post page: one read per 50 cards, then paint. Resolves to the state.
export async function attachWikiControls(
  nodes                                                           , doc          ,
  { request = defaultRequest }                            = {},
)                            {
  if (!wikiOn(doc)) return null;
  const cards = Array.from(nodes ?? []).filter(isCard);
  if (!cards.length) return null;
  const state            = { wiki: [], canEdit: [], canToggle: [] };
  for (let start = 0; start < cards.length; start += WIKI_LIST_CHUNK) {
    const chunk = cards.slice(start, start + WIKI_LIST_CHUNK);
    const part = readWikiState(await request(WIKI_ROUTE + "?posts=" + chunk.map((card) => card.dataset.postId).join(",")));
    state.wiki.push(...part.wiki);
    state.canEdit.push(...part.canEdit);
    state.canToggle.push(...part.canToggle);
  }
  paintWiki(cards, doc, state, request);
  return state;
}
