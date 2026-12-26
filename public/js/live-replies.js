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

// New replies appear on an open thread by themselves. The live connection
// (live.ts) only says "there is a reply with this id"; what to show comes
// from the same route the page always used, so hidden posts, bans and blocks
// are decided there, for this reader.
import { api } from "./api.js";
import { element, mainContent } from "./dom.js";
import { tn } from "./i18n.js";
import { earliestTimer, missingReplies, onLive, watchPost } from "./live.js";
                                           
import { createSubRepliesButton, createSubReplyContainer } from "./render.js";
                                              
import { createReplyCards, finishReplyCards } from "./reply-cards.js";
                                                    
import { state } from "./state.js";
import { markThreadStarterReplies } from "./thread-starter.js";

// Many readers of one thread hear about a reply together; their reads are
// spread over up to this long (20 ms per reader).
const SPREAD_PER_READER_MS = 20;
const SPREAD_MAX_MS = 5_000;
// After a long gap, how many pages back to look before giving up.
const MAX_PAGES = 5;
const MAX_SUB_THREADS = 5;
const RETRY_MS = 5_000;
const MAX_RETRIES = 3;

                             
                          
                                    
                           
                                                                
                                         
 
                                                                    

let thread                    = null;
let waiting = new Map                   ();
let readAgain = false;
let busy = false;
let retries = 0;

const isOpen = (page                   )                     => page !== null && page.version === state.renderVersion;
const cardIn = (main             , id        )                     => main.querySelector             (`article[data-post-id="${id}"]`);
const cardId = (node         )         => (node.matches("article.post-card") ? Number((node               ).dataset.postId) : 0);

const replies = (postId        , before          )                       =>
  api             (`/api/posts/${postId}/replies` + (before ? "?before=" + String(before) : ""));

// The newest page, plus the ones before it when more came in than fit on one.
async function newestReplies(postId        , newestShown        )                        {
  let page = await replies(postId);
  let all = page.replies;
  for (let pages = 1; pages < MAX_PAGES && page.nextBefore && Number(all[0]?.id) > newestShown; pages += 1) {
    page = await replies(postId, page.nextBefore);
    all = [...page.replies, ...all];
  }
  return all;
}

function listFor(main             , page            )                     {
  const known = main.querySelector             (`.replies-list[data-replies-for="${page.postId}"]`);
  if (known || !page.emptyNote?.isConnected) return known;
  const list = element("div", "post-list replies-list");
  list.dataset.repliesFor = String(page.postId);
  if (page.locked) list.dataset.locked = "true";
  if (page.starterId) list.dataset.starterId = String(page.starterId);
  page.emptyNote.replaceWith(list);
  return list;
}

// Someone writing a reply below must not see their box jump. Most browsers
// already hold the page still; this covers the ones that don't.
function keepWritingInPlace(change            )       {
  const box = document.activeElement;
  if (!(box instanceof HTMLElement) || !box.closest("form")) {
    change();
    return;
  }
  const before = box.getBoundingClientRect().top;
  change();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const moved = box.isConnected ? box.getBoundingClientRect().top - before : 0;
    if (Math.abs(moved) > 1) window.scrollBy(0, moved);
  }));
}

function addCards(main             , page            , fresh                       )       {
  const shown = [...main.querySelectorAll             (`.replies-list[data-replies-for="${page.postId}"] > article.post-card`)].map(cardId);
  const missing = missingReplies(fresh, shown, Boolean(main.querySelector('[data-action="load-older-replies"]')));
  if (missing.length === 0) return;
  const list = listFor(main, page);
  if (!list) return;
  const cards = createReplyCards(document, missing, page.postId);
  keepWritingInPlace(() => {
    for (const card of cards) {
      // In id order; at the end when the list is sorted some other way.
      const next = [...list.children].find((node) => cardId(node) > cardId(card));
      if (next) next.before(card);
      else list.append(card);
    }
    finishReplyCards(document, list, cards, missing, cardIn(main, page.postId));
  });
}

// A reply to a reply: its parent's button counts one more, and an open group
// grows by the new cards. A closed one stays closed.
function updateSubReplies(main             , parent             , fresh                       )       {
  const parentId = cardId(parent);
  if (fresh.length === 0) return;
  let button = parent.querySelector                   ('[data-action="expand-sub-replies"]');
  if (!button) {
    button = createSubRepliesButton(document, parentId, fresh.length);
    const actions = parent.querySelector(".post-actions");
    const more = actions?.querySelector(":scope > .post-more");
    if (more) more.before(button);
    else actions?.append(button);
  }
  button.dataset.replyCount = String(fresh.length);
  const group = main.querySelector             (`[data-sub-replies-for="${parentId}"]`);
  const open = group !== null && !group.hidden;
  button.textContent = open ? tn("post.hideReplies", fresh.length) : tn("post.showReplies", fresh.length);
  if (!group) return;
  const missing = missingReplies(fresh, [...group.children].map(cardId), false);
  if (missing.length === 0) return;
  const added = createSubReplyContainer(parentId, missing, document, state.currentUser);
  keepWritingInPlace(() => {
    group.querySelector(":scope > .empty-state")?.remove();
    group.append(...added.children);
  });
  markThreadStarterReplies(document, group, missing, thread?.starterId);
}

const parentsToRead = (main             , page            , news                      )                =>
  [...new Set(news.filter((reply) => reply.parent !== page.postId && !cardIn(main, reply.id)).map((reply) => reply.parent))]
    .slice(-MAX_SUB_THREADS)
    .flatMap((id) => cardIn(main, id) ?? []);

async function catchUp(page            , news                      , everything         )                {
  const main = mainContent();
  if (everything || news.some((reply) => reply.parent === page.postId && !cardIn(main, reply.id))) {
    const shown = [...main.querySelectorAll             (".replies-list > article.post-card")].map(cardId);
    const fresh = await newestReplies(page.postId, Math.max(0, ...shown));
    if (!isOpen(page)) return;
    addCards(main, page, fresh);
  }
  for (const parent of parentsToRead(main, page, news)) {
    const { replies: fresh } = await replies(cardId(parent));
    if (!isOpen(page)) return;
    updateSubReplies(main, parent, fresh);
  }
}

async function run()                {
  const page = thread;
  // A hidden tab catches up when it shows; a page still being drawn when it's done.
  if (busy || document.hidden || !isOpen(page) || (waiting.size === 0 && !readAgain)) return;
  busy = true;
  const news = [...waiting.values()].filter((reply) => reply.parent === page.postId || reply.root === page.postId);
  const everything = readAgain;
  waiting = new Map();
  readAgain = false;
  let nextIn = 0;
  try {
    await catchUp(page, news, everything);
    retries = 0;
  } catch {
    // Offline or refused: a few more tries, then the next reply or a reload.
    if (retries < MAX_RETRIES && isOpen(page)) {
      retries += 1;
      for (const reply of news) waiting.set(reply.id, reply);
      readAgain ||= everything;
      nextIn = RETRY_MS * retries;
    }
  } finally {
    busy = false;
    soon(nextIn);
  }
}

const runWithin = earliestTimer(() => void run(), {
  now: () => Date.now(),
  setTimeout: (handler, ms) => setTimeout(handler, ms),
  clearTimeout: (id) => clearTimeout(id          ),
});
function soon(delayMs        )       {
  if (waiting.size > 0 || readAgain) runWithin(delayMs);
}

onLive("reply", (reply) => {
  waiting.set(reply.id, reply);
  soon(Math.random() * Math.min(SPREAD_MAX_MS, reply.n * SPREAD_PER_READER_MS));
});
onLive("hello", ({ gap }) => {
  if (!gap || !isOpen(thread)) return;
  readAgain = true;
  soon(Math.random() * SPREAD_MAX_MS);
});
if (typeof document !== "undefined") document.addEventListener?.("visibilitychange", () => soon(0));

// Called once a thread's replies are on screen. Whatever arrived while the
// page was being drawn is added now.
export function startLiveReplies(page            )       {
  thread = { ...page, version: state.renderVersion };
  readAgain = false;
  retries = 0;
  watchPost(page.postId);
  soon(0);
}
