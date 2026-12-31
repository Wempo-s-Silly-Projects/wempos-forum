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

// Sends what waits (core/outbox.js) when there's a line, and draws it: replies
// in their thread, everything else in a box on top, a note on each card.
import { api, setCsrfToken } from "../core/api.js";
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { currentOwner, recheckThreads, savedThread, savedThreads } from "../core/offline-store.js";
import { isNetworkFailure, sendWaiting, tidy, waiting } from "../core/outbox.js";
import { rerender } from "../core/router.js";
import { state } from "../core/state.js";
import { reportWaited } from "../core/telemetry.js";
import { postCard } from "../read/post-card.js";
import { lineActions } from "./line.js";
import { markCards } from "./marks.js";
import { followed } from "./sync.js";
import { savedList, savedPost, waitingBox, waitingCards } from "./view.js";

// Coming back to the tab asks the forum again at most this often.
const RECHECK_MS = 5 * 60 * 1000;
// Something still waits although there's a line: later and later.
const FIRST_RETRY_MS = 60_000;
const LAST_RETRY_MS = 15 * 60_000;
const CHANGES_PAGE = ["post", "reply", "edit", "delete"];

let checkedFor = null; // whose things were looked at since this page opened
let checkedAt = 0;
let running = null;
let isSavedCopy = false;
let drawing = 0;
let retry = { timer: 0, wait: FIRST_RETRY_MS };

// ---- With a line

const askForum = (threads) => api("/api/posts/still-visible", { method: "POST", body: { threads }, idempotent: true });
// The timer tries again, so api() needn't.
const send = (path, options = {}) => api(path, { ...options, retry: false });

async function recheck(isGlance) {
  if (isGlance && checkedFor === currentOwner() && Date.now() - checkedAt < RECHECK_MS) return;
  // Without its key nothing can wait, so that isn't kept waiting itself.
  await Promise.all([tidy(api), recheckThreads(askForum)]);
  checkedFor = currentOwner();
  checkedAt = Date.now();
}

/** The session was renewed since this page opened? True when it's still the same member, so it can go on. */
async function isStillHere() {
  const session = await api("/api/session").catch(() => null);
  if (!session?.user || session.user.id !== state.user?.id) return false;
  setCsrfToken(session.csrfToken);
  return true;
}

async function sendAll() {
  const results = await sendWaiting(send);
  if (results.at(-1)?.outcome !== "signed-out" || !await isStillHere()) return results;
  return [...results.slice(0, -1), ...await sendWaiting(send)];
}

/** Somebody who's writing isn't disturbed. */
const isWriting = () => {
  const { activeElement: field } = document;
  return Boolean(document.querySelector(".edit-composer")) || (field?.matches("textarea, input:not([type=checkbox], [type=radio])") && field.value !== "");
};

function isAboutThisPage({ item, answer }) {
  const { name, id } = state.page ?? {};
  if (!CHANGES_PAGE.includes(item.kind)) return false;
  return ["home", "category"].includes(name) || (name === "post" && [item.threadId, item.target, item.madeId, answer?.id].includes(id));
}

function tellHowItWent(results) {
  const count = (outcome) => results.filter((result) => result.outcome === outcome).length;
  if (count("refused")) setMessage(t("offline.someRefused"), true);
  else if (count("signed-out")) setMessage(t("offline.signInAgain"), true);
  else if (count("sent")) setMessage(t("offline.allSent"));
}

async function run(isGlance) {
  await followed();
  // Asked again next time.
  await recheck(isGlance).catch(() => {});
  const results = await sendAll();
  const sent = results.filter(({ outcome }) => outcome === "sent");
  reportWaited("WAIT_SENT", sent.length);
  if (sent.length) retry.wait = FIRST_RETRY_MS;
  if (isSavedCopy || (sent.some(isAboutThisPage) && !isWriting())) await rerender();
  await drawLine();
  tellHowItWent(results);
}

/** Drops what may not be read any more, then sends what waits. One at a time. isGlance: only somebody looking at the tab. */
export function catchUp({ isGlance = false } = {}) {
  if (!navigator.onLine) return null;
  running ??= run(isGlance).finally(() => { running = null; });
  return running;
}

function tryLater(items) {
  clearTimeout(retry.timer);
  if (!items.some((item) => item.state === "waiting")) {
    retry = { timer: 0, wait: FIRST_RETRY_MS };
    return;
  }
  const { wait } = retry;
  retry = { timer: setTimeout(() => catchUp({ isGlance: true }), wait), wait: Math.min(wait * 2, LAST_RETRY_MS) };
}

// ---- On the page

const actions = lineActions({
  redraw: async () => {
    await drawLine();
    catchUp({ isGlance: true });
  },
  dropped: (count) => reportWaited("WAIT_DROPPED", count),
  failed: (text) => setMessage(text, true),
});

const isInThread = (items, threadId) => (item) => {
  const top = items.find(({ key }) => key === item.target);
  return item.threadId === threadId && (item.kind === "reply" || Boolean(top));
};

/** Draws what waits: replies in their thread, everything else in a box on top, and a note on each card. */
export async function drawLine() {
  drawing += 1;
  const turn = drawing;
  await followed();
  const items = await waiting();
  if (turn !== drawing) return; // the next one knows more
  const main = document.querySelector("#main-content");
  if (!main) return;
  tryLater(items);
  // Somebody is typing in one of these.
  if (main.querySelector(".pending-reply textarea")) return;
  const box = main.querySelector("[data-waiting-for]");
  const here = box ? items.filter(isInThread(items, Number(box.dataset.waitingFor))) : [];
  box?.replaceChildren(...waitingCards(here, actions));
  main.querySelector(":scope > .waiting-box")?.remove();
  main.prepend(...waitingBox(items.filter((item) => !here.includes(item)), actions));
  markCards(main, items);
}

/** After every page. The first one for a member also asks the forum. */
export async function afterPage() {
  await drawLine();
  if (checkedFor !== currentOwner()) catchUp({ isGlance: true });
}

/** The replies that still wait, above the box to answer in. */
export async function fillWaiting(box, threadId) {
  box.dataset.waitingFor = threadId;
  await drawLine();
}

/** New cards on the page: more replies, an older page of posts. */
export async function markNew(root) {
  await followed();
  const items = await waiting();
  if (items.length) markCards(root, items);
}

/** A page that couldn't load without a line: a post draws its saved copy, home the list of them. Answers true when it did. */
export async function drawInstead({ main, route, user, error, signal }) {
  if (!user || !["post", "home"].includes(route.name) || !isNetworkFailure(error)) return false;
  await followed();
  const saved = route.name === "post" ? await savedThread(route.id) : null;
  const threads = saved ? [] : await savedThreads();
  if (signal.aborted) return true;
  isSavedCopy = true;
  signal.addEventListener("abort", () => { isSavedCopy = false; });
  if (!saved) {
    main.replaceChildren(...savedList(threads, { isMissing: route.name === "post" }));
    await drawLine();
    return true;
  }
  const box = document.createElement("div");
  main.replaceChildren(...savedPost(saved, (post) => postCard(post, { viewer: user })), box);
  await fillWaiting(box, saved.id);
  return true;
}
