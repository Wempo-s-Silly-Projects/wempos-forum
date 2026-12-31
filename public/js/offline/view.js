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

// What a member sees without a line. The forum itself draws with its own post
// cards; the offline page (reader.js) has plain ones.
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { timeAgo } from "../core/time.js";
import { maskSpoilers } from "../shared/markdown-core.js";

const MOST_TITLE = 120;
const note = (text) => el("p", { class: "offline-note", text });
const empty = (text) => el("p", { class: "empty-state", text });

/** Who, when, and the text. Spoilers stay covered: nothing here can open them. */
export const plainCard = ({ author, body, createdAt }) => el("article", { class: "post-card" },
  el("p", { class: "post-meta", text: [author?.username, timeAgo(createdAt)].filter(Boolean).join(" · ") }),
  el("div", { class: "post-body" }, maskSpoilers(body).split(/\n{2,}/).filter((part) => part.trim()).map((text) => el("p", { text }))));

/** A saved post with its replies; card(post) draws one. */
export const savedPost = ({ post, savedAt }, card) => [
  heading({ icon: "messages-square", text: t("post.conversationTitle") }), note(t("offline.savedCopyNote", { time: timeAgo(savedAt) })), card(post), heading({ icon: "messages-square", text: t("post.repliesTitle") }, 2),
  post.replies.length ? el("div", { class: "post-list replies-list" }, post.replies.map(card)) : empty(t("post.noReplies")),
];

/** The first line with something in it, without its markup. */
export function titleOf({ body }) {
  const lines = maskSpoilers(body).split("\n").map((line) => line.replace(/^[#>\s*-]+/, "").trim());
  return lines.find(Boolean)?.slice(0, MOST_TITLE) ?? t("offline.untitled");
}

/** Everything saved here. isMissing: the post they asked for isn't among it. */
export const savedList = (threads, { isMissing }) => [
  heading({ icon: "newspaper", text: t("offline.savedListTitle") }), ...(isMissing ? [note(t("offline.notSaved"))] : []),
  ...(threads.length ? [
    note(t("offline.savedListIntro")),
    el("ul", { class: "saved-threads" }, threads.map(({ id, post, savedAt }) =>
      el("li", {}, el("a", { href: `/posts/${id}`, text: titleOf(post) }), el("span", { class: "post-meta", text: ` · ${timeAgo(savedAt)}` })))),
  ] : [empty(t("offline.savedListEmpty"))]),
];

// ---- What waits to go out

// Each kind of thing, and each thing that sets a state, by its slot.
const NAMES = {
  post: "kindPost", reply: "yourReply", edit: "kindEdit", delete: "kindDelete", poll: "kindPoll", "take-back": "kindDelete",
  reaction: "kindReaction", emoji: "kindReaction", bookmark: "kindBookmark", vote: "kindVote",
};
// Reasons this device found itself.
const REASONS = { parent_gone: "parentGone", too_old: "tooOld", pictures_gone: "picturesGone", parent_held: "parentHeld" };
const HAS_WORDS = ["post", "reply", "edit"];
const MAKES_POST = ["post", "reply"];

const nameOf = ({ kind, slot }) => t(`offline.${NAMES[slot === "poll" ? "vote" : slot ?? kind]}`);
const reasonOf = ({ code, error }) => (Object.hasOwn(REASONS, code ?? "") ? t(`offline.${REASONS[code]}`) : error);

function statusOf(item) {
  if (item.state === "failed") return t("offline.sendFailed", { reason: reasonOf(item) });
  if (item.code || item.error) return t("offline.stillWaiting", { reason: reasonOf(item) });
  return t(typeof item.target === "string" ? "offline.waitsForPost" : "offline.waitingToSend");
}

const action = (icon, text, click) => el("button", { type: "button", class: "button button-secondary", icon, text, on: { click } });

/** A small box for words, in place of the buttons. save(words) puts them in the line. */
function wordBox(card, label, words, save) {
  const area = el("textarea", { rows: 4, required: true, "aria-label": label });
  area.value = words;
  const buttons = card.querySelector(":scope > .pending-actions");
  const close = () => {
    box.remove();
    buttons.hidden = false;
  };
  const box = el("form", {
    class: "edit-composer", on: {
      submit(event) {
        event.preventDefault();
        event.stopPropagation();
        if (area.value.trim()) save(area.value);
      },
    },
  }, area, el("div", { class: "post-actions" }, el("button", { type: "submit", class: "button button-primary", text: t("offline.putInLine") }), action("x", t("common.cancel"), close)));
  buttons.hidden = true;
  buttons.after(box);
  area.focus();
}

/** One thing that waits, with what hangs on it below. does: { discard, retry, force, reword, reply }. */
function waitingCard(item, items, does) {
  const isRefused = item.state === "failed";
  const hasWords = HAS_WORDS.includes(item.kind);
  const force = { edit_conflict: "offline.useMine", pictures_gone: "offline.withoutPictures" }[isRefused ? item.code : ""];
  const again = isRefused && !["parent_gone", "edit_conflict", "pictures_gone"].includes(item.code);
  const names = (item.files ?? []).map(({ name }) => name).join(", ");
  const postId = item.madeId ?? (typeof item.target === "number" ? item.target : null);
  const card = el("article", { class: "post-card pending-reply", data: { outboxKey: item.key } },
    el("p", { class: "post-meta" }, nameOf(item), postId && [" · ", el("a", { href: `/posts/${postId}`, text: t("offline.seePost") })]),
    hasWords && item.body && el("p", { class: "post-body pending-reply-body", text: item.body }),
    item.poll && el("p", { class: "post-meta icon-inline", icon: "chart-column", text: item.poll.question }),
    names && el("p", { class: "post-meta icon-inline", icon: "paperclip", text: names }),
    el("p", { class: `pending-reply-status${isRefused ? " is-failed" : ""}`, role: "status", text: statusOf(item) }),
    el("div", { class: "post-actions pending-actions" },
      force && action("send", t(force), () => does.force(item)),
      again && action("refresh-cw", t("offline.tryAgain"), () => does.retry(item)),
      hasWords && action("pen", t("offline.changeWords"), () => wordBox(card, t("offline.changeWords"), item.body, (words) => does.reword(item, words))),
      MAKES_POST.includes(item.kind) && !isRefused && action("reply", t("offline.addReply"), () => wordBox(card, t("offline.addReply"), "", (words) => does.reply(item, words))),
      item.kind !== "take-back" && action("trash", t("offline.discard"), () => does.discard(item))));
  const below = items.filter(({ target }) => target === item.key);
  return below.length ? [card, el("div", { class: "sub-replies" }, below.map((one) => waitingCard(one, items, does)))] : card;
}

/** Everything in items that waits, a reply under its post. A refused one says why. */
export function waitingCards(items, does) {
  if (!items.length) return [];
  const tops = items.filter(({ target }) => typeof target !== "string" || !items.some(({ key }) => key === target));
  return [el("div", { class: "post-list pending-replies" }, tops.map((item) => waitingCard(item, items, does)))];
}

/** The same in a box that opens. isOpen: something needs a decision. */
export const waitingBox = (items, does) => (items.length ? [el("details", { class: "waiting-box", open: items.some(({ state }) => state === "failed") },
  el("summary", { text: t("offline.waitingTitle", { count: items.length }) }),
  el("p", { class: "form-note", text: t("offline.waitingNote") }),
  waitingCards(items, does))] : []);
