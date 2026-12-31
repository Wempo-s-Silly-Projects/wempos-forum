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

// Finding your way in a long conversation: who's in it, a list of its
// replies, jumps, a filter, what's new since last time, and the j and k keys.
import { el, isPickingWord, isTyping, jumpTo, reducedMotion, setMessage } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { device } from "../core/storage.js";
import { timeAgo } from "../core/time.js";
import { maskSpoilers } from "../shared/markdown-core.js";

const CARD = "article.post-card";
const cardsOf = (list) => [...list.children].filter((node) => node.matches(CARD));
const cardFor = (root, id) => root.querySelector(`${CARD}[data-post-id="${Number(id)}"]`);
const plainButton = (name, picture, text, click) => el("button", { type: "button", class: `button ${name}`, icon: picture, on: { click }, text });

// ---- At a glance

const LIKES_FOR_TOP = 2;
const SPOTLIGHT_MS = 1600;

/** The reply people liked most, if a few did. */
export const topReply = (replies) => replies.filter(({ likeCount }) => Number(likeCount) >= LIKES_FOR_TOP)
  .reduce((best, reply) => (best && best.likeCount >= reply.likeCount ? best : reply), null);
export const peopleIn = (posts) => new Set(posts.map(({ author }) => author?.username?.toLowerCase()).filter(Boolean)).size;

export function glance(post, replies, root, { isLong = false } = {}) {
  const top = topReply(replies);
  if (isLong && !top) return null;
  const show = () => {
    const card = cardFor(root, top.id);
    if (!card) return;
    jumpTo(card, "center");
    card.classList.add("post-spotlight");
    setTimeout(() => card.classList.remove("post-spotlight"), SPOTLIGHT_MS);
  };
  return el("div", { class: "thread-glance", role: "group", "aria-label": t("glance.label") },
    // Only some of a long thread is here, so its people can't be counted.
    !isLong && el("span", { class: "thread-glance-fact", text: tn("glance.people", peopleIn([post, ...replies])) }),
    top && plainButton("button-quiet thread-glance-top", "award", tn("glance.topReply", Number(top.likeCount), { name: top.author?.username ?? t("glance.aMember") }), show));
}

// ---- Jumps and the list of replies

const FEW = 3;
const ENOUGH_TO_LIST = 8;
const OPEN_KEY = "forum-thread-outline:u";
export const forgetOutline = () => device.removeAll(OPEN_KEY);

/** In a long thread most replies aren't on the page, so these ask the forum (thread-jumps.js). */
function farJumps(far, rootCard, { userId, userName, starterName }) {
  const button = (name, picture, text, go) => plainButton(`button-quiet ${name}`, picture, t(text), () => {
    go().then((found) => { if (!found) setMessage(t("threadJumps.nothingMember")); }, ({ message }) => setMessage(message, true));
  });
  return [
    button("latest-reply-jump", "arrow-down", "post.latestReply", far.latest),
    button("first-reply-jump", "history", "threadJumps.firstReply", far.first),
    userId && button("my-reply-jump", "person", "post.myReply", () => far.next("by", userName, true)),
    starterName && button("author-reply-jump", "user-round", "post.nextAuthorReply", () => far.next("by", starterName)),
    plainButton("button-quiet first-post-jump", "arrow-up", t("post.firstPost"), () => jumpTo(rootCard)),
  ].filter(Boolean);
}

function jumps(list, replies, rootCard, { userId, starterId }) {
  const button = (name, picture, text, find, block = "center") => plainButton(`button-quiet ${name}`, picture, t(text), () => jumpTo(find(), block));
  const by = (id) => id && replies.some(({ author }) => Number(author?.id) === Number(id));
  const enough = replies.length >= FEW;
  const withChip = (name) => cardsOf(list).filter((card) => card.querySelector(`.post-author .role-badge-${name}`));
  let last = null;
  const nextByAuthor = () => {
    const cards = withChip("op");
    last = cards[cards.indexOf(last) + 1] ?? cards[0];
    return last;
  };
  return [
    enough && button("latest-reply-jump", "arrow-down", "post.latestReply", () => cardsOf(list).at(-1)),
    by(userId) && button("my-reply-jump", "person", "post.myReply", () => withChip("you").at(-1)),
    by(starterId) && button("author-reply-jump", "user-round", "post.nextAuthorReply", nextByAuthor),
    enough && button("first-post-jump", "arrow-up", "post.firstPost", () => rootCard, "start"),
  ].filter(Boolean);
}

/** Marks the first reply you can see in the list. */
function followReading(list, entries, signal) {
  const visible = new Set();
  const watcher = new IntersectionObserver((changes) => {
    for (const { target, isIntersecting } of changes) visible[isIntersecting ? "add" : "delete"](target.dataset.postId);
    const active = entries.find(({ dataset }) => visible.has(dataset.replyId));
    for (const entry of entries) entry.classList.toggle("thread-outline-entry-active", entry === active);
  });
  for (const { dataset } of entries) {
    const card = cardFor(list, dataset.replyId);
    if (card) watcher.observe(card);
  }
  const stop = () => watcher.disconnect();
  signal.addEventListener("abort", stop);
  return stop;
}

function outline(list, replies, rootCard, options) {
  const quick = options.far ? farJumps(options.far, rootCard, options) : jumps(list, replies, rootCard, options);
  const listed = replies.length >= ENOUGH_TO_LIST;
  if (!quick.length && !listed) return null;
  const entries = listed ? replies.map(({ id, author, createdAt }) => el("button", {
    type: "button", class: "button button-quiet thread-outline-entry", data: { replyId: id },
    on: { click({ currentTarget }) {
      for (const entry of entries) entry.removeAttribute("aria-current");
      currentTarget.setAttribute("aria-current", "true");
      jumpTo(cardFor(list, id));
    } },
  }, el("span", { class: "thread-outline-author", text: author?.username ?? t("glance.aMember") }), " ",
  el("time", { class: "thread-outline-time", datetime: createdAt, text: timeAgo(createdAt) }))) : [];
  const parts = [
    quick.length > 0 && el("div", { class: "thread-outline-quick", id: "thread-outline-quick" }, quick),
    listed && el("ol", { class: "thread-outline-list", id: "thread-outline-list" }, entries.map((entry) => el("li", {}, entry))),
  ].filter(Boolean);
  const toggle = plainButton("button-quiet thread-outline-toggle", "compass", t("outline.toggle"), () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    setOpen(open);
    // Guests share a device more often, so theirs isn't kept.
    if (options.userId) device[open ? "set" : "remove"](OPEN_KEY + options.userId, "open");
  });
  const setOpen = (open) => {
    toggle.setAttribute("aria-expanded", String(open));
    for (const part of parts) part.hidden = !open;
  };
  toggle.setAttribute("aria-controls", parts.map(({ id }) => id).join(" "));
  setOpen(options.isOpen ?? (Boolean(options.userId) && device.get(OPEN_KEY + options.userId) === "open"));
  const stop = listed ? followReading(list, entries, options.signal) : () => {};
  const nav = el("nav", { class: "thread-outline", "aria-label": t("outline.label") }, toggle, parts);
  return { nav, stop };
}

// ---- Filter

const words = (query) => query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
/** Every word is in the text somewhere. Hidden spoilers don't count. */
export const matches = (body, query) => {
  const text = maskSpoilers(body).toLocaleLowerCase();
  return words(query).every((word) => text.includes(word));
};

const filters = new WeakMap();
/** New cards came in: the filter looks at them too. */
export const filterAgain = (list) => filters.get(list)?.();

function replyFilter(list) {
  const input = el("input", { type: "search", class: "reply-filter-input", "aria-label": t("replyFilter.label"), placeholder: t("replyFilter.placeholder"), autocomplete: "off" });
  const status = el("p", { class: "reply-filter-status", "aria-live": "polite", hidden: true });
  const reset = () => {
    input.value = "";
    apply();
    input.focus();
  };
  const clear = plainButton("button-quiet reply-filter-clear", "x", t("replyFilter.clear"), reset);
  function apply() {
    const active = words(input.value).length > 0;
    let out = false;
    const shown = { all: 0, found: 0 };
    // Replies to a reply go where their reply goes.
    for (const node of list.children) {
      if (node.matches(CARD)) {
        out = active && !matches(node.postBody, input.value);
        shown.all += 1;
        if (!out) shown.found += 1;
      } else if (!node.matches(".sub-replies")) continue;
      node.toggleAttribute("data-filtered-out", out);
    }
    clear.hidden = status.hidden = !active;
    status.textContent = active ? tn("replyFilter.matches", shown.found, { total: shown.all }) : "";
  }
  input.addEventListener("input", apply);
  input.addEventListener("keydown", (event) => {
    if (isPickingWord(event) || event.key !== "Escape" || !input.value) return;
    event.preventDefault();
    reset();
  });
  filters.set(list, apply);
  clear.hidden = true;
  return el("div", { class: "reply-filter", role: "search", "aria-label": t("replyFilter.label") }, input, clear, status);
}

const redraws = new WeakMap();
/** Other replies are on the page now: the list of them is made again. */
export const toolsAgain = (list) => redraws.get(list)?.();

/**
 * The bar above the replies, or null when there are only a few. far and form: the
 * jumps of a thread that's longer than the page (thread-jumps.js).
 */
export function threadTools(list, replies, rootCard, options) {
  const { far, form } = options;
  let now = outline(list, replies, rootCard, options);
  const tools = [now?.nav, far ? form : replies.length >= FEW && replyFilter(list)].filter(Boolean);
  if (far) {
    redraws.set(list, () => {
      const again = outline(list, cardsOf(list).map(({ reply }) => reply), rootCard, { ...options, isOpen: now.nav.firstElementChild.getAttribute("aria-expanded") === "true" });
      now.stop();
      now.nav.replaceWith(again.nav);
      now = again;
    });
  }
  return tools.length ? el("div", { class: "thread-tools" }, tools) : null;
}

// ---- New since last time

const SEEN_KEY = "forum-seen-replies";
const MOST_THREADS = 300;
export const forgetSeen = () => device.removeAll(SEEN_KEY);

function readSeen(key) {
  try {
    const seen = JSON.parse(device.get(key) ?? "{}");
    return seen && typeof seen === "object" && !Array.isArray(seen) ? seen : {};
  } catch {
    return {};
  }
}

/** The newest reply seen in a post, added to what's remembered; the ones not opened for longest go. */
export function addSeen(seen, postId, id, at = Date.now()) {
  const next = { ...seen, [postId]: { ...seen[postId], id: Math.max(id, seen[postId]?.id ?? 0), at } };
  return Object.fromEntries(Object.entries(next).sort(([, a], [, b]) => (b?.at ?? 0) - (a?.at ?? 0)).slice(0, MOST_THREADS));
}

const seenKey = (userId) => (userId ? `${SEEN_KEY}:u${userId}` : SEEN_KEY);

/** Where somebody was in a long thread, for next time. */
export function rememberPlace(postId, place, userId) {
  const seen = addSeen(readSeen(seenKey(userId)), postId, 0);
  device.set(seenKey(userId), JSON.stringify({ ...seen, [postId]: { ...seen[postId], place } }));
}
export const placeIn = (postId, userId) => Number(readSeen(seenKey(userId))[postId]?.place) || null;

/** Marks what's new since the last visit, and remembers this one. */
export function markNew(postId, replies, list, userId) {
  const key = seenKey(userId);
  const seen = readSeen(key);
  const last = seen[postId]?.id;
  device.set(key, JSON.stringify(addSeen(seen, postId, Math.max(0, ...replies.map(({ id }) => id)))));
  const fresh = Number.isFinite(last) && list ? cardsOf(list).filter(({ dataset }) => Number(dataset.postId) > last) : [];
  if (!fresh.length) return;
  for (const card of fresh) {
    card.classList.add("post-new");
    card.querySelector(".post-header").append(el("span", { class: "new-chip", text: t("catchUp.newChip") }));
  }
  const divider = el("div", { class: "catch-up-divider", text: t("catchUp.divider") });
  fresh[0].before(divider);
  list.before(plainButton("button-secondary catch-up-jump", "arrow-down", tn("catchUp.jump", fresh.length), () => jumpTo(divider)));
}

// ---- j and k

const STEPS = { j: 1, k: -1 };

/** j goes to the next post and k to the one before, once the keyboard is on one. */
export function stepKeys(root, boxes) {
  const onKey = (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isTyping(event.target)) return;
    const step = STEPS[event.key.toLowerCase()];
    const here = event.target.closest(CARD);
    if (!step || !here) return;
    const cards = [...root.querySelectorAll(CARD)].filter((card) => card === here || !card.closest("[hidden], [data-filtered-out]"));
    const next = cards[cards.indexOf(here) + step];
    if (!next) return;
    event.preventDefault();
    jumpTo(next);
  };
  for (const box of boxes) box?.addEventListener("keydown", onKey);
}

// ---- How far you are

/** How much of the page is above the top of the window, in percent; null when it all fits. */
export function readSoFar({ top, height }, windowHeight) {
  const toScroll = height - windowHeight;
  return toScroll > 0 ? Math.min(100, Math.max(0, (-top / toScroll) * 100)) : null;
}

/** The thin line at the top of the window. It goes when the page does. */
export function readingLine(root, signal) {
  const bar = el("div", { class: `reading-progress${reducedMotion() ? " reading-progress-still" : ""}`, role: "none", "aria-hidden": "true" });
  let frame = 0;
  const paint = () => {
    frame = 0;
    const part = readSoFar(root.getBoundingClientRect(), innerHeight);
    bar.hidden = part === null;
    bar.style.width = `${(part ?? 0).toFixed(2)}%`;
  };
  const soon = () => { frame ||= requestAnimationFrame(paint); };
  document.body.append(bar);
  addEventListener("scroll", soon, { passive: true, signal });
  addEventListener("resize", soon, { passive: true, signal });
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    bar.remove();
  });
  paint();
}

/** Other posts to read, under the last reply. */
export const suggestions = (posts) => el("section", { class: "suggested-topics" }, el("h2", { icon: "newspaper", text: t("suggestedTopics.title") }),
  el("ul", { class: "suggested-topics-list" }, posts.map(({ id, excerpt, author }) => el("li", {},
    el("a", { href: `/posts/${Number(id)}`, text: excerpt?.trim() || t("suggestedTopics.untitled") }),
    author && [" ", el("span", { class: "suggested-topics-by", text: t("suggestedTopics.by", { name: author }) })]))));
