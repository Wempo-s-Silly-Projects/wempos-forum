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

// Post voting (Discourse-parity C3, module discourse-post-voting;
// api/post-votes.ts): on help-board posts, a small vote bar (up, score,
// down) on the question and on each direct reply, plus a "sort answers by
// votes" toggle over the replies. Pressing the vote you already gave takes it
// back. Guests see scores only; nobody gets buttons on their own post. All
// text goes in with textContent.
import { api } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const POST_VOTING_MODULE = "discourse-post-voting";
export const POST_VOTES_ROUTE = "/api/post-votes";
export const VOTE_LIST_CHUNK = 50;
                                   
                                                                                                         
                            
                              
                                   
                       
                   
                   
 
                                                                                  

const text = (key        , params                          )         => String(t(key, params));
const defaultRequest              = (path, init) => api(path, init);

export const postVotingOn = (doc          )          => Boolean(siteModuleOptedIn(POST_VOTING_MODULE, doc));

const isId = (value         )                  => Number.isSafeInteger(value) && Number(value) > 0;
const isCard = (node         )                   => Boolean((node                      )?.dataset?.postId);
const cardId = (card             )         => Number(card.dataset.postId);

export const emptyVoteState = ()            =>
  ({ scores: new Map(), mine: new Map(), votable: new Set(), own: new Set(), canVote: false });

// Folds one GET answer into state; anything malformed is skipped.
export function mergeVoteState(state           , data         )            {
  const raw = (data ?? {})                                                                                             ;
  if (raw.canVote === true) state.canVote = true;
  for (const id of Array.isArray(raw.votable) ? raw.votable : []) if (isId(id)) state.votable.add(id);
  for (const id of Array.isArray(raw.own) ? raw.own : []) if (isId(id)) state.own.add(id);
  if (raw.scores && typeof raw.scores === "object") {
    for (const [key, value] of Object.entries(raw.scores)) {
      if (isId(Number(key)) && Number.isSafeInteger(value)) state.scores.set(Number(key), Number(value));
    }
  }
  if (raw.mine && typeof raw.mine === "object") {
    for (const [key, value] of Object.entries(raw.mine)) {
      if (isId(Number(key)) && (value === 1 || value === -1)) state.mine.set(Number(key), value);
    }
  }
  return state;
}

function statusOf(card          , doc          )              {
  if (!card.voteStatus) {
    const status = doc.createElement("p");
    status.className = "post-votes-status";
    status.setAttribute("role", "status");
    card.append(status);
    card.voteStatus = status;
  }
  return card.voteStatus;
}

function voteButton(doc          , direction               , pressed         )                    {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = direction === 1 ? "post-vote post-vote-up" : "post-vote post-vote-down";
  button.textContent = direction === 1 ? "▲" : "▼";
  button.setAttribute("aria-label", text(direction === 1 ? "postVotes.up" : "postVotes.down"));
  button.setAttribute("aria-pressed", pressed ? "true" : "false");
  return button;
}

export function paintVoteBar(card          , doc          , state           , request              = defaultRequest)                     {
  card.voteBar?.remove();
  const id = cardId(card);
  if (!state.votable.has(id)) return null;
  const bar = doc.createElement("div");
  bar.className = "post-votes";
  // The server lists a score for every votable post; none means it held the
  // numbers back (Australian visitors, api/core/feedback-counts.ts), so the
  // arrows stay and the number goes.
  const value = state.scores.get(id);
  const score = doc.createElement("span");
  score.className = "post-vote-score";
  score.textContent = String(value ?? 0);
  score.setAttribute("aria-label", text("postVotes.score", { score: value ?? 0 }));
  const shown = value === undefined ? [] : [score];
  const mine = state.mine.get(id);
  if (state.canVote && !state.own.has(id)) {
    const up = voteButton(doc, 1, mine === 1);
    const down = voteButton(doc, -1, mine === -1);
    for (const [button, direction] of [[up, 1], [down, -1]]         ) {
      button.addEventListener("click", () => { castVote(card, doc, state, direction, request).catch(() => {}); });
    }
    bar.append(up, ...shown, down);
  } else if (shown.length) {
    bar.append(...shown);
  } else {
    return null;
  }
  card.voteBar = bar;
  const actions = card.querySelector             (".post-actions");
  if (actions) actions.prepend(bar);
  else card.append(bar);
  return bar;
}

async function castVote(card          , doc          , state           , direction               , request             )                {
  const id = cardId(card);
  const undo = state.mine.get(id) === direction;
  for (const button of Array.from(card.voteBar?.querySelectorAll("button") ?? [])) button.disabled = true;
  const status = statusOf(card, doc);
  try {
    const route = POST_VOTES_ROUTE + "?post=" + id;
    const answer = (await request(route, undo
      ? { method: "DELETE" }
      : { method: "PUT", body: { direction: direction === 1 ? "up" : "down" } }))                                              ;
    if (Number.isSafeInteger(answer?.score)) state.scores.set(id, Number(answer?.score));
    if (answer?.mine === 1 || answer?.mine === -1) state.mine.set(id, answer.mine);
    else state.mine.delete(id);
    status.textContent = "";
  } catch {
    status.textContent = text("postVotes.failed");
  }
  paintVoteBar(card, doc, state, request);
}

// The sort toggle: votable replies by score, highest first (ties keep their
// order); pressing it again puts the page order back.
export function sortRepliesByVotes(replyList             , state           )       {
  const cards = Array.from(replyList.children)                 ;
  const ranked = cards
    .map((card, index) => ({ card, index, score: state.votable.has(cardId(card)) ? state.scores.get(cardId(card)) ?? 0 : null }))
    .sort((a, b) => {
      if (a.score === null || b.score === null) return a.score === null ? (b.score === null ? a.index - b.index : 1) : -1;
      return b.score - a.score || a.index - b.index;
    });
  for (const entry of ranked) replyList.append(entry.card);
}

function sortToggle(doc          , replyList             , state           )                    {
  const original = Array.from(replyList.children);
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "post-votes-sort";
  button.textContent = text("postVotes.sortByVotes");
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => {
    const sorted = button.getAttribute("aria-pressed") === "true";
    if (sorted) {
      for (const card of original) if (card.parentNode === replyList) replyList.append(card);
    } else {
      sortRepliesByVotes(replyList, state);
    }
    button.setAttribute("aria-pressed", sorted ? "false" : "true");
    button.textContent = text(sorted ? "postVotes.sortByVotes" : "postVotes.sortOldest");
  });
  return button;
}

// The post page: one read per 50 cards, then bars on the votable ones and,
// with two or more votable replies, the sort toggle before the reply list.
// Resolves to the state, or null when the module is off or nothing is votable.
export async function attachPostVotes(
  rootCard         , replyCards                                                           ,
  replyList                                , doc          ,
  { request = defaultRequest }                            = {},
)                            {
  if (!postVotingOn(doc)) return null;
  const cards = [rootCard, ...Array.from(replyCards ?? [])].filter(isCard);
  if (!cards.length) return null;
  const state = emptyVoteState();
  for (let start = 0; start < cards.length; start += VOTE_LIST_CHUNK) {
    const chunk = cards.slice(start, start + VOTE_LIST_CHUNK);
    mergeVoteState(state, await request(POST_VOTES_ROUTE + "?posts=" + chunk.map((card) => card.dataset.postId).join(",")));
  }
  if (!state.votable.size) return null;
  for (const card of cards) paintVoteBar(card, doc, state, request);
  const votableReplies = Array.from(replyList?.children ?? []).filter((card) => state.votable.has(cardId(card               )));
  if (replyList && votableReplies.length >= 2 && !replyList.previousElementSibling?.classList?.contains("post-votes-sort")) {
    replyList.before(sortToggle(doc, replyList, state));
  }
  return state;
}
