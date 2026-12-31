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

// The part of a long thread that's on the page. Only the replies near where
// you are stay; more come with the buttons at both ends or with a jump
// (thread-jumps.js), and only then do the ones far away leave. Never while
// somebody just reads: a screen reader's own place isn't the page's focus.
import { api } from "../core/api.js";
import { el, jumpTo, reducedMotion, setMessage } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { announce, cardId, cardOf, finishReplies, listOf, markStarter, repliesText, replyCards, subReplies, subRepliesOf } from "./reply-cards.js";
import { toolsAgain } from "./thread-tools.js";

export const AT_ONCE = 40;
const MOST_ON_PAGE = 120;
const LIT_MS = 2400;
const CARD = "article.post-card";

// What's known about a box of replies: { before, after }, the ids to go on
// from at both ends (null: nothing there), and the replies taken off the page
// with something half-written in them.
const boxes = new WeakMap();
const known = (box) => boxes.get(box) ?? { before: null, after: null, parked: new Map() };
export const edgesOf = (box) => known(box);

const parentOf = (box) => Number(box.dataset.repliesFor ?? box.dataset.subRepliesFor);
const isMain = (box) => box.matches(".replies-list");
const pageOf = (box) => box.closest("#main-content") ?? document;
export const cardsIn = (box) => [...box.children].filter((node) => node.matches(CARD));

// ---- The two buttons

const EDGES = Object.freeze({
  before: { action: "load-older-replies", icon: "history", text: "post.loadOlderReplies" },
  after: { action: "load-newer-replies", icon: "arrow-down", text: "threadJumps.newer" },
});

const edgeButton = (box, side) => pageOf(box).querySelector(`[data-action="${EDGES[side].action}"][data-post-id="${parentOf(box)}"]`);

function drawEdge(box, side) {
  const from = known(box)[side];
  const there = edgeButton(box, side);
  if (from === null) {
    // The keyboard goes on from the replies that just came.
    if (there && there === document.activeElement) jumpTo(cardsIn(box).at(side === "before" ? 0 : -1), "nearest");
    there?.remove();
    return;
  }
  if (there) {
    there.dataset[side] = from;
    return;
  }
  const { action, icon, text } = EDGES[side];
  const button = el("button", { type: "button", class: "button button-secondary replies-edge", icon, data: { action, postId: parentOf(box), [side]: from }, text: t(text) });
  // Around the list of the post itself, and inside the box of replies to a reply.
  if (isMain(box)) box[side](button);
  else box[side === "before" ? "prepend" : "append"](button);
}

/** Tells a screen reader which one of how many this is; -1 when there's more than what's on the page. */
function number(box) {
  const { before, after } = known(box);
  const cards = cardsIn(box);
  const size = before === null && after === null ? cards.length : -1;
  cards.forEach((card, index) => {
    card.setAttribute("aria-posinset", String(index + 1));
    card.setAttribute("aria-setsize", String(size));
  });
}

/** Says what's left at the ends of a box that's on the page. */
export function setEdges(box, { before = known(box).before, after = known(box).after }) {
  boxes.set(box, { ...known(box), before, after });
  for (const side of Object.keys(EDGES)) drawEdge(box, side);
  number(box);
}

// ---- Coming and going

/** A card with what hangs on it: its replies, and the box somebody is writing in. */
function units(box) {
  const all = [];
  for (const node of box.children) {
    if (node.matches(CARD)) all.push([node]);
    else if (!node.matches(".replies-edge")) all.at(-1)?.push(node);
  }
  return all;
}

const isWriting = (unit) => unit.some((node) => [...node.querySelectorAll("textarea")].some(({ value }) => value.trim() !== ""));

/** Takes these off the page. Half-written words wait in memory, exactly as they were. */
function takeOff(box, gone) {
  const { parked } = known(box);
  for (const unit of gone) {
    if (isWriting(unit)) parked.set(cardId(unit[0]), unit);
    for (const node of unit) node.remove();
  }
}

function putOn(box, replies, add) {
  const { parked } = known(box);
  const nodes = replies.flatMap((reply) => {
    const unit = parked.get(reply.id);
    parked.delete(reply.id);
    return unit ?? (isMain(box) ? replyCards([reply], parentOf(box)) : [...subReplies(parentOf(box), [reply]).children]);
  });
  add(nodes);
  return nodes.filter((node) => node.matches(CARD));
}

function finish(box, cards, replies) {
  const root = pageOf(box);
  if (isMain(box)) {
    finishReplies(box, cards, replies, cardOf(root, parentOf(box)));
    toolsAgain(box);
    unsentButton(box);
  } else markStarter(box, replies, box.closest(".replies-list")?.dataset.starterId);
  announce(box);
}

/** Changes the page while `node` stays where it is on the screen. */
function holdStill(node, change) {
  const before = node?.getBoundingClientRect().top;
  change();
  if (node?.isConnected) scrollBy({ top: node.getBoundingClientRect().top - before, behavior: "instant" });
}

/** The way back to an answer that left the page half-written. */
function unsentButton(box) {
  const root = pageOf(box);
  root.querySelector(".unsent-reply-jump")?.remove();
  const [id] = known(box).parked.keys();
  if (id === undefined) return;
  box.before(el("button", { type: "button", class: "button button-secondary unsent-reply-jump", icon: "pencil", on: { click: () => goToReply(root, parentOf(box), id).catch(({ message }) => setMessage(message, true)) }, text: t("threadJumps.unsent") }));
}

const boxOf = (button) => listOf(document.querySelector("#main-content"), button.dataset.postId) ?? subRepliesOf(document.querySelector("#main-content"), button.dataset.postId);

async function loadMore(button, side) {
  const box = boxOf(button);
  if (!box) throw new Error(t("post.replyListGone"));
  if (box.ariaBusy === "true") return;
  box.ariaBusy = "true";
  try {
    const isOlder = side === "before";
    const answer = await api(`/api/posts/${parentOf(box)}/replies?${side}=${button.dataset[side]}&limit=${AT_ONCE}`);
    if (!box.isConnected) return;
    const held = cardsIn(box).at(isOlder ? 0 : -1);
    let cards = [];
    holdStill(held, () => {
      cards = putOn(box, answer.replies, (nodes) => {
        const inside = box.querySelector(`:scope > .replies-edge[data-${side}]`);
        if (isOlder) (inside ? inside.after(...nodes) : box.prepend(...nodes));
        else (inside ? inside.before(...nodes) : box.append(...nodes));
      });
      const all = units(box);
      const extra = Math.max(0, all.length - MOST_ON_PAGE);
      if (extra) takeOff(box, isOlder ? all.slice(-extra) : all.slice(0, extra));
      const left = cardsIn(box);
      setEdges(box, isOlder
        ? { before: answer.nextBefore, ...(extra ? { after: cardId(left.at(-1)) } : {}) }
        : { after: answer.nextAfter, ...(extra ? { before: cardId(left[0]) } : {}) });
      finish(box, cards, answer.replies);
    });
    setMessage(tn("threadJumps.added", cards.length));
  } finally {
    box.ariaBusy = "false";
  }
}

/** Puts another part of the thread in the place of this one. */
function showWindow(box, { replies, nextBefore, nextAfter }) {
  const stays = new Map(units(box).filter((unit) => replies.some(({ id }) => id === cardId(unit[0]))).map((unit) => [cardId(unit[0]), unit]));
  takeOff(box, units(box).filter((unit) => !stays.has(cardId(unit[0]))));
  const fresh = replies.filter(({ id }) => !stays.has(id));
  const { parked } = known(box);
  for (const [id, unit] of stays) parked.set(id, unit);
  const inside = box.querySelector(":scope > .replies-edge[data-after]");
  putOn(box, replies, (nodes) => (inside ? inside.before(...nodes) : box.append(...nodes)));
  setEdges(box, { before: nextBefore, after: nextAfter });
  finish(box, cardsIn(box).filter((card) => fresh.some(({ id }) => id === cardId(card))), fresh);
}

// ---- Replies to a reply

/** Opens the box of replies under a reply, around one of them if it's given. */
export async function openSubReplies(root, parentId, aroundId = null) {
  const card = cardOf(root, parentId);
  if (!card) return null;
  const answer = await api(`/api/posts/${parentId}/replies${aroundId === null ? "" : `?around=${aroundId}`}`);
  const there = subRepliesOf(root, parentId);
  const box = there ?? subReplies(parentId, answer.replies);
  if (there) {
    there.hidden = false;
    showWindow(there, answer);
  } else {
    // After the box you're writing in, if there's one.
    card.after(box);
    setEdges(box, { before: answer.nextBefore, after: answer.nextAfter ?? null });
    markStarter(box, answer.replies, listOf(root, root.querySelector(".replies-list")?.dataset.repliesFor)?.dataset.starterId);
    announce(box);
  }
  const button = card.querySelector("[data-action='expand-sub-replies']");
  if (button) {
    if (answer.nextBefore === null && (answer.nextAfter ?? null) === null) button.dataset.replyCount = answer.replies.length;
    button.setAttribute("aria-expanded", "true");
    button.textContent = repliesText(Number(button.dataset.replyCount), true);
  }
  return box;
}

// ---- Going to a reply

/** Lights a reply up for a moment and puts the keyboard on it. */
export function land(card, { isFar = false } = {}) {
  if (isFar) card.scrollIntoView({ behavior: "instant", block: "center" });
  jumpTo(card, "center");
  const lit = ["reply-target", ...(reducedMotion() ? [] : ["reply-target-fade"])];
  card.classList.add(...lit);
  setTimeout(() => card.classList.remove(...lit), LIT_MS);
}

const isOnPage = (card) => card && !card.closest("[hidden], [data-filtered-out]");

/** Shows an answer of a jump: its window, and the replies under a reply when that's where it leads. */
export async function showAnswer(root, postId, answer, { isQuiet = false } = {}) {
  const box = listOf(root, postId);
  const { target } = answer;
  if (!box || !target) return null;
  const isHere = Boolean(cardOf(box, target.under ?? target.id));
  if (!isHere) showWindow(box, answer);
  if (target.under !== null && !isOnPage(cardOf(box, target.id))) await openSubReplies(root, target.under, target.id);
  const card = cardOf(box, target.id);
  if (!isOnPage(card)) return null;
  if (isQuiet) card.scrollIntoView({ behavior: "instant", block: "center" });
  else land(card, { isFar: !isHere });
  return card;
}

/** Goes to this reply, from anywhere in the thread. Answers its card, or null when there's nothing to go to. */
export async function goToReply(root, postId, id) {
  const card = cardOf(root, id);
  if (isOnPage(card) && listOf(root, postId)?.contains(card)) {
    land(card);
    return card;
  }
  return showAnswer(root, postId, await api(`/api/posts/${postId}/replies?around=${id}`));
}

/** Goes to the newest replies. */
export async function goToEnd(root, postId) {
  const box = listOf(root, postId);
  const isFar = known(box).after !== null;
  if (isFar) {
    const { replies, nextBefore } = await api(`/api/posts/${postId}/replies?limit=${AT_ONCE}`);
    if (!replies.length) return null;
    showWindow(box, { replies, nextBefore, nextAfter: null });
  }
  const card = cardsIn(box).at(-1);
  if (card) land(card, { isFar });
  return card ?? null;
}

export const ACTIONS = {
  "load-older-replies": (button) => loadMore(button, "before"),
  "load-newer-replies": (button) => loadMore(button, "after"),
};
