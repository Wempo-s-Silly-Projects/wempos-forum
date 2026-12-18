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

// Solved (Discourse-parity C1, module discourse-solved; api/solved.ts): a
// "solved" chip on listed posts whose answer is picked, and on the post page
// the chip, a "see the answer" jump, the answer's own label, and (for the
// post's author and admins) a "mark as answer" / "unmark answer" button on
// each direct reply. All text goes in with textContent.
import { api, fieldOf,                 } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const SOLVED_MODULE = "discourse-solved";
export const SOLVED_LIST_CHUNK = 50;
const ROUTE = "/api/solved";

/** A post card, plus the nodes this module added to it (a plain JS property). */
                                                 
                           
                             
 

/** GET /api/solved?post= (api/solved.ts). */
                              
                     
                   
                     
                    
 

                                                                                     
                                                                          

export const solvedOn = (doc           = globalThis.document)          => siteModuleOptedIn(SOLVED_MODULE, doc);

const isCard = (node         )                     => Boolean(fieldOf(fieldOf(node, "dataset"), "postId"));
const isButton = (node             )                            => node.tagName?.toLowerCase() === "button";
const headerOf = (card            )          => card.querySelector(".post-header") ?? card;

export function createSolvedBadge(doc          )                  {
  const badge = doc.createElement("span");
  badge.className = "solved-badge";
  badge.textContent = t("solved.badge");
  return badge;
}

// Lists: one read per 50 cards; a failed read just leaves the chips off.
export async function attachSolvedBadges(nodes          , doc          , { request = api }                              = {})                {
  if (!solvedOn(doc)) return;
  const cards = Array.from(nodes ?? []).filter((card)                     => isCard(card) && !card.querySelector(".solved-badge"));
  for (let start = 0; start < cards.length; start += SOLVED_LIST_CHUNK) {
    const chunk = cards.slice(start, start + SOLVED_LIST_CHUNK);
    const data = await request(ROUTE + "?posts=" + chunk.map((card) => card.dataset.postId).join(","));
    const list = fieldOf(data, "solved");
    const solved = new Set((Array.isArray(list) ? list : []).map(String));
    for (const card of chunk) if (solved.has(card.dataset.postId ?? "")) headerOf(card).append(createSolvedBadge(doc));
  }
}

// Every node this module added to a card rides on card.solvedUi (a plain JS
// property), so a repaint removes exactly those and nothing else.
const track =                        (card            , node   )    => {
  (card.solvedUi ??= []).push(node);
  return node;
};
const clearUi = (card            )       => {
  for (const node of card.solvedUi ?? []) node.remove();
  card.solvedUi = [];
  card.classList.remove("solved-answer");
};

function makeButton(doc          , label        , onClick            )                    {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "button button-secondary solved-button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

export function paintSolved(
  rootCard            ,
  replyCards          ,
  doc          ,
  state             ,
  { request = api }                              = {},
)       {
  const cards = Array.from(replyCards ?? []).filter(isCard);
  for (const card of [rootCard, ...cards]) clearUi(card);
  if (!rootCard.solvedStatus) {
    const status = doc.createElement("p");
    status.className = "solved-status";
    status.setAttribute("role", "status");
    rootCard.append(status);
    rootCard.solvedStatus = status;
  }
  const answerCard = state.answerId ? cards.find((card) => card.dataset.postId === String(state.answerId)) : null;
  if (state.solved) headerOf(rootCard).append(track(rootCard, createSolvedBadge(doc)));
  if (answerCard) {
    answerCard.classList.add("solved-answer");
    const label = track(answerCard, doc.createElement("span"));
    label.className = "solved-answer-label";
    label.textContent = t("solved.answer");
    headerOf(answerCard).append(label);
    rootCard.append(track(rootCard, makeButton(doc, t("solved.jump"), () => {
      answerCard.tabIndex = -1;
      answerCard.scrollIntoView?.({ block: "center" });
      answerCard.focus();
    })));
  }
  if (!state.canMark) return;
  for (const card of cards) {
    const isAnswer = card === answerCard;
    const button = makeButton(doc, isAnswer ? t("solved.unmark") : t("solved.mark"), async () => {
      for (const other of cards) for (const node of other.solvedUi ?? []) if (isButton(node)) node.disabled = true;
      try {
        const path = ROUTE + "?post=" + encodeURIComponent(rootCard.dataset.postId ?? "");
        const result = isAnswer
          ? await request(path, { method: "DELETE" })
          : await request(path, { method: "PUT", body: { replyId: Number(card.dataset.postId) } });
        const answerId = fieldOf(result, "answerId") ?? null;
        paintSolved(rootCard, cards, doc, { ...state, solved: answerId !== null, answerId }, { request });
        if (rootCard.solvedStatus) rootCard.solvedStatus.textContent = answerId ? t("solved.saved") : t("solved.cleared");
      } catch {
        paintSolved(rootCard, cards, doc, state, { request });
        if (rootCard.solvedStatus) rootCard.solvedStatus.textContent = t("solved.failed");
      }
    });
    track(card, button);
    const actions = card.querySelector(".post-actions");
    if (actions) actions.append(button);
    else card.append(button);
  }
}

// The post page: one read, then paint. Resolves to the state (or null).
export async function attachSolvedControls(
  rootCard                                ,
  replyCards          ,
  doc          ,
  { request = api }                              = {},
)                              {
  if (!solvedOn(doc) || !isCard(rootCard)) return null;
  const state = await request                    (ROUTE + "?post=" + encodeURIComponent(rootCard.dataset.postId ?? ""));
  if (!state?.eligible) return null;
  paintSolved(rootCard, replyCards, doc, state, { request });
  return state;
}
