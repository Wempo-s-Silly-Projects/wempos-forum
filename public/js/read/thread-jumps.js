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

// Jumps in a thread that's too long to be on the page at once: to a word, a
// member's replies, a date, the first or the newest reply, and to where you
// left off. The forum finds the place (api/thread-jumps.js), and
// thread-window.js puts it on the page.
import { api } from "../core/api.js";
import { el, isPickingWord, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { timeAgo } from "../core/time.js";
import { cardId, listOf, repliesTo } from "./reply-cards.js";
import { rememberPlace } from "./thread-tools.js";
import { cardsIn, goToEnd, goToReply, showAnswer } from "./thread-window.js";

const HIT = "thread-jump-hit";
const READ_AFTER_MS = 1000;
const SECOND = 1000;

const pathOf = (postId, query) => `/api/posts/${postId}/replies?${new URLSearchParams(query)}`;

/** The reply you're reading: the first one in the window that isn't above it, or null when you're not at the replies. */
export function readingNow(list) {
  const middle = innerHeight / 2;
  const seen = cardsIn(list).map((card) => ({ card, box: card.getBoundingClientRect() })).filter(({ box }) => box.bottom > 0 && box.top < innerHeight);
  const best = seen.find(({ box }) => box.top <= middle && box.bottom >= middle) ?? seen[0];
  return best ? cardId(best.card) : null;
}

/** The seconds a day starts at where the reader is, from "2026-12-31"; null when it isn't a day. */
export function dayStart(text) {
  const parts = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? Math.max(0, Math.floor(date.getTime() / SECOND)) : null;
}
const dayOf = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

/** Marks a word on a card without changing the card. Older browsers just don't. */
function markWord(card, word) {
  const highlights = globalThis.CSS?.highlights;
  highlights?.delete(HIT);
  if (!highlights || !card || !word) return;
  const wanted = word.toLowerCase();
  const ranges = [];
  for (const body of card.querySelectorAll(".post-body")) {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.data.toLowerCase();
      if (text.length !== node.data.length) continue;
      for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
        const range = new Range();
        range.setStart(node, at);
        range.setEnd(node, at + wanted.length);
        ranges.push(range);
      }
    }
  }
  if (ranges.length) highlights.set(HIT, new globalThis.Highlight(...ranges));
}

/** Keeps the place in the address, so reload, back and a copied link all lead here. */
function keepInAddress(id) {
  const hash = `#reply-${id}`;
  if (location.hash === hash) history.replaceState({ ...history.state, place: id }, "");
  else history.pushState({ place: id }, "", hash);
}

/** Everything that jumps on one page. Each answers the card it went to, or null. */
export function jumpsOn(root, postId) {
  const list = () => listOf(root, postId);
  let last = null; // { asked, id }: the same question again goes on from there

  const arrive = (card) => {
    if (card) keepInAddress(cardId(card));
    return card;
  };
  const ask = async (query) => {
    const answer = await api(pathOf(postId, query));
    return answer.target ? { answer, card: await showAnswer(root, postId, answer) } : null;
  };

  /** kind: "by" or "word". From where you are, and once around when that end has none. */
  async function next(kind, text, isBack = false) {
    const asked = `${kind}:${text}`;
    const from = last?.asked === asked ? last.id : readingNow(list());
    const dir = isBack ? { dir: "prev" } : {};
    const found = (from !== null && await ask({ [kind]: text, ...dir, past: from })) || null;
    const again = found ? null : await ask({ [kind]: text, ...dir });
    const there = found ?? again;
    if (!there?.card) return null;
    last = { asked, id: there.answer.target.id };
    markWord(there.card, kind === "word" ? text : "");
    arrive(there.card);
    return { card: there.card, isAround: Boolean(again) && from !== null };
  }

  return {
    next,
    day: async (seconds) => arrive((await ask({ at: seconds }))?.card ?? null),
    first: async () => arrive((await ask({ at: 0 }))?.card ?? null),
    latest: async () => arrive(await goToEnd(root, postId)),
    reply: async (id) => arrive(await goToReply(root, postId, id)),
  };
}

// ---- The form

const KINDS = Object.freeze({
  word: { type: "search", label: "threadJumps.wordField", nothing: "threadJumps.nothingWord" },
  by: { type: "text", label: "threadJumps.memberField", nothing: "threadJumps.nothingMember" },
  at: { type: "date", label: "threadJumps.dateField", nothing: "post.noReplies" },
});

const whereNow = (card) => t("threadJumps.landed", { name: card.reply?.author?.username ?? t("glance.aMember"), when: timeAgo(card.reply?.createdAt) });

/** The bar above a long thread. startedAt: when the post was written. */
export function jumpForm(jumps, { startedAt }) {
  const kind = el("select", { class: "thread-jump-kind", name: "kind", "aria-label": t("threadJumps.kind") },
    [["word", "threadJumps.word"], ["by", "threadJumps.member"], ["at", "threadJumps.date"]].map(([value, text]) => el("option", { value, text: t(text) })));
  const input = el("input", { class: "thread-jump-input", name: "what", required: true, autocomplete: "off", autocapitalize: "none", spellcheck: "false" });
  const status = el("p", { class: "thread-jump-status", role: "status" });
  const back = el("button", { type: "button", class: "button button-secondary thread-jump-back", icon: "arrow-up", text: t("threadJumps.previous") });
  const go = el("button", { type: "submit", class: "button button-secondary thread-jump-go", icon: "arrow-down" });
  const form = el("form", { class: "thread-jump", role: "search", "aria-label": t("threadJumps.label") }, kind, input, back, go, status);

  function setKind() {
    const { type, label } = KINDS[kind.value];
    const isDay = kind.value === "at";
    input.value = "";
    input.type = type;
    input.setAttribute("aria-label", t(label));
    input.placeholder = isDay ? "" : t(label);
    input.toggleAttribute("maxlength", false);
    if (!isDay) input.maxLength = 100;
    if (isDay) {
      input.min = dayOf(new Date(startedAt));
      input.max = dayOf(new Date());
    } else for (const name of ["min", "max"]) input.removeAttribute(name);
    back.hidden = isDay;
    go.textContent = t(isDay ? "threadJumps.go" : "threadJumps.next");
    status.textContent = "";
  }

  async function run(isBack) {
    if (!form.reportValidity() || form.ariaBusy === "true") return;
    const text = input.value.trim();
    form.ariaBusy = "true";
    try {
      const day = kind.value === "at" ? dayStart(text) : null;
      const found = day === null ? await jumps.next(kind.value, text, isBack) : { card: await jumps.day(day) };
      status.textContent = found?.card
        ? [found.isAround && t("threadJumps.around"), whereNow(found.card)].filter(Boolean).join(" ")
        : t(KINDS[kind.value].nothing);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      form.ariaBusy = "false";
    }
  }

  kind.addEventListener("change", setKind);
  back.addEventListener("click", () => run(true));
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !event.shiftKey || isPickingWord(event) || kind.value === "at") return;
    event.preventDefault();
    run(true);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    run(false);
  });
  setKind();
  return form;
}

// ---- Where you left off

/** The reply this page should open at: the one you were at when it was drawn before, or the one in the address. */
export const openAt = () => Number(history.state?.place ?? repliesTo(location.hash) ?? 0) || null;

/** Remembers the reply you're at, in this browser and for the way back to this page. */
export function followPlace(list, { postId, userId, signal }) {
  let timer = 0;
  const save = () => {
    timer = 0;
    const id = list.isConnected ? readingNow(list) : null;
    if (id === null || signal.aborted) return;
    rememberPlace(postId, id, userId);
    if (history.state?.place !== id) history.replaceState({ ...history.state, place: id }, "");
  };
  addEventListener("scroll", () => { timer ||= setTimeout(save, READ_AFTER_MS); }, { passive: true, signal });
  addEventListener("pagehide", save, { signal });
  signal.addEventListener("abort", () => clearTimeout(timer));
}

/** The button back to where you were last time, when that isn't on the page. */
export const placeButton = (jumps, id) => el("button", {
  type: "button", class: "button button-secondary place-jump", icon: "bookmark", text: t("threadJumps.place"),
  on: { click({ currentTarget }) {
    jumps.reply(id).then(() => currentTarget?.remove(), ({ message }) => setMessage(message, true));
  } },
});
