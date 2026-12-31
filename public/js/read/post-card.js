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

// One post as a card: in a feed, on its own page, on a profile, at the desk.
import { emit } from "../core/bus.js";
import { el } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { icon, menuIcon } from "../core/icons.js";
import { byline } from "../core/people.js";
import { bannerPostId } from "../core/shell.js";
import { moduleOptedIn, setting } from "../core/site.js";
import { isStaff } from "../core/state.js";
import { timeTag } from "../core/time.js";
import { featuredLinkHost, safeFeaturedLink } from "../shared/featured-link.js";
import { maskSpoilers, plainWords } from "../shared/markdown-core.js";
import { renderText } from "../text/index.js";
import { hasPlainLinks, plainLink } from "../text/plain-links.js";
import { addMenu } from "./card-menu.js";
import { copyLinkButton, postLink } from "./copy-link.js";
import { pollBlock } from "./poll-block.js";
import { quoteCardButton } from "./quote-button.js";
import { addTranslation } from "./translate.js";

const PREVIEW_REPLIES = 3;

export const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const isOwn = (post, viewer) => Boolean(viewer && post.author) && Number(viewer.id) === Number(post.author.id);

/** A button that is only an icon; its name is its tooltip too. */
export const iconAction = (picture, label, data, name = "") =>
  el("button", { type: "button", class: `button button-quiet icon-button ${name}`.trim(), "aria-label": label, title: label, data }, picture);
/** A button with words on it. */
export const wordAction = (label, data, name = "") =>
  el("button", { type: "button", class: `button button-quiet ${name}`.trim(), data, text: label });

// ---- Heat: a count gets warmer from the numbers the owner set (0 is off).

const HEAT = ["low", "medium", "high"];
export function heatLevel(value, limits) {
  const number = Number(value);
  return HEAT.filter((_, index) => limits[index] > 0 && number >= limits[index]).at(-1) ?? "";
}
function warm(node, value, name) {
  const level = heatLevel(value, HEAT.map((step) => setting(`${name}_heat_${step}`)));
  if (level) node.classList.add(`heat-${level}`);
}

// ---- The top line

const FEATURED_REL = "nofollow ugc noopener noreferrer";
function featuredChip(post) {
  const href = moduleOptedIn("featured-link") ? safeFeaturedLink(post.featuredLink) : "";
  const host = href && featuredLinkHost(href);
  if (host && hasPlainLinks(post.author)) return plainLink(host);
  return host && el("a", { class: "featured-link", href, rel: FEATURED_REL, target: "_blank", "aria-label": t("featuredLink.aria", { host }), text: host });
}

const markChip = (name, picture, words, title) =>
  el("span", { class: `${name} icon-inline`, title }, menuIcon(picture), el("span", { class: "visually-hidden", text: words }));

function rootChips(post) {
  return [
    post.pinnedAt && markChip("post-pinned", "pin", t("render.pinned")),
    featuredChip(post),
    post.locked === true && markChip("post-locked", "lock", t("threadLock.note"), t("threadLock.note")),
    post.board === "suggestions" && post.suggestionStatus && el("span", {
      class: `suggestion-badge suggestion-badge-${post.suggestionStatus}`,
      text: t(post.suggestionStatus === "resolved" ? "render.resolved" : "render.declined"),
    }),
  ];
}

function header(post, viewer) {
  const time = timeTag(post.createdAt, { class: "post-time" });
  // Machines read when something last happened here, people read when it was written.
  time.setAttribute("datetime", post.lastActivityAt ?? post.createdAt ?? "");
  time.dataset.createdAt = post.createdAt ?? "";
  return el("header", { class: "post-header" }, byline(post.author, viewer), time,
    post.editedAt && [
      el("span", { class: "post-edited", text: t("render.edited") }),
      el("button", { type: "button", class: "post-edited-history", data: { action: "edit-history", postId: post.id }, text: t("render.history") }),
    ],
    !post.parent && rootChips(post));
}

function notice({ notice: note, author }) {
  const name = author?.username ?? "";
  const text = { new_user: () => t("postNotices.newUser", { name }), returning_user: () => t("postNotices.returningUser", { name }), custom: () => note.text }[note?.type]?.();
  return text && el("p", { class: `post-notice post-notice-${note.type}`, role: "note", text });
}

// ---- Under the text

const previewReply = (post, reply) => el("a", { class: "preview-reply", href: `/posts/${post.id}` },
  reply.avatarUrl && el("img", { class: "avatar preview-avatar", src: reply.avatarUrl, alt: "" }),
  el("span", { class: "preview-author", text: reply.authorUsername ?? "" }),
  el("span", { class: "preview-snippet", text: plainWords(reply.snippet) }),
  timeTag(reply.createdAt, { class: "preview-time" }));

const previews = (post) => Boolean(post.latestReplies?.length) && el("div", { class: "preview-replies" },
  el("span", { class: "preview-caption", text: t("render.repliesCaption") }),
  post.latestReplies.slice(0, PREVIEW_REPLIES).map((reply) => previewReply(post, reply)));

function attachments(post) {
  if (!post.attachments?.length) return null;
  const box = el("div", { class: "post-attachments" });
  emit("place", "attachments", box, post);
  return box;
}

// Why a picture of an old forum isn't here. "waiting" ones still come.
const WHY_MISSING = {
  image_too_big: "render.oldPictureTooBig", image_fetch_failed: "render.oldPictureUnavailable", file_not_image: "render.oldPictureNoPicture",
  over_size_budget: "render.oldPictureNoRoom", removed: "render.oldPictureRemoved",
};

/** One line for each reason, with how many pictures it's about. */
function missingPictureLines(missing) {
  const counts = new Map();
  for (const { reason } of missing) {
    const line = reason === "waiting" ? t("render.oldPictureWaiting") : t("render.oldPictureMissing", { why: t(WHY_MISSING[reason] ?? "render.oldPictureOther") });
    counts.set(line, (counts.get(line) ?? 0) + 1);
  }
  return [...counts].map(([line, count]) => (count > 1 ? `${line} (\u00d7${count})` : line));
}
export const missingPictures = (post) => post.missingPictures?.length > 0 &&
  missingPictureLines(post.missingPictures).map((text) => el("p", { class: "muted missing-picture", text }));

// ---- The buttons

// The server leaves a count out where it may not be shown (Australia): the
// button stays, the number goes.
function reaction(post, value, count, viewer) {
  const label = t(`render.${value}`);
  const name = count === undefined ? label : `${label} (${Number(count ?? 0)})`;
  const active = post.viewerReaction === value;
  const button = el("button", {
    type: "button", class: `button button-quiet reaction-button icon-inline${active ? " reaction-active" : ""}`,
    "aria-label": name, title: name, "aria-pressed": String(active), disabled: !viewer,
    data: { action: "reaction", postId: post.id, value, state: active ? "active" : null },
  }, icon(value === "like" ? "thumbUp" : "thumbDown"), count !== undefined && String(Number(count ?? 0)));
  // Likes per post: a long thread collects more of them anyway.
  if (value === "like" && count !== undefined) warm(button, Number(count) / (1 + Math.max(0, Number(post.replyCount) || 0)), "topic_post_like");
  return button;
}

const counted = (name, picture, label, count) =>
  el("span", { class: `${name} icon-inline` }, icon(picture), el("span", { class: "visually-hidden", text: label }), String(count));

function views(post) {
  if (post.viewCount === undefined) return null;
  const chip = counted("view-count", "eye", t("render.views"), Number(post.viewCount || 0));
  warm(chip, post.viewCount, "topic_views");
  return chip;
}

/** An on/off button. key: the data attribute that remembers which it is now. picture: only that icon; words: the icon in front of the label. */
function toggle(post, { action, key, on, name, label, picture, words }) {
  const data = { action, postId: post.id, [key]: on ? "1" : "0", icon: words };
  const button = picture ? iconAction(icon(picture), label, data, name) : wordAction(label, data, name);
  button.setAttribute("aria-pressed", String(Boolean(on)));
  return button;
}

const bookmark = (post) => toggle(post, {
  action: "toggle-bookmark", key: "bookmarked", on: post.viewerBookmarked, name: "bookmark-toggle",
  label: t(post.viewerBookmarked ? "render.unsavePost" : "render.savePost"), picture: post.viewerBookmarked ? "bookmarks" : "bookmark",
});
const subscribe = (post) => post.subscribed !== undefined && toggle(post, {
  action: "toggle-subscribe", key: "subscribed", on: post.subscribed, name: "subscribe-toggle",
  label: t(post.subscribed ? "render.unsubscribe" : "render.subscribe"), picture: post.subscribed ? "bell-check" : "bell",
});
// Only a post's own page knows whether it's muted.
const mute = (post) => post.viewerMuted !== undefined && toggle(post, {
  action: "toggle-thread-mute", key: "muted", on: post.viewerMuted, name: "thread-mute-toggle",
  label: t(post.viewerMuted ? "render.unmuteThread" : "render.muteThread"), words: post.viewerMuted ? "volume" : "volume-x",
});

const noticeButton = (post) => moduleOptedIn("post-notices") && wordAction(t("postNotices.edit"),
  { icon: "info", action: "post-notice-edit", postId: post.id, noticeText: post.notice?.type === "custom" ? String(post.notice.text ?? "") : "" });

function ownButtons(post) {
  const edit = iconAction(icon("pen"), t("render.editPost"), { action: "edit-post", postId: post.id });
  edit.title = t("common.edit");
  return [edit, iconAction(icon("trash"), t(post.parent ? "render.deleteReply" : "render.deleteThread"),
    { action: "delete-post", postId: post.id, deleteScope: post.parent ? "reply" : "thread" })];
}

function quote(post, viewer) {
  if (!post.author || !post.parent) return null;
  const button = iconAction(menuIcon("quote"), t("render.quote"), {
    // Spoilers are covered first: the quote is cut short later, and could cut one open.
    action: "quote", postId: post.id, quoteUsername: post.author.username, quoteSnippet: oneLine(maskSpoilers(post.body)),
  });
  button.title = t("render.quoteTitle");
  button.disabled = !viewer;
  return button;
}

const showReplies = (post) => post.subReplyCount > 0 && el("button", {
  type: "button", class: "button button-quiet", icon: "messages-square", "aria-expanded": "false",
  data: { action: "expand-sub-replies", postId: post.id }, text: tn("render.showReplies", post.subReplyCount),
});

function featuredLinkButton(post, viewer) {
  if (!moduleOptedIn("featured-link") || !(isStaff(viewer) || isOwn(post, viewer))) return null;
  return wordAction(t(post.featuredLink ? "featuredLink.change" : "featuredLink.add"),
    { icon: "link", action: "featured-link-edit", postId: post.id, featuredLink: post.featuredLink || null });
}

function suggestionButtons(post) {
  if (post.board !== "suggestions") return null;
  const choices = post.suggestionStatus ? [["open", "render.reopen", "undo-2"]] : [["resolved", "render.resolve", "circle-check"], ["declined", "render.decline", "circle-x"]];
  return choices.map(([status, key, picture]) => wordAction(t(key), { icon: picture, action: "suggestion-status", postId: post.id, status }));
}

function staffButtons(post) {
  const { id: postId } = post;
  const isBanner = bannerPostId() === postId;
  return [
    post.pinnedAt ? iconAction(menuIcon("pin-off"), t("render.unpin"), { action: "thread-unpin", postId })
      : iconAction(menuIcon("pin"), t("render.pin"), { action: "thread-pin", postId }),
    post.locked === true ? iconAction(menuIcon("lock-open"), t("threadLock.unlock"), { action: "thread-unlock", postId })
      : iconAction(menuIcon("lock"), t("threadLock.lock"), { action: "thread-lock", postId }),
    moduleOptedIn("banner") && wordAction(t(isBanner ? "banner.remove" : "banner.make"), { icon: "megaphone", action: isBanner ? "banner-clear" : "banner-set", postId }),
    moduleOptedIn("unlist") && wordAction(t(post.unlisted === true ? "unlist.relist" : "unlist.unlist"),
      { icon: post.unlisted === true ? "eye" : "eye-off", action: post.unlisted === true ? "thread-relist" : "thread-unlist", postId }),
    suggestionButtons(post),
  ];
}

const openLink = (post) => el("a", {
  class: "button button-quiet icon-button", href: `/posts/${post.id}`, "aria-label": t("render.openPost"), title: t("render.openPost"),
}, icon("open"));

// On a post's page a reply has an address of its own.
const copyLink = ({ id }, threadId) => (threadId
  ? copyLinkButton(id, { link: `${postLink(threadId)}#reply-${id}`, label: t("render.copyReplyLink") }) : copyLinkButton(id));

function buttons(post, viewer, threadId) {
  const root = !post.parent;
  return el("div", { class: "post-actions" },
    reaction(post, "like", post.likeCount, viewer),
    reaction(post, "dislike", post.dislikeCount, viewer),
    views(post),
    viewer && bookmark(post),
    Number(post.replyCount) > 0 && counted("reply-count", "chat", t("render.replies"), post.replyCount),
    openLink(post),
    copyLink(post, threadId),
    quoteCardButton(post, viewer),
    viewer && post.visibility !== "hidden" && iconAction(icon("flag"), t("render.reportPost"), { action: "report", postId: post.id }),
    isStaff(viewer) && noticeButton(post),
    isOwn(post, viewer) && ownButtons(post),
    viewer && root && [subscribe(post), mute(post)],
    // Only a reply to the post itself can be answered; the server says no to the rest.
    viewer && post.parent && post.publicLevel === 1 && iconAction(menuIcon("reply"), t("common.reply"), { action: "reply-to", postId: post.id }),
    quote(post, viewer),
    showReplies(post),
    viewer && root && post.pinnedAt && moduleOptedIn("pin-options") && wordAction(t("pinOptions.clear"), { icon: "pin-off", action: "pin-clear", postId: post.id }),
    root && featuredLinkButton(post, viewer),
    root && isStaff(viewer) && staffButtons(post));
}

// ---- The card

/** viewer: who's looking. menu: false leaves every button in the row (a post's own page sorts them itself).
 * threadId: the post whose page this reply is on. */
export function postCard(post, { viewer = null, menu = true, threadId = null } = {}) {
  const drawn = (body, options) => renderText(body, { author: post.author, ...options });
  const text = drawn(post.body, {
    checklist: isOwn(post, viewer) ? { postId: post.id, body: post.body } : null,
    // Only the feeds bring the newest replies along, and only there a long post folds.
    fold: Array.isArray(post.latestReplies) ? post.id : null,
  });
  const card = el("article", { class: `post-card${post.visibility === "hidden" ? " post-hidden" : ""}`, data: { postId: post.id } },
    header(post, viewer), notice(post), text,
    post.parent && el("a", { class: "parent-context", href: `/posts/${post.parent.id}`, text: t("render.inReplyTo", { body: plainWords(post.parent.body) }) }),
    attachments(post), missingPictures(post), previews(post), post.poll && pollBlock(post.poll, viewer), buttons(post, viewer, threadId));
  if (threadId) card.id = `reply-${post.id}`;
  // What was typed, for the editor: the text on the page can't be turned back into it.
  card.postBody = String(post.body ?? "");
  if (post.author?.profileAccent) card.style.setProperty("--profile-accent", post.author.profileAccent);
  if (menu) addMenu(card);
  // A folded post keeps its text one box further in. Without it the post stays as it was written.
  const inside = card.querySelector(":scope > .post-body-fold .post-body-fold-content");
  addTranslation(card, post, inside ? [...inside.children] : text, (body) => drawn(body)).catch(() => {});
  return card;
}
