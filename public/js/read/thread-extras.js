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

// What some forums add to a whole post's page: an answer, something to agree
// to, votes, and an address of its own. Each is a switch of the owner's.
import { api } from "../core/api.js";
import { deliver } from "../core/deliver.js";
import { el, jumpTo } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";
import { askAbout, drop, headerOf, rowOf, say } from "./card-extras.js";
import { solvedBadge } from "./post-list.js";

const idOf = (card) => Number(card.dataset.postId);
const cardsIn = (list) => [...list?.children ?? []].filter((node) => node.matches("article.post-card"));
const button = (name, picture, text, click) => el("button", { type: "button", class: name, icon: picture, on: { click }, text });
const lock = (box, locked = true) => { for (const node of box.querySelectorAll("button")) node.disabled = locked; };

// ---- The answer (module "discourse-solved")

const SOLVED = ".solved-badge, .solved-answer-label, .solved-button";

function paintSolved(root, list, state) {
  const cards = cardsIn(list);
  for (const card of [root, ...cards]) {
    drop(card, SOLVED);
    card.classList.remove("solved-answer");
  }
  const answer = cards.find((card) => idOf(card) === state.answerId);
  if (state.solved) headerOf(root).append(solvedBadge());
  if (answer) {
    answer.classList.add("solved-answer");
    headerOf(answer).append(el("span", { class: "solved-answer-label", text: t("solved.answer") }));
    root.append(button("button button-secondary solved-button", "circle-check", t("solved.jump"), () => jumpTo(answer, "center")));
  }
  if (!state.canMark) return;
  const mark = async (card) => {
    for (const other of cards) for (const node of other.querySelectorAll(".solved-button")) node.disabled = true;
    try {
      const path = `/api/solved?post=${idOf(root)}`;
      const { answerId } = await api(path, card === answer ? { method: "DELETE" } : { method: "PUT", body: { replyId: idOf(card) } });
      paintSolved(root, list, { ...state, solved: answerId !== null, answerId });
      say(root, "solved-status", t(answerId ? "solved.saved" : "solved.cleared"));
    } catch {
      paintSolved(root, list, state);
      say(root, "solved-status", t("solved.failed"));
    }
  };
  for (const card of cards) rowOf(card).append(button("button button-secondary solved-button", card === answer ? "undo-2" : "circle-check", t(card === answer ? "solved.unmark" : "solved.mark"), () => mark(card)));
}

async function solved(root, list) {
  const state = await api(`/api/solved?post=${idOf(root)}`);
  if (state.eligible) paintSolved(root, list, state);
}
/** Which reply is the answer, and for whoever asked the buttons to pick one. */
export function showSolved(root, list) {
  if (moduleOptedIn("discourse-solved")) solved(root, list).catch(() => {});
}

// ---- Something to agree to (module "discourse-policy")

const POLICY = "/api/policy";

function paintPolicy(root, { policy, canManage, canAccept }) {
  drop(root, ".policy-box");
  if (!policy && !canManage) return;
  const box = el("section", { class: "policy-box" });
  const said = el("p", { class: "policy-status", role: "status" });
  const change = async (path, method) => {
    lock(box);
    try {
      paintPolicy(root, await api(path, { method, body: method === "DELETE" ? undefined : { post: idOf(root) } }));
      const line = root.querySelector(".policy-status");
      if (line) line.textContent = t("policy.saved");
    } catch {
      lock(box, false);
      said.textContent = t("policy.failed");
    }
  };
  const action = (picture, text, path, method, kind = "button-secondary") => button(`button ${kind} policy-button`, picture, t(text), () => change(path, method));
  const stop = button("button button-secondary policy-button", "x", t("policy.stop"), () => {
    if (stop.dataset.sure) change(`${POLICY}?post=${idOf(root)}`, "DELETE");
    stop.dataset.sure = "yes";
    stop.textContent = t("policy.stopConfirm");
  });
  const members = () => el("details", { class: "policy-members" }, el("summary", { class: "policy-members-title", text: t("policy.members") }),
    policy.members?.length ? el("ul", {}, policy.members.map(({ username }) => el("li", { class: "policy-member", text: username })))
      : el("p", { class: "policy-members-none", text: t("policy.noMembers") }));
  const answer = () => {
    if (policy.accepted) return el("p", { class: "policy-accepted", text: t("policy.accepted") });
    return canAccept ? action("check", "policy.accept", `${POLICY}/accept`, "POST", "button-primary") : el("p", { class: "policy-sign-in", text: t("policy.signIn") });
  };
  box.append(...(policy ? [
    el("h3", { class: "policy-title", icon: "scroll", text: t("policy.title") }),
    el("p", { class: "policy-meta", text: `${t("policy.version", { version: policy.version })} \u00b7 ${t("policy.count", { count: policy.acceptedCount })}` }),
    answer(), ...(canManage ? [action("bell-ring", "policy.bump", `${POLICY}/bump`, "POST"), stop, members()] : []),
  ] : [action("scroll", "policy.make", POLICY, "PUT")]), said);
  root.append(box);
}

const policy = async (root) => paintPolicy(root, await api(`${POLICY}?post=${idOf(root)}`));

// ---- Votes (module "discourse-post-voting")

const VOTES = "/api/post-votes";

function paintVotes(card, vote, root) {
  drop(card, ".post-votes");
  const { score, mine, canVote } = vote;
  if (!canVote && score === undefined) return;
  const send = async (direction, box) => {
    lock(box);
    try {
      const again = mine === (direction === "up" ? 1 : -1);
      const answer = await deliver({ kind: "set", slot: "vote", target: idOf(card), threadId: idOf(root), path: `${VOTES}?post={post}`, ...(again ? { method: "DELETE" } : { method: "PUT", data: { direction } }) });
      say(card, "post-votes-status", "");
      const wanted = { up: 1, down: -1 }[direction];
      // While it waits only their own arrow changes; the count is the forum's.
      paintVotes(card, { ...vote, ...(answer ?? { mine: again ? null : wanted }) }, root);
    } catch {
      say(card, "post-votes-status", t("postVotes.failed"));
      paintVotes(card, vote, root);
    }
  };
  const arrow = (direction, value, text) => canVote && el("button", {
    type: "button", class: `post-vote post-vote-${direction}`, "aria-label": t(`postVotes.${direction}`), "aria-pressed": String(mine === value),
    on: { click: () => send(direction, box) }, text,
  });
  const box = el("div", { class: "post-votes" }, arrow("up", 1, "\u25b2"),
    score !== undefined && el("span", { class: "post-vote-score", "aria-label": t("postVotes.score", { score }), text: score }), arrow("down", -1, "\u25bc"));
  card.voteScore = score ?? 0;
  rowOf(card).prepend(box);
}

/** Most votes first; what can't be voted on goes last, in the order it was. */
export const byVotes = (cards, scoreOf) => [...cards].sort((a, b) => (scoreOf(b) ?? -Infinity) - (scoreOf(a) ?? -Infinity) || 0);

function sortButton(list) {
  let before = null;
  const toggle = button("button button-quiet post-votes-sort", "arrow-up-down", t("postVotes.sortByVotes"), () => {
    const now = [...list.children];
    if (before) list.append(...before, ...now.filter((node) => !before.includes(node)));
    else {
      list.append(...byVotes(cardsIn(list), ({ voteScore }) => voteScore));
      // Replies to a reply stay under it.
      for (const node of now) if (node.matches(".sub-replies")) list.querySelector(`article[data-post-id="${node.dataset.subRepliesFor}"]`)?.after(node);
    }
    before = before ? null : now;
    toggle.setAttribute("aria-pressed", String(Boolean(before)));
    toggle.textContent = t(before ? "postVotes.sortOldest" : "postVotes.sortByVotes");
  });
  toggle.setAttribute("aria-pressed", "false");
  return toggle;
}

async function votes(root, list) {
  await askAbout(VOTES, [root, ...cardsIn(list)], (some, { scores = {}, mine = {}, votable, own, canVote }) => {
    for (const card of some) {
      const id = idOf(card);
      if (votable.includes(id)) paintVotes(card, { score: scores[id], mine: mine[id] ?? null, canVote: canVote && !own.includes(id) });
    }
  });
  if (cardsIn(list).filter((card) => card.voteScore !== undefined).length >= 2) list.before(sortButton(list));
}

// ---- An address of its own (module "page-publishing")

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_CHARS = { least: 3, most: 100, suggested: 60 };
export const isSlug = (text) => SLUG.test(text) && text.length >= SLUG_CHARS.least && text.length <= SLUG_CHARS.most;

/** A post's first line as the end of an address, or "" when nothing useful is left of it. */
export function slugFor(body) {
  const title = String(body ?? "").split("\n").find((line) => line.trim()) ?? "";
  const slug = title.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, SLUG_CHARS.suggested + 1)
    .replace(/^-/, "").slice(0, SLUG_CHARS.suggested).replace(/-$/, "");
  return isSlug(slug) ? slug : "";
}

function paintPublishing(root, { slug, canPublish }, message = "") {
  drop(root, ".published-page-controls");
  if (!slug && !canPublish) return;
  const said = el("p", { class: "published-page-status", role: "status", text: message });
  const input = el("input", { class: "published-page-slug", "aria-label": t("publishedPage.slugLabel"), maxlength: SLUG_CHARS.most, value: slug ?? slugFor(root.postBody) });
  const change = async (options, done) => {
    lock(box);
    try {
      const answer = await api(`/api/published-pages?post=${idOf(root)}`, options);
      paintPublishing(root, { slug: answer.slug, canPublish }, done(answer.slug));
    } catch {
      lock(box, false);
      said.textContent = t("publishedPage.failed");
    }
  };
  const save = () => {
    const typed = input.value.trim();
    if (isSlug(typed)) change({ method: "PUT", body: { slug: typed } }, (saved) => t("publishedPage.saved", { path: `/pub/${saved}` }));
    else said.textContent = t("publishedPage.badSlug");
  };
  const box = el("div", { class: "published-page-controls" },
    slug && el("a", { class: "published-page-link", href: `/pub/${slug}`, text: t("publishedPage.link") }),
    canPublish && [
      input, button("button button-primary published-page-save", "send", t(slug ? "publishedPage.update" : "publishedPage.publish"), save),
      slug && button("button button-quiet published-page-remove", "trash", t("publishedPage.unpublish"), () => change({ method: "DELETE" }, () => t("publishedPage.removed"))),
      said,
    ]);
  rowOf(root).after(box);
}

const publishing = async (root) => paintPublishing(root, await api(`/api/published-pages?post=${idOf(root)}`));

/** Adds what's switched on. The page is fine without it, so nobody waits. list: the replies, or null. */
export function attachToThread(root, list) {
  showSolved(root, list);
  const parts = [["discourse-policy", policy], ["discourse-post-voting", votes], ["page-publishing", publishing]];
  for (const [module, attach] of parts) if (moduleOptedIn(module)) attach(root, list).catch(() => {});
}
