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

// Profile wall (v4.0, owner's ask): visitors leave short posts on a member's
// profile; the profile OWNER may pin/unpin wall posts and can do nothing else
// to them. The wall renders below the profile's posts and fetches its own
// payload (GET /api/users/:id/wall) so the profile route stays untouched.
// Everything lands through textContent/CSSOM — the CSP stays pure.
import { api } from "./api.ts";
import { addSubmit, createPanel, element, mainContent, setMessage } from "./dom.ts";
import { createTextarea } from "./forms.ts";
import { state } from "./state.ts";
import { currentLocale, t } from "./i18n.ts";
import type { LinkAuthor } from "./plain-links.ts";
import { renderBodyBlocks } from "./render.ts";
import { createWallReplyButton } from "./wall-reply.ts";

const WALL_MAX_CHARS = 280;

// Wave 2026-11-21-13 F3 / wave 24: wall posts read like posts — the post
// page's own per-block renderer (paragraphs, quotes, lists, code fences, each
// run parsed inline), so spoilers split the same way maskSpoilers splits
// them. createElement/textContent only.
interface WallPost {
  id: unknown;
  pinnedAt?: unknown;
  author: { id: unknown; username: string; role?: string; isNew?: boolean };
  createdAt: string;
  body: unknown;
}

export function renderWallBody(document: Document, text: unknown, author: LinkAuthor | null = null): HTMLDivElement {
  const body = document.createElement("div");
  body.className = "wall-post-body";
  renderBodyBlocks({ body: text, author }, document, body);
  return body;
}

// Builds the wall panel and fills it from the API (the caller does not
// await — the profile render never blocks on the wall fetch). The read
// starts at once; the panel goes on the page after `above` settles (the
// profile's recent-threads panel), so that panel filling in later never
// moves the wall (layout shift). Nothing lands if the route moved on.
export async function renderProfileWall(
  profile: { id: string | number },
  above: Promise<unknown> = Promise.resolve(),
): Promise<void> {
  const version = state.renderVersion;
  const wallRead = api<{ wall: readonly WallPost[] }>("/api/users/" + encodeURIComponent(profile.id) + "/wall");
  // Handled below; this keeps an early failure from showing as unhandled.
  wallRead.catch(() => {});
  await above.catch(() => {});
  if (version !== state.renderVersion) return;
  const panel = createPanel(t("wall.title"), t("wall.intro"));
  panel.classList.add("profile-wall");
  mainContent().append(panel);
  const viewer = state.currentUser;
  const isOwner = Boolean(viewer && Number(viewer.id) === Number(profile.id));
  // Signed-in members get the wall composer; guests just read. The form's
  // dataset carries the wall owner so the submit handler posts to the right
  // wall even after rerenders.
  if (viewer) {
    const form = document.createElement("form");
    form.dataset.form = "wall-post";
    form.dataset.ownerId = String(profile.id);
    form.append(createTextarea(document, {
      id: `${profile.id}-wall-body`, name: "body", label: t("wall.postLabel"),
      rows: 3, maxLength: WALL_MAX_CHARS, required: true, counter: true, submitShortcut: true,
    }));
    addSubmit(form, t("wall.postButton"));
    panel.append(form);
  }
  let data: { wall: readonly WallPost[] };
  try {
    data = await wallRead;
  } catch {
    panel.append(element("p", "empty-state", t("wall.loadFailed")));
    return;
  }
  const list = element("div", "wall-list");
  if (!data.wall.length) {
    list.append(element("p", "empty-state", viewer ? t("wall.emptyViewer") : t("wall.emptyGuest")));
  }
  for (const post of data.wall) {
    const row = element("div", "wall-post");
    if (post.pinnedAt) row.classList.add("wall-post-pinned");
    const header = element("div", "wall-post-header");
    const author = element("a", "wall-post-author", post.author.username);
    author.href = "/users/" + encodeURIComponent(post.author.username);
    author.setAttribute("data-app-link", "");
    header.append(author);
    if (post.author.role === "owner" || post.author.role === "admin") {
      header.append(element("span", "role-badge role-badge-" + post.author.role,
        post.author.role === "owner" ? t("wall.roleOwner") : t("wall.roleAdmin")));
    }
    if (post.pinnedAt) header.append(element("span", "post-pinned", t("wall.pinned")));
    const when = element("time", "wall-post-time");
    when.dateTime = post.createdAt;
    when.textContent = new Date(post.createdAt).toLocaleString(currentLocale());
    header.append(when);
    row.append(header);
    row.append(renderWallBody(document, post.body, post.author));
    // Wave 5.9 F3: Reply puts "@name " in the wall box (members, not on
    // their own posts; nothing is sent until they post).
    if (viewer && Number(post.author.id) !== Number(viewer.id)) {
      row.append(createWallReplyButton(document, post.author.username,
        // The id belongs to the wall composer's <textarea> built above.
        () => document.getElementById(`${profile.id}-wall-body`) as HTMLTextAreaElement | null, WALL_MAX_CHARS));
    }
    // Pin control: the wall OWNER's single affordance. The dataset rides the
    // payload's pinnedAt, so a re-render refetch decides the state.
    if (isOwner) {
      const pin = element("button", "button button-quiet",
        post.pinnedAt ? t("wall.unpin") : t("wall.pin"));
      pin.type = "button";
      pin.dataset.action = post.pinnedAt ? "wall-unpin" : "wall-pin";
      pin.dataset.wallPostId = String(post.id);
      pin.setAttribute("aria-label",
        post.pinnedAt ? t("wall.unpinAria") : t("wall.pinAria"));
      row.append(pin);
    }
    list.append(row);
  }
  panel.append(list);
}

// The registration seam: merged into submitForm/handleButtonAction's dispatch
// maps (the same shape the auth/feed route modules export).
export const FORM_HANDLERS = {
  "wall-post": async (form: HTMLFormElement, text: (name: string) => string) => {
    await api("/api/users/" + encodeURIComponent(String(form.dataset.ownerId)) + "/wall", {
      method: "POST",
      body: { body: text("body") },
    });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t("wall.posted"));
  },
};

export const ACTIONS = {
  "wall-pin": async (button: HTMLElement) => {
    await api("/api/wall/" + encodeURIComponent(String(button.dataset.wallPostId)) + "/pin", { method: "POST" });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t("wall.pinnedMsg"));
  },
  "wall-unpin": async (button: HTMLElement) => {
    await api("/api/wall/" + encodeURIComponent(String(button.dataset.wallPostId)) + "/pin", { method: "DELETE" });
    await state.renderRoute?.(state.activeRoute);
    setMessage(t("wall.unpinnedMsg"));
  },
};
