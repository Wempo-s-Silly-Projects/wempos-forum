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

// The buttons on a post card that work the same wherever the card is.
import { api } from "../core/api.js";
import { deliver } from "../core/deliver.js";
import { askFirst, closeQuestion } from "../core/dialogs.js";
import { el, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { navigate, rerender } from "../core/router.js";
import { state } from "../core/state.js";
import { timeTag } from "../core/time.js";
import { safeFeaturedLink } from "../shared/featured-link.js";
import { maskSpoilers } from "../shared/markdown-core.js";

const threadHere = () => (state.page.name === "post" ? state.page.id : null);
const postPath = (button, rest) => `/api/posts/${Number(button.dataset.postId)}/${rest}`;

async function change(path, options, message) {
  await api(path, options);
  await rerender();
  if (message) setMessage(message);
}

/** A button that switches something on and off. key: the data attribute that says which it is now. */
const switcher = (key, path, method, [added, removed]) => (button) => {
  const isOn = button.dataset[key] === "1";
  return change(postPath(button, path), { method: isOn ? "DELETE" : method }, t(isOn ? removed : added));
};

/** A change that may wait for a signal; the last one per slot counts. */
async function settle(button, slot, request, message) {
  const content = { kind: "set", slot, target: Number(button.dataset.postId), threadId: threadHere(), path: `/api/posts/{post}/${slot}`, ...request };
  if (!await deliver(content)) return;
  await rerender();
  if (message) setMessage(message);
}

const react = (button) => settle(button, "reaction", button.dataset.state === "active" ? { method: "DELETE" } : { method: "PUT", data: { value: button.dataset.value } });

const bookmark = (button) => {
  const isOn = button.dataset.bookmarked === "1";
  return settle(button, "bookmark", { method: isOn ? "DELETE" : "PUT" }, t(isOn ? "feed.bookmarkRemoved" : "feed.bookmarkSaved"));
};

async function changeFeaturedLink(button) {
  const typed = prompt(t("featuredLink.prompt"), button.dataset.featuredLink ?? "");
  if (typed === null) return;
  const url = safeFeaturedLink(typed);
  if (!typed.trim()) await change(postPath(button, "featured-link"), { method: "DELETE" }, t("featuredLink.removed"));
  else if (url) await change(postPath(button, "featured-link"), { method: "PUT", body: { url } }, t("featuredLink.saved"));
  else setMessage(t("featuredLink.bad"), true);
}

const DECIDED = { open: "feed.suggestionReopened", declined: "feed.suggestionDeclined", resolved: "feed.suggestionResolved" };
const decide = (button) => change(postPath(button, "suggestion-status"), { method: "POST", body: { status: button.dataset.status } }, t(DECIDED[button.dataset.status]));

// Deleting a post takes everybody's replies with it; deleting a reply leaves the ones under it.
function deletePost(button) {
  const postId = Number(button.dataset.postId);
  const kind = button.dataset.deleteScope === "reply" ? "Reply" : "Thread";
  askFirst(t(`profile.delete${kind}Title`), t(`profile.delete${kind}Body`), "delete", async () => {
    const isGone = await deliver({ kind: "delete", target: postId, threadId: threadHere() });
    closeQuestion();
    if (!isGone) return;
    // Back must not open the page of a post that's gone.
    if (state.page.name === "post" && state.page.id === postId) await navigate("/", { replace: true });
    else await rerender();
    setMessage(t("profile.postDeleted"));
  });
}

const earlierVersion = ({ editedAt, body }) => el("div", { class: "edit-history-entry" },
  timeTag(editedAt, { class: "edit-history-time" }), el("p", { class: "edit-history-body", text: maskSpoilers(body) }));

async function showHistory(button) {
  const card = button.closest("article.post-card");
  const open = card.querySelector(":scope > .edit-history-panel");
  if (open) {
    open.remove();
    return;
  }
  const { edits } = await api(postPath(button, "edits"));
  card.append(el("div", { class: "edit-history-panel" },
    el("p", { class: "edit-history-title", text: t("render.earlierVersions") }),
    edits?.length ? edits.map(earlierVersion) : el("p", { class: "edit-history-empty", text: t("render.noEarlierVersions") })));
}

export const ACTIONS = {
  reaction: react,
  "toggle-bookmark": bookmark,
  "toggle-subscribe": switcher("subscribed", "subscribe", "POST", ["feed.subscribed", "feed.unsubscribed"]),
  "toggle-thread-mute": switcher("muted", "mute", "PUT", ["feed.threadMuted", "feed.threadUnmuted"]),
  "pin-clear": (button) => change(`/api/threads/${Number(button.dataset.postId)}/pin-clear`, { method: "POST" }, t("pinOptions.cleared")),
  "featured-link-edit": changeFeaturedLink,
  "suggestion-status": decide,
  "delete-post": deletePost,
  "edit-history": showHistory,
};
