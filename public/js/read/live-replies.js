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

// New replies show up while you read. The live connection says that something
// was written; what it says is read here the normal way, so nobody sees more
// than the page would show them.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { el } from "../core/dom.js";
import { onLive, watchPost } from "../core/live.js";
import { announce, cardId, cardOf, finishReplies, listOf, markStarter, repliesText, replyCards, replyList, subReplies, subRepliesOf } from "./reply-cards.js";

// Everybody with the page open hears it at once; they don't all ask at once.
const SPREAD_PER_READER_MS = 20;
const SPREAD_MOST_MS = 5_000;
const MOST_PAGES = 5;
const MOST_PARENTS = 5;
const RETRY_MS = 5_000;
const MOST_RETRIES = 3;

/** What to add: not on the page yet, and not older than what "load older replies" still brings. */
export function missingReplies(fresh, shown, hasOlder) {
  const oldest = shown.length && hasOlder ? Math.min(...shown) : 0;
  return fresh.filter(({ id }) => id > oldest && !shown.includes(id));
}

/** One timer: whoever wants it soonest wins. */
export function soonest(run) {
  let timer = null;
  let due = 0;
  return (ms) => {
    const at = Date.now() + ms;
    if (timer !== null && at >= due) return;
    clearTimeout(timer);
    due = at;
    timer = setTimeout(() => {
      timer = null;
      run();
    }, ms);
  };
}

const read = (postId, before) => api(`/api/posts/${postId}/replies${before ? `?before=${before}` : ""}`);

/** The newest replies, back to the ones on the page. */
async function newest(postId, shown) {
  let page = await read(postId);
  let all = page.replies;
  for (let pages = 1; pages < MOST_PAGES && page.nextBefore && all[0]?.id > shown; pages += 1) {
    page = await read(postId, page.nextBefore);
    all = [...page.replies, ...all];
  }
  return all;
}

/** Changes the page without moving the box somebody is writing in. */
function keepWriting(change) {
  const box = document.activeElement;
  if (!box?.closest("form")) {
    change();
    return;
  }
  const before = box.getBoundingClientRect().top;
  change();
  // Some cards only get their height a frame later.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const moved = box.isConnected ? box.getBoundingClientRect().top - before : 0;
    if (Math.abs(moved) > 1) scrollBy(0, moved);
  }));
}

function addReplies(page, fresh) {
  const { main, postId } = page;
  const shown = [...listOf(main, postId)?.children ?? []].map(cardId).filter(Boolean);
  const missing = missingReplies(fresh, shown, Boolean(main.querySelector("[data-action='load-older-replies']")));
  if (!missing.length) return;
  const list = listOf(main, postId) ?? replyList(page);
  // The first reply takes the place of "no replies yet".
  if (!list.isConnected) page.emptyNote?.replaceWith(list);
  const cards = replyCards(missing, postId);
  keepWriting(() => {
    for (const card of cards) {
      const next = [...list.children].find((node) => cardId(node) > cardId(card));
      if (next) next.before(card);
      else list.append(card);
    }
    finishReplies(list, cards, missing, cardOf(main, postId));
  });
  announce(list);
  emit("replies-added", list);
}

function addSubReplies(page, parent, fresh) {
  if (!fresh.length) return;
  const id = cardId(parent);
  let button = parent.querySelector("[data-action='expand-sub-replies']");
  if (!button) {
    button = el("button", { type: "button", class: "button button-quiet", icon: "messages-square", "aria-expanded": "false", data: { action: "expand-sub-replies", postId: id } });
    const [row, more] = [parent.querySelector(":scope > .post-actions"), parent.querySelector(":scope > .post-actions > .post-more")];
    row.insertBefore(button, more);
  }
  const group = subRepliesOf(page.main, id);
  button.dataset.replyCount = fresh.length;
  button.textContent = repliesText(fresh.length, Boolean(group && !group.hidden));
  const missing = group ? missingReplies(fresh, [...group.children].map(cardId), false) : [];
  if (!missing.length) return;
  keepWriting(() => {
    group.querySelector(":scope > .empty-state")?.remove();
    group.append(...subReplies(id, missing).children);
  });
  markStarter(group, missing, page.starterId);
  announce(group);
}

async function catchUp(page, news, everything) {
  const { main, postId, signal } = page;
  const isNew = ({ id }) => !cardOf(main, id);
  if (everything || news.some((reply) => reply.parent === postId && isNew(reply))) {
    const shown = [...listOf(main, postId)?.children ?? []].map(cardId);
    const fresh = await newest(postId, Math.max(0, ...shown));
    if (signal.aborted) return;
    addReplies(page, fresh);
  }
  const parents = [...new Set(news.filter((reply) => reply.parent !== postId && isNew(reply)).map(({ parent }) => parent))].slice(-MOST_PARENTS);
  for (const parent of parents.map((id) => cardOf(main, id)).filter(Boolean)) {
    const { replies } = await read(cardId(parent));
    if (signal.aborted) return;
    addSubReplies(page, parent, replies);
  }
}

// ---- When

let page = null;
let waiting = new Map();
let readAll = false;
let busy = false;
let retries = 0;
let pausedUntil = 0;

const isOpen = () => page !== null && !page.signal.aborted;
const hasWork = () => waiting.size > 0 || readAll;
const later = soonest(work);
function soon(ms) {
  if (hasWork()) later(Math.max(ms, pausedUntil - Date.now()));
}

async function work() {
  // A tab in the background catches up when it's looked at.
  if (busy || document.hidden || !isOpen() || !hasWork()) return;
  busy = true;
  const [here, everything] = [page, readAll];
  const news = [...waiting.values()].filter(({ parent, root }) => [parent, root].includes(here.postId));
  waiting = new Map();
  readAll = false;
  try {
    await catchUp(here, news, everything);
    retries = 0;
  } catch {
    if (retries < MOST_RETRIES && !here.signal.aborted) {
      retries += 1;
      for (const reply of news) waiting.set(reply.id, reply);
      readAll ||= everything;
      pausedUntil = Date.now() + RETRY_MS * retries;
    }
  }
  busy = false;
  soon(0);
}

onLive("reply", (reply) => {
  waiting.set(reply.id, reply);
  soon(Math.random() * Math.min(SPREAD_MOST_MS, reply.n * SPREAD_PER_READER_MS));
});
onLive("hello", ({ gap }) => {
  if (!gap || !isOpen()) return;
  readAll = true;
  soon(Math.random() * SPREAD_MOST_MS);
});

/** page: { main, postId, starterId, locked, emptyNote, signal } */
export function followReplies(opened) {
  page = opened;
  // A reply that was announced while the page loaded is still waiting.
  readAll = false;
  retries = 0;
  pausedUntil = 0;
  watchPost(opened.postId);
  document.addEventListener("visibilitychange", () => soon(0), { signal: opened.signal });
  soon(0);
}
