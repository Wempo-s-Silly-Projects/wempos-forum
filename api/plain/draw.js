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

// The parts the plain pages are made of. Everything is drawn with the app's
// own el() on working paper (api/core/paper.js), so whatever members wrote can
// only come out as text. view: who's looking and what this request is about
// (index.js makes it).
import { el } from "../../public/js/core/dom.js";
import { textareaField } from "../../public/js/core/forms.js";
import { t, tn } from "../../public/js/core/i18n.js";
import { chips, profileHref } from "../../public/js/core/people.js";
import { moduleOptedIn } from "../../public/js/core/site.js";
import { timeTag } from "../../public/js/core/time.js";
import { maskSpoilers, plainWords } from "../../public/js/shared/markdown-core.js";
import { drawText } from "../../public/js/text/draw.js";
import { hasPlainLinks } from "../../public/js/text/plain-links.js";
import { MEMBER, STAFF } from "../../public/js/write/limits.js";
import { randomToken } from "../core/crypto.js";
import { PLAIN } from "./address.js";

const isStaff = (user) => ["owner", "admin"].includes(user?.role);

// ---- forms

export const hidden = (name, value) => el("input", { type: "hidden", name, value });
// An <input>, not a <button>: every old text browser can press one.
export const press = (text, { name, look = "secondary" } = {}) => el("input", { type: "submit", class: `button button-${look}`, name, value: text });

/** A form that goes through our door. once: it may only count one time, however often it's sent. */
export const sendForm = (view, action, { once = false, class: look = null } = {}, ...inside) =>
  el("form", { action, class: look }, hidden("csrf", view.token), once && hidden("once", view.once ?? randomToken(24)), ...inside);

/** The box for a post or a reply. */
export const writingBox = (view, { id, label, rows = 8 }) =>
  textareaField({ id, name: "body", label, rows, required: true, maxlength: isStaff(view.user) ? STAFF : MEMBER, value: view.typed?.get("body") ?? "" });

// Signing in comes back to this page.
export const signInHref = (view) => (view.here.startsWith(`${PLAIN}/signin`) ? view.here : `${PLAIN}/signin?next=${encodeURIComponent(view.here)}`);
export const signInLink = (view) => el("a", { class: "button button-primary", href: signInHref(view), text: t("common.signIn") });

// ---- posts

const byline = (author, viewer) => el("div", { class: "post-author" }, author
  ? [author.avatarUrl && el("img", { class: "avatar", src: author.avatarUrl, alt: "" }), " ",
    el("a", { class: "author-name", href: profileHref(author.username), text: author.username }), chips(author, viewer).flatMap((chip) => [" ", chip])]
  : el("span", { class: "author-name", text: t("render.removedAccount") }));

/** What somebody wrote. Spoilers stay covered until the page is asked to show them. */
export function writing(view, text, author) {
  const spoiler = view.showSpoilers ? String(text ?? "") : maskSpoilers(String(text ?? ""));
  return drawText(spoiler, { plainLinks: hasPlainLinks(author) }).elements;
}

const pictures = (attachments) => attachments?.length > 0 && el("ul", { class: "result-list" }, attachments.map(({ id, version, mime, awaiting }, index) => {
  const address = `/api/attachments/${encodeURIComponent(id)}?v=${encodeURIComponent(version)}`;
  const label = t("render.viewFullImageOf", { index: index + 1, total: attachments.length });
  return el("li", {}, el("a", { href: address }, mime?.startsWith("image/") ? el("img", { class: "post-image", src: address, alt: label }) : label),
    awaiting && ` (${t("render.imageAwaitingReview")})`);
}));

function reactions(view, post) {
  const now = post.viewerReaction;
  const button = (value) => {
    const count = post[`${value}Count`];
    return press(`${now === value ? "✓ " : ""}${t(`render.${value}`)}${count === undefined ? "" : ` (${count})`}`, { name: value, look: "quiet" });
  };
  if (!view.user) {
    return ["like", "dislike"].filter((value) => post[`${value}Count`] !== undefined)
      .map((value) => el("span", { class: "muted", text: `${t(`render.${value}`)}: ${post[`${value}Count`]} ` }));
  }
  // Each button says what the answer should be, never "the other one", so sending it twice changes nothing.
  return sendForm(view, `${PLAIN}/posts/${post.id}/react`, { class: "plain-row" }, backTo(view, post), button("like"), " ", button("dislike"), now && [" ", press(t("plain.undoReaction"), { name: "none", look: "quiet" })]);
}

/** Which page to go back to: a reply is on the page of the post it's under. */
const backTo = (view, post) => [hidden("page", view.here), hidden("spot", `reply-${post.id}`)];

const link = (href, text) => [" ", el("a", { class: "button button-quiet", href, text })];

function votes(view, post) {
  const { score, mine, isVotable, canVote } = view.votes?.(post.id) ?? {};
  if (!isVotable) return null;
  const shown = score !== undefined && el("span", { class: "muted", text: `${t("postVotes.score", { score })} ` });
  if (!canVote) return el("p", {}, shown);
  const arrow = (direction, value) => press(`${mine === value ? "✓ " : ""}${t(`postVotes.${direction}`)}`, { name: direction, look: "quiet" });
  return sendForm(view, `${PLAIN}/posts/${post.id}/vote`, { class: "plain-row" }, backTo(view, post), shown, arrow("up", 1), " ", arrow("down", -1), mine && [" ", press(t("polls.unvote"), { name: "none", look: "quiet" })]);
}

function poll(view, post) {
  const { poll: ask } = post;
  if (!ask?.options?.length) return null;
  const canVote = view.user && !ask.closed;
  const line = ({ id, label, count }) => {
    const words = `${label}: ${count}${ask.viewerOption === id ? ` (${t("polls.yourVote")})` : ""}`;
    return el("li", {}, canVote ? el("label", {}, el("input", { type: "radio", name: "option", value: id, checked: ask.viewerOption === id }), ` ${words}`) : words);
  };
  const inside = [el("p", { class: "poll-question", text: ask.question }), el("ul", { class: "result-list" }, ask.options.map(line)),
    el("p", { class: "muted", text: tn("polls.total", ask.totalVotes) }), ask.closed && el("p", { class: "muted", text: t("polls.closed") })];
  if (!canVote) return el("div", { class: "post-poll" }, inside);
  return el("div", { class: "post-poll" }, sendForm(view, `${PLAIN}/posts/${post.id}/poll`, {}, backTo(view, post), inside,
    press(t("common.submit"), { name: "vote", look: "primary" }), (ask.viewerOption ?? null) !== null && [" ", press(t("polls.unvote"), { name: "none", look: "quiet" })]));
}

const isOwn = (view, post) => Boolean(view.user && post.author) && Number(view.user.id) === Number(post.author.id);

/** What a member can do with a post, below its text. isOpened: the page is about this one. */
function actions(view, post, isOpened) {
  const at = `${PLAIN}/posts/${post.id}`;
  const count = post.subReplyCount ?? 0;
  return el("div", { class: "post-actions" }, reactions(view, post), votes(view, post),
    !isOpened && post.parent && post.publicLevel !== 2 && link(at, count > 0 ? tn("render.showReplies", count) : t("common.reply")),
    view.user && !isOwn(view, post) && link(`${at}/report`, t("render.reportPost")),
    isOwn(view, post) && [link(`${at}/edit`, t("render.editPostLabel")), link(`${at}/delete`, t("common.delete"))]);
}

const marks = (post) => [post.pinnedAt && t("render.pinned"), post.locked && t("threadLock.note"), post.editedAt && t("render.edited"),
  post.board === "suggestions" && post.suggestionStatus && t(post.suggestionStatus === "resolved" ? "render.resolved" : "render.declined")]
  .filter(Boolean).map((text) => [" ", el("span", { class: "muted", text })]);

const top = (view, post) => el("header", { class: "post-header" }, byline(post.author, view.user), " ", timeTag(post.createdAt, { class: "post-time" }), marks(post));

/** One post, whole. */
export const fullPost = (view, post, { isOpened = false } = {}) => el("article", { class: "post-card", id: `reply-${post.id}` }, top(view, post),
  post.notice?.text && el("p", { class: "post-notice", text: post.notice.text }),
  writing(view, post.body, post.author), pictures(post.attachments), poll(view, post), actions(view, post, isOpened));

const PREVIEW = Object.freeze({ characters: 600, blocks: 4 });

/** A post in a list: how it starts, and the way in. */
export function shortPost(view, post) {
  // Covered before the cut, so a cut can't open a spoiler.
  const text = maskSpoilers(String(post.body ?? "")).slice(0, PREVIEW.characters);
  const replies = Number(post.replyCount) || 0;
  return el("article", { class: "post-card" }, top(view, post), drawText(text, { plainLinks: hasPlainLinks(post.author) }).elements.slice(0, PREVIEW.blocks),
    el("p", { class: "post-actions" }, el("a", { class: "button button-secondary", href: `${PLAIN}/posts/${post.id}`, text: t("render.openPost") }),
      post.replyCount !== undefined && ` ${t("render.replies")}: ${replies}`,
      post.likeCount !== undefined && ` · ${t("render.like")}: ${post.likeCount}`));
}

export const postList = (view, posts, empty = t("render.noPosts")) => (posts?.length
  ? el("div", { class: "post-list" }, posts.map((post) => shortPost(view, post))) : el("p", { class: "empty-state", text: empty }));

/** The link to the next page of a list. */
export const more = (href, text) => el("p", {}, el("a", { class: "button button-secondary", href, text }));

export const firstWords = (text, most = 80) => {
  const words = plainWords(text);
  return words.length > most ? `${words.slice(0, most)}…` : words;
};

export const hasSpoilers = (texts) => texts.some((text) => maskSpoilers(String(text ?? "")) !== String(text ?? ""));
export const canVoteOn = (board) => board === "help" && moduleOptedIn("discourse-post-voting");
