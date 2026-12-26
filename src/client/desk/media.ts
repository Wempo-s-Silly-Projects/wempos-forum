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

// v4.0 plan 5 (spec step 6), task 1: the moderation desk's media review queues (attachments, avatars, GIFs) section
// builders — bodies moved verbatim out of ../admin.js (now dissolved).
import { addText } from "../forms.ts";
import { prefersReducedMotion } from "../focus-utils.ts";
import { currentLocale, t, tn } from "../i18n.ts";
import { stillGifToggle } from "../still-gif.ts";
import { createPolyWorldCard, POLY_WORLD_MIME } from "../embeds/poly-world-card.ts";

// Pending image moderation queue (plan Task 6/7): oldest uploads first from
// GET /api/admin/attachments. Mirrors the avatar queue above, sized down to a
// small strip preview; the preview URL can 404 (pending bytes serve only to
// the uploader and mods), so the <img> hides itself on error.
/** One attachment waiting for review. */
interface PendingAttachment {
  id: number | string;
  postId: unknown;
  uploader: string;
  createdAt: string | number;
  chunkCount: number;
  mime: string;
  sizeBytes: number;
}

/** One avatar waiting for review. */
interface PendingAvatar {
  userId: unknown;
  username: string;
  uploadedAt: string | number;
  avatarUrl: string;
  pendingVersion?: unknown;
}

/** One community emoji waiting for review. */
interface PendingEmoji {
  id: unknown;
  name: string;
  uploader: string;
  createdAt: string | number;
  previewUrl: string;
}

/** One uploaded GIF waiting for review. */
interface PendingGif {
  id: unknown;
  uploader: string;
  createdAt: string | number;
  previewUrl: string;
}

function createAttachmentQueue(attachments: readonly PendingAttachment[], document: Document): HTMLDivElement {
  const list = document.createElement("div");
  list.className = "attachment-queue";
  if (!attachments.length) {
    addText(document, list, "p", t("desk.media.attachmentsEmpty"), "empty-state");
    return list;
  }
  for (const attachment of attachments) {
    const card = document.createElement("article");
    card.className = "attachment-card";
    addText(document, card, "h3", attachment.uploader);
    addText(document, card, "p",
      t("desk.media.attachmentPost", { postId: attachment.postId, when: new Date(attachment.createdAt).toLocaleString(currentLocale()) }));
    addText(document, card, "p",
      // sizeBytes/chunkCount come from SQL aggregation over the attachment's
      // D1 chunks (display-only; size is what moderation acts on).
      tn("desk.media.attachmentMeta", attachment.chunkCount, { mime: attachment.mime, kb: Math.max(1, Math.ceil(attachment.sizeBytes / 1024)) }), "muted");
    if (attachment.mime === POLY_WORLD_MIME) {
      // A `.poly` world: staff open it in 3D like readers will.
      card.append(createPolyWorldCard(document, { url: `/api/attachments/${attachment.id}` }));
    } else {
      const image = document.createElement("img");
      image.className = "attachment-preview";
      image.src = `/api/attachments/${attachment.id}`;
      image.alt = t("desk.media.attachmentAlt", { uploader: attachment.uploader });
      image.loading = "lazy";
      image.addEventListener("error", () => image.remove());
      card.append(image);
    }
    const actions = document.createElement("div");
    actions.className = "form-actions";
    for (const [formName, label, className] of [
      ["admin-attachment-approve", t("desk.media.approve"), "button button-primary"],
      ["admin-attachment-reject", t("desk.media.reject"), "button button-danger"],
    ] as const) {
      const form = document.createElement("form");
      form.dataset.form = formName;
      form.dataset.attachmentId = String(attachment.id);
      const button = document.createElement("button");
      button.type = "submit";
      button.className = className;
      button.textContent = label;
      form.append(button);
      actions.append(form);
    }
    card.append(actions);
    list.append(card);
  }
  return list;
}

// Pending avatar moderation queue (spec §9): oldest uploads first from
// GET /api/admin/avatars. The preview URL can 404 (serving is gated), so the
// <img> hides itself on error instead of showing a broken image.
function createAvatarQueue(avatars: readonly PendingAvatar[], document: Document): HTMLDivElement {
  const list = document.createElement("div");
  list.className = "avatar-queue";
  if (!avatars.length) {
    addText(document, list, "p", t("desk.media.avatarsEmpty"), "empty-state");
    return list;
  }
  for (const avatar of avatars) {
    const card = document.createElement("article");
    card.className = "avatar-card";
    addText(document, card, "h3", avatar.username);
    addText(document, card, "p", t("desk.media.avatarUploaded", { when: new Date(avatar.uploadedAt).toLocaleString(currentLocale()) }));
    const image = document.createElement("img");
    image.className = "avatar avatar-preview";
    image.src = avatar.avatarUrl;
    image.alt = t("desk.media.avatarAlt", { username: avatar.username });
    image.addEventListener("error", () => image.remove());
    card.append(image);
    const actions = document.createElement("div");
    actions.className = "form-actions";
    for (const [formName, label, className] of [
      ["admin-avatar-approve", t("desk.media.approve"), "button button-primary"],
      ["admin-avatar-reject", t("desk.media.reject"), "button button-danger"],
    ] as const) {
      const form = document.createElement("form");
      form.dataset.form = formName;
      form.dataset.userId = String(avatar.userId);
      // The reviewed version rides every decision; the server matches it on
      // approve so a replacement upload can't inherit a stale review.
      form.dataset.pendingVersion = String(avatar.pendingVersion || "");
      const button = document.createElement("button");
      button.type = "submit";
      button.className = className;
      button.textContent = label;
      form.append(button);
      actions.append(form);
    }
    card.append(actions);
    list.append(card);
  }
  return list;
}


function createGifQueue(gifs: readonly PendingGif[], document: Document): HTMLDivElement {
  const list = document.createElement("div");
  list.className = "gif-review-queue";
  if (!gifs.length) {
    addText(document, list, "p", t("desk.media.gifsEmpty"), "empty-state");
    return list;
  }
  for (const gif of gifs) {
    const card = document.createElement("article");
    card.className = "attachment-card gif-review-card";
    addText(document, card, "p", t("desk.media.gifUploaded", { uploader: gif.uploader, when: new Date(gif.createdAt).toLocaleString(currentLocale()) }));
    const image = document.createElement("img");
    image.src = gif.previewUrl;
    image.alt = t("desk.media.gifAlt");
    image.loading = "lazy";
    image.addEventListener("error", () => { image.hidden = true; });
    const actions = document.createElement("div");
    actions.className = "form-actions";
    for (const [decision, label] of [["approve", t("desk.media.approveGif")], ["reject", t("desk.media.rejectGif")]] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = decision === "approve" ? "button" : "button button-danger";
      button.dataset.action = decision === "approve" ? "gif-approve" : "gif-reject";
      button.dataset.gifId = String(gif.id);
      button.textContent = label;
      actions.append(button);
    }
    card.append(image);
    // Reduced motion: the still first frame plus chat's play/pause badge.
    const toggle = prefersReducedMotion()
      ? stillGifToggle(document, image, {
        label: t("chat.gifAlt"), buttonClass: "still-gif-toggle", stillClass: "gif-review-still", host: card,
      })
      : null;
    if (toggle) card.append(toggle);
    card.append(actions);
    list.append(card);
  }
  return list;
}

// Community emoji queue (2026-12-18): the picture at emoji size and at a
// bigger size (so a detail hidden at 24px is still seen), its :name:, who
// sent it. Approve adds it for everyone; reject deletes it.
function createEmojiQueue(emoji: readonly PendingEmoji[], document: Document): HTMLDivElement {
  const list = document.createElement("div");
  list.className = "emoji-review-queue";
  if (!emoji.length) {
    addText(document, list, "p", t("desk.media.emojiEmpty"), "empty-state");
    return list;
  }
  for (const item of emoji) {
    const card = document.createElement("article");
    card.className = "attachment-card emoji-review-card";
    addText(document, card, "h3", ":" + item.name + ":");
    addText(document, card, "p", t("desk.media.gifUploaded", { uploader: item.uploader, when: new Date(item.createdAt).toLocaleString(currentLocale()) }), "muted");
    const previews = document.createElement("div");
    previews.className = "emoji-review-previews";
    for (const size of [24, 96]) {
      const image = document.createElement("img");
      image.src = item.previewUrl;
      image.alt = size === 24 ? t("desk.media.emojiAlt", { name: item.name }) : "";
      image.width = size;
      image.height = size;
      image.loading = "lazy";
      image.addEventListener("error", () => { image.hidden = true; });
      previews.append(image);
    }
    card.append(previews);
    const actions = document.createElement("div");
    actions.className = "form-actions";
    for (const [decision, label] of [["approve", t("desk.media.approve")], ["reject", t("desk.media.reject")]] as const) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = decision === "approve" ? "button button-primary" : "button button-danger";
      button.dataset.action = decision === "approve" ? "emoji-approve" : "emoji-reject";
      button.dataset.emojiId = String(item.id);
      button.textContent = label;
      actions.append(button);
    }
    card.append(actions);
    list.append(card);
  }
  return list;
}

export {
  createAttachmentQueue,
  createEmojiQueue,
  createAvatarQueue,
  createGifQueue,
};
