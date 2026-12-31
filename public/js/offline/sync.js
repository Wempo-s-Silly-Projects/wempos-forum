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

// Keeps the saved posts and the waiting replies in step with who's signed in
// and with the forum, and draws them when a page can't load.
import { api } from "../core/api.js";
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { forgetAuthor, forgetOffline, recheckThreads, saveThread, savedThread, savedThreads, setOwner } from "../core/offline-store.js";
import { discardReply, isNetworkFailure, sendWaiting, waitingReplies } from "../core/outbox.js";
import { rerender } from "../core/router.js";
import { state } from "../core/state.js";
import { postCard } from "../read/post-card.js";
import { savedList, savedPost, waitingCards } from "./view.js";

// Coming back to the tab asks the forum again at most this often.
const RECHECK_MS = 5 * 60 * 1000;

let member; // undefined until the first answer about who's here
let isFollowed = Promise.resolve();
let checkedAt = 0;
let running = null;
let isSavedCopy = false;

/** After every answer about who's signed in. */
export function follow(userId) {
  if (userId === member) return;
  member = userId;
  checkedAt = 0;
  isFollowed = setOwner(userId);
  if (userId !== null) catchUp();
}

export function forget() {
  member = undefined;
  isFollowed = forgetOffline();
  return isFollowed;
}

/** The post page keeps what it just drew. */
export async function keep(post) {
  isSavedCopy = false;
  await isFollowed;
  await saveThread(post);
}

export async function forgetTheirs(userId) {
  await isFollowed;
  await forgetAuthor(userId);
}

// ---- With a line

/** The forum may answer for some and name the ones to ask for `later`. */
export async function askForum(threads) {
  const found = [];
  for (let left = threads; left.length;) {
    const { threads: answered, later = [] } = await api("/api/posts/still-visible", { method: "POST", body: { threads: left }, idempotent: true });
    found.push(...answered);
    if (later.length >= left.length) throw new Error("the forum looked at nothing");
    left = left.filter(({ id }) => later.includes(id));
  }
  return { threads: found };
}
const sendReply = ({ key, targetId, body }) => api(`/api/posts/${targetId}/replies`, { method: "POST", body: { body }, idempotencyKey: key, retry: false });

async function recheck(isGlance) {
  if (isGlance && Date.now() - checkedAt < RECHECK_MS) return;
  await recheckThreads(askForum);
  checkedAt = Date.now();
}

async function run(isGlance) {
  await isFollowed;
  // Asked again next time.
  await recheck(isGlance).catch(() => {});
  const sent = await sendWaiting(sendReply);
  const { name, id } = state.page ?? {};
  const isOnPage = name === "post" && sent.some(({ threadId }) => threadId === id);
  if (isSavedCopy || isOnPage) await rerender();
  else if (name === "post") await refillWaiting(id);
  if (sent.length) setMessage(t("offline.repliesSent"));
}

/** Drops what may not be read any more, then sends what waits. One at a time. isGlance: only somebody looking at the tab. */
export function catchUp({ isGlance = false } = {}) {
  if (!navigator.onLine) return null;
  running ??= run(isGlance).finally(() => { running = null; });
  return running;
}

// ---- On the page

async function drawWaiting(box, threadId) {
  const items = await waitingReplies(threadId);
  box.replaceChildren(...waitingCards(items, async ({ key }) => {
    await discardReply(key);
    await drawWaiting(box, threadId);
  }));
}

/** The replies that still wait, above the box to answer in. */
export async function fillWaiting(box, threadId) {
  box.dataset.waitingFor = threadId;
  await isFollowed;
  await drawWaiting(box, threadId);
}

// One may have been refused since it was drawn.
async function refillWaiting(threadId) {
  const box = document.querySelector(`[data-waiting-for="${Number(threadId)}"]`);
  if (box) await drawWaiting(box, threadId);
}

/** A page that couldn't load without a line: a post draws its saved copy, home the list of them. Answers true when it did. */
export async function drawInstead({ main, route, user, error, signal }) {
  if (!user || !["post", "home"].includes(route.name) || !isNetworkFailure(error)) return false;
  await isFollowed;
  const saved = route.name === "post" ? await savedThread(route.id) : null;
  const threads = saved ? [] : await savedThreads();
  if (signal.aborted) return true;
  isSavedCopy = true;
  signal.addEventListener("abort", () => { isSavedCopy = false; });
  if (!saved) {
    main.replaceChildren(...savedList(threads, { isMissing: route.name === "post" }));
    return true;
  }
  const box = document.createElement("div");
  main.replaceChildren(...savedPost(saved, (post) => postCard(post, { viewer: user })), box);
  await fillWaiting(box, saved.id);
  return true;
}
