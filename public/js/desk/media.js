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

// Pictures, avatars, GIFs, emoji and profile styles that wait for a yes, and
// the posts that are hidden.
import { el, reducedMotion } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { flashLine } from "./flash-checks.js";
import { POLY_WORLD, worldCard } from "../text/poly-world-card.js";
import { actionButton, actions, button, dateTime, empty, oneButtonForm } from "./parts.js";
import { deskPart } from "./views.js";

const [EMOJI_SMALL, EMOJI_BIG] = [24, 96];

// Waiting files only open for staff and whoever sent them, so a picture that
// won't load takes itself away.
const picture = (attributes) => el("img", { ...attributes, on: { error: (event) => event.currentTarget.remove() } });
const decisions = (approve, reject) => actions(approve, reject);
const approveForms = (kind, data) => decisions(
  oneButtonForm(`admin-${kind}-approve`, t("desk.media.approve"), data, "button button-primary", "check"),
  oneButtonForm(`admin-${kind}-reject`, t("desk.media.reject"), data, "button button-danger", "x"));

// Its picture is a still until the line under it says it's fine.
function checked(name, url, flash, ...images) {
  return [...images, flashLine(name, url, flash, images)];
}

const attachmentCard = ({ id, postId, uploader, createdAt, chunkCount, mime, sizeBytes, flash }) => el("article", { class: "attachment-card" },
  el("h3", { text: uploader }),
  el("p", { text: t("desk.media.attachmentPost", { postId, when: dateTime(createdAt) }) }),
  el("p", { class: "muted", text: tn("desk.media.attachmentMeta", chunkCount, { mime, kb: Math.max(1, Math.ceil(sizeBytes / 1024)) }) }),
  mime === POLY_WORLD ? worldCard({ url: `/api/attachments/${id}` })
    : checked(`attachment:${id}`, `/api/attachments/${id}`, flash,
      picture({ class: "attachment-preview", src: `/api/attachments/${id}`, alt: t("desk.media.attachmentAlt", { uploader }), loading: "lazy" })),
  approveForms("attachment", { attachmentId: id }));

// The version goes along: a picture swapped after you looked isn't approved.
const avatarCard = ({ userId, username, uploadedAt, avatarUrl, pendingVersion, flash }) => el("article", { class: "avatar-card" },
  el("h3", { text: username }),
  el("p", { text: t("desk.media.avatarUploaded", { when: dateTime(uploadedAt) }) }),
  checked(`avatar:${userId}:${pendingVersion}`, avatarUrl, flash, picture({ class: "avatar avatar-preview", src: avatarUrl, alt: t("desk.media.avatarAlt", { username }) })),
  approveForms("avatar", { userId, pendingVersion: pendingVersion || "" }));

/** For readers who asked for less motion: the GIF waits behind a button. */
function stillGif(image) {
  const src = image.getAttribute("src");
  image.removeAttribute("src");
  image.hidden = true;
  const toggle = button("▶", null, () => {
    const playing = image.hidden;
    image.hidden = !playing;
    if (playing) image.src = src;
    else image.removeAttribute("src");
    toggle.textContent = playing ? "⏸" : "▶";
    toggle.setAttribute("aria-pressed", String(playing));
  }, "still-gif-toggle");
  toggle.setAttribute("aria-label", t("chat.gifAlt"));
  toggle.setAttribute("aria-pressed", "false");
  return toggle;
}

function gifCard({ id, uploader, createdAt, previewUrl, flash }) {
  const image = picture({ src: previewUrl, alt: t("desk.media.gifAlt"), loading: "lazy" });
  return el("article", { class: "attachment-card gif-review-card" },
    el("p", { text: t("desk.media.gifUploaded", { uploader, when: dateTime(createdAt) }) }),
    reducedMotion() ? [image, stillGif(image), flashLine(`gif:${id}`, previewUrl, flash, [])] : checked(`gif:${id}`, previewUrl, flash, image),
    decisions(actionButton("gif-approve", t("desk.media.approveGif"), { icon: "check", gifId: id }),
      actionButton("gif-reject", t("desk.media.rejectGif"), { icon: "x", gifId: id }, "button button-danger")));
}

// Big as well as small: something can hide at the size it's used at.
function emojiCard({ id, name, uploader, createdAt, previewUrl, flash }) {
  const images = [EMOJI_SMALL, EMOJI_BIG].map((size) => picture({
    src: previewUrl, alt: size === EMOJI_SMALL ? t("desk.media.emojiAlt", { name }) : "", width: size, height: size, loading: "lazy",
  }));
  return el("article", { class: "attachment-card emoji-review-card" },
    el("h3", { text: `:${name}:` }),
    el("p", { class: "muted", text: t("desk.media.gifUploaded", { uploader, when: dateTime(createdAt) }) }),
    el("div", { class: "emoji-review-previews" }, images),
    flashLine(`emoji:${id}`, previewUrl, flash, images),
    decisions(actionButton("emoji-approve", t("desk.media.approve"), { icon: "check", emojiId: id }, "button button-primary"),
      actionButton("emoji-reject", t("desk.media.reject"), { icon: "x", emojiId: id }, "button button-danger")));
}

const PARTS = Object.freeze([
  { field: "attachments", label: "admin.section.images", lede: "admin.lede.images", look: "attachment-queue", none: "desk.media.attachmentsEmpty", card: attachmentCard },
  { field: "avatars", label: "admin.section.avatars", lede: "admin.lede.avatars", look: "avatar-queue", none: "desk.media.avatarsEmpty", card: avatarCard },
  { field: "gifs", label: "admin.section.gifs", lede: "admin.lede.gifs", look: "gif-review-queue", none: "desk.media.gifsEmpty", card: gifCard },
  { field: "emoji", label: "communityEmoji.title", lede: "admin.lede.emoji", look: "emoji-review-queue", none: "desk.media.emojiEmpty", card: emojiCard },
]);

export const media = {
  load: (ask) => Promise.all(PARTS.map(async ({ field }) => (await ask(`/api/admin/${field}`))[field])),
  build: (lists) => PARTS.map(({ label, lede, look, none, card }, index) => deskPart(label, lede,
    el("div", { class: look }, lists[index].length ? lists[index].map(card) : empty(none)))),
};

const cssCard = ({ username, bytes, css, userId, version }) => el("div", { class: "css-queue-item" },
  el("p", { class: "css-queue-head", text: t("admin.cssHead", { username, bytes }) }),
  el("pre", { class: "css-queue-preview", text: css }),
  actionButton("css-approve", t("admin.approve"), { icon: "check", userId, version: version || "" }),
  actionButton("css-reject", t("admin.reject"), { icon: "x", userId, version: version || "" }, "button button-quiet"));

export const css = {
  load: (ask) => ask("/api/admin/css"),
  build: ({ cssSubmissions: all }) => el("div", { class: "css-queue" }, all.length ? all.map(cssCard) : empty("admin.noCss")),
};

function hiddenHead({ author: { username: author }, banReason, banExpiresAt, autoModReason }) {
  if (autoModReason && !banReason) return t("admin.hiddenByAutoMod", { author, reason: autoModReason });
  const why = banReason ? "Ban" : "Post";
  return t(`admin.hidden${why}${banExpiresAt ? "Until" : "Permanent"}`, { author, reason: banReason, when: dateTime(banExpiresAt) });
}

// A banned member's posts come back with the ban, and a picture's post when
// the picture gets its yes. Only what staff hid can be put back here.
const hiddenCard = (post) => el("div", { class: "hidden-post-item" },
  el("p", { class: "hidden-post-head", text: hiddenHead(post) }),
  el("p", { class: "hidden-post-body", text: post.body }),
  el("p", { class: "hidden-post-when", text: dateTime(post.createdAt) }),
  el("a", { class: "button button-quiet", href: `/posts/${post.threadId}`, text: t(post.threadId === post.id ? "admin.openPost" : "admin.openThread") }),
  post.visibility === "hidden" && !post.staged && actionButton("post-restore", t("admin.restore"), { icon: "undo-2", postId: post.id }));

export const hidden = {
  load: (ask) => ask("/api/admin/hidden"),
  build: ({ hidden: all }) => el("div", { class: "hidden-posts-queue" }, all.length ? all.map(hiddenCard) : empty("admin.nothingHidden")),
};
