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

// A post on its own page: the post, its replies, and the box to answer in.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { el, heading, later, panel, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { shortcutSheet } from "../core/keys.js";
import { rerender } from "../core/router.js";
import { moduleOptedIn } from "../core/site.js";
import { isStaff, state } from "../core/state.js";
import { slowTime } from "../core/time.js";
import { composer } from "../write/composer.js";
import { attachToCards } from "./card-extras.js";
import { followReplies } from "./live-replies.js";
import { postCard } from "./post-card.js";
import { announce, cardOf, dropReplyButtons, markStarter, repliesText, repliesTo, replyCards, replyList, subRepliesOf } from "./reply-cards.js";
import { aboveButtons, addTagEditor, sortRootCard } from "./root-card.js";
import { shareButton, shareCopiesLink } from "./share.js";
import { tagChips, tagEditor } from "./tags.js";
import { attachToThread } from "./thread-extras.js";
import { followPlace, jumpForm, jumpsOn, openAt, placeButton } from "./thread-jumps.js";
import { glance, markNew, placeIn, readingLine, stepKeys, suggestions, threadTools } from "./thread-tools.js";
import { ACTIONS as WINDOW_ACTIONS, AT_ONCE, goToReply, openSubReplies, setEdges, showAnswer } from "./thread-window.js";

// Most people never need these, so they're not in the first download.
const staffTools = () => import("./thread-staff.js");
const outside = () => import("./outside.js");

function rootCard(post, user, tools) {
  if (post.parent) return postCard(post, { viewer: user });
  const card = postCard(post, { viewer: user, menu: false });
  const share = shareButton(post, user);
  sortRootCard(card, { share, shareCopiesLink: Boolean(share) && shareCopiesLink(), staffForms: tools?.staffForms(post) ?? [] });
  return card;
}

async function addTags(card, post, user, signal) {
  const mayEdit = isStaff(user) || (user && user.id === post.author?.id);
  const [own, all] = await Promise.all([`/api/posts/${post.id}/tags`, mayEdit && "/api/tags"]
    .map((path) => (path ? api(path, { signal }).then(({ tags }) => tags ?? []).catch(() => []) : [])));
  if (signal.aborted) return;
  const chips = tagChips(own);
  if (chips) aboveButtons(card, chips);
  const editor = tagEditor(post.id, all, own.map(({ id }) => id));
  if (editor) addTagEditor(card, editor);
}

const slowNote = (seconds) => Number(seconds) > 0 && el("p", { class: "slow-mode-note", text: t("slowMode.note", { duration: slowTime(seconds) }) });

const lockNotes = (post, tools) => post.locked === true && [
  el("p", { class: "thread-lock-note", role: "status", text: t("threadLock.note") }), tools && later(tools.lockReason(post.id)),
];

/** The replies with everything around them. Answers what goes on the page, and the list on its own. */
function repliesPart(post, card, { user, signal, main, locked, starterId, isLong }) {
  const { replies } = post;
  if (!replies.length) {
    const emptyNote = el("p", { class: "empty-state", text: t("post.noReplies") });
    return { parts: [heading({ icon: "messages-square", text: t("post.repliesTitle") }, 2), emptyNote], list: null, emptyNote };
  }
  const list = replyList({ postId: post.id, locked, starterId });
  list.append(...replyCards(replies, post.id));
  if (locked) dropReplyButtons(list);
  markStarter(list, replies, starterId);
  // Sliding replies in and out would move the page while it's being held still.
  if (isLong) list.dataset.autoAnimate = "off";
  const far = isLong ? jumpsOn(main, post.id) : null;
  return { list, far, emptyNote: null, parts: [
    glance(post, replies, main, { isLong }), heading({ icon: "messages-square", text: t("post.repliesTitle") }, 2), el("p", { class: "post-keys-hint", text: t("post.keysHint") }), shortcutSheet(),
    threadTools(list, replies, card, {
      userId: user?.id, userName: user?.username, starterId, starterName: post.author?.username, signal, far, form: far && jumpForm(far, { startedAt: post.createdAt }),
    }), list,
  ] };
}

/** The part of a long thread this page opens with: the newest replies, or the ones around the reply it should open at. */
async function openingWindow(opened, wanted, signal) {
  const newest = { replies: opened.replies, nextBefore: opened.repliesNextBefore, nextAfter: null, target: null };
  const isHere = opened.replies.some(({ id }) => id === wanted);
  if (!wanted || !opened.repliesNextBefore || isHere) return newest;
  const around = await api(`/api/posts/${opened.id}/replies?around=${wanted}&limit=${AT_ONCE}`, { signal }).catch(() => newest);
  return around.target ? around : newest;
}

/** The box for an answer to postId, on the page of threadId. */
function replyBox(postId, threadId, label) {
  const form = composer({ name: "reply", id: `reply-${postId}-body`, label, submitLabel: t("common.reply") });
  Object.assign(form.dataset, { postId, threadId });
  return panel({ icon: "reply", text: t("common.reply") }, "", form);
}

async function suggested(postId, signal) {
  const { posts } = await api(`/api/posts/${postId}/suggested`, { signal });
  return posts?.length ? [suggestions(posts)] : [];
}

/** Goes to a reply that's on the page, or in a short thread also under one. */
async function goToWanted(main, postId, wanted, isLinked) {
  if (isLinked) return goToReply(main, postId, wanted);
  cardOf(main, wanted)?.scrollIntoView({ behavior: "instant", block: "center" });
  return null;
}

async function post({ main, route, user, signal }) {
  const [opened, tools] = await Promise.all([api(`/api/posts/${route.id}`, { signal }), isStaff(user) ? staffTools() : null]);
  // Left before the staff tools were here: the page belongs to something else now.
  if (signal.aborted) return;
  const { id, parent } = opened;
  const locked = opened.locked === true && !isStaff(user);
  const starterId = opened.author?.id ?? null;
  // More replies than fit on the page. Then it also opens where you were.
  const isLong = Boolean(opened.repliesNextBefore);
  const linked = Number(repliesTo(location.hash)) || null;
  const wanted = isLong ? openAt() : linked;
  const shown = await openingWindow(opened, wanted, signal);
  if (signal.aborted) return;
  const card = rootCard(opened, user, tools);
  const { parts, list, far, emptyNote } = repliesPart({ ...opened, replies: shown.replies }, card, { user, signal, main, locked, starterId, isLong });
  // Notes between staff (the desk fills it).
  const whispers = isStaff(user) && el("div", { class: "whispers-slot" });
  // Replies that couldn't be sent yet (the offline area fills it).
  const waiting = user && el("div", { class: "waiting-replies" });
  const canReply = user && opened.visibility !== "hidden" && !parent && !locked;
  main.append(...[
    heading({ icon: "messages-square", text: t("post.conversationTitle") }), card, whispers, slowNote(opened.slowModeSeconds), lockNotes(opened, tools),
    !parent && moduleOptedIn("topic-timers") && later(staffTools().then(({ timerParts }) => timerParts(opened, user, signal))), parts,
    moduleOptedIn("fediverse") && later(outside().then(({ outsideReplies }) => outsideReplies(id, user, signal))),
    waiting, canReply && replyBox(id, id, t("post.replyPlaceholder")),
    !parent && moduleOptedIn("suggested-topics") && later(suggested(id, signal)),
  ].flat().filter(Boolean));

  if (whispers) emit("place", "whispers", whispers, opened);
  if (waiting) emit("place", "waiting-replies", waiting, id);
  if (list) setEdges(list, { before: shown.nextBefore, after: shown.nextAfter });
  emit("post-opened", opened);
  const place = isLong ? placeIn(id, user?.id) : null;
  if (place && !wanted && place < opened.replies[0].id) list.before(placeButton(far, place));
  if (shown.nextAfter === null) markNew(id, shown.replies, list, user?.id);
  stepKeys(main, [card, list]);
  attachToCards([card, ...list?.querySelectorAll(":scope > article") ?? []]);
  attachToThread(card, list);
  tools?.showAssigned(card, signal).catch(() => {});
  if (!parent) addTags(card, opened, user, signal).catch(() => {});
  followReplies({ main, postId: id, starterId, locked, emptyNote, signal });
  readingLine(main, signal);
  if (list) {
    const go = wanted && (shown.target ? showAnswer(main, id, shown, { isQuiet: wanted !== linked }) : goToWanted(main, id, wanted, wanted === linked));
    await Promise.resolve(go).catch(() => {});
    if (signal.aborted) return;
    addEventListener("hashchange", () => goToReply(main, id, repliesTo(location.hash)).catch(() => {}), { signal });
  }
  if (isLong) followPlace(list, { postId: id, userId: user?.id, signal });
}

// ---- Buttons and forms

const page = () => document.querySelector("#main-content");

/** The small box under a reply. The same button closes it again. */
function replyTo(button) {
  const { postId } = button.dataset;
  const open = page().querySelector(`[data-reply-composer-for="${postId}"]`);
  if (open) {
    open.remove();
    return;
  }
  const box = replyBox(postId, state.page.id, t("post.miniReplyPlaceholder"));
  box.dataset.replyComposerFor = postId;
  cardOf(page(), postId).after(box);
  announce(box);
}

async function toggleSubReplies(button) {
  const { postId } = button.dataset;
  const show = (open, count) => {
    button.setAttribute("aria-expanded", String(open));
    button.textContent = repliesText(Number(count), open);
  };
  const group = subRepliesOf(page(), postId);
  if (group) {
    group.hidden = !group.hidden;
    show(!group.hidden, button.dataset.replyCount);
    return;
  }
  button.disabled = true;
  try {
    await openSubReplies(page(), postId);
  } finally {
    button.disabled = false;
  }
}

const changePoll = async (options) => {
  if (state.page.name !== "post") return;
  await api(`/api/posts/${state.page.id}/poll`, options);
  await rerender();
};
function changeDeadline(button) {
  const { value } = button.closest(".poll-deadline").querySelector(".poll-deadline-select");
  return changePoll({ method: "PATCH", body: { closesIn: value === "" ? null : Number(value) } });
}

async function saveSlowMode(form, text) {
  const seconds = Number(text("seconds"));
  await api(`/api/admin/threads/${form.dataset.postId}/slowmode`, seconds > 0 ? { method: "PUT", body: { seconds } } : { method: "DELETE" });
  await rerender();
  setMessage(t(seconds > 0 ? "slowMode.set" : "slowMode.cleared"));
}

async function saveTags(form, _, values) {
  await api(`/api/posts/${form.dataset.postId}/tags`, { method: "PUT", body: { tagIds: values.getAll("tagId").map(Number) } });
  await rerender();
  setMessage(t("tags.saved"));
}

export const PAGES = { post };
export const ACTIONS = {
  ...WINDOW_ACTIONS,
  "reply-to": replyTo,
  "expand-sub-replies": toggleSubReplies,
  "poll-vote": ({ dataset }) => changePoll({ method: "PUT", body: { optionId: Number(dataset.optionId) } }),
  "poll-unvote": () => changePoll({ method: "DELETE" }),
  "poll-close": ({ dataset }) => changePoll({ method: "PATCH", body: { closed: dataset.closed === "true" } }),
  "poll-deadline": changeDeadline,
};
export const FORMS = { "thread-slowmode": saveSlowMode, "thread-tags": saveTags };
