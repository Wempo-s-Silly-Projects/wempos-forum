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

// The people around a member: who they follow and who they blocked.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { askFirst, closeQuestion } from "../core/dialogs.js";
import { el, panel, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { rerender } from "../core/router.js";

const followUrl = (username) => `/api/users/${encodeURIComponent(username)}/follow`;
const empty = (text) => el("p", { class: "empty-state", text });

/** Fills a settings panel once its list is here. */
function listPanel(title, note, name, path, { read, row, none, failed }) {
  const list = el("div", { class: name });
  const box = panel(title, note, list);
  api(path).then((answer) => {
    const rows = read(answer) ?? [];
    list.replaceChildren(...(rows.length ? rows.map(row) : [empty(none)]));
  }, () => list.replaceChildren(empty(failed)));
  return box;
}

// ---- following ---------------------------------------------------------------------

function showFollowing(button, following) {
  button.setAttribute("aria-pressed", String(following));
  button.dataset.icon = following ? "user-check" : "user-plus";
  button.textContent = following ? t("follow.following") : t("follow.follow");
}

/** The button on somebody's profile. It asks the server first, and goes away if that fails. */
export function followButton(username) {
  const button = el("button", { type: "button", class: "button button-quiet follow-toggle", disabled: true, data: { action: "toggle-follow", username } });
  showFollowing(button, false);
  api(followUrl(username)).then(({ following }) => {
    showFollowing(button, Boolean(following));
    button.disabled = false;
  }).catch(() => button.remove());
  return button;
}

// What the button says is always the server's answer, never the click.
async function toggleFollow(button) {
  const { username } = button.dataset;
  const pressed = button.getAttribute("aria-pressed") === "true";
  button.disabled = true;
  try {
    const { following } = await api(followUrl(username), { method: pressed ? "DELETE" : "POST" });
    showFollowing(button, Boolean(following));
    setMessage(t(following ? "follow.followed" : "follow.unfollowed", { username }));
  } finally {
    button.disabled = false;
  }
}

async function unfollow({ dataset: { username } }) {
  await api(followUrl(username), { method: "DELETE" });
  await rerender();
  setMessage(t("follow.unfollowed", { username }));
}

export function followingPanel() {
  const box = listPanel({ icon: "user-check", text: t("follow.title") }, t("follow.description"), "following-list", "/api/me/following", {
    read: ({ following }) => following,
    row: ({ username }) => el("div", { class: "following-row" },
      el("a", { class: "following-name", href: profileHref(username), "data-app-link": "", text: `@${username}` }),
      el("button", { type: "button", class: "button button-secondary following-unfollow", icon: "user-minus", data: { action: "unfollow-user", username }, text: t("follow.unfollow") })),
    none: t("follow.empty"),
    failed: t("follow.loadError"),
  });
  box.classList.add("following-panel");
  return box;
}

// ---- blocking ------------------------------------------------------------------------

export const blocksPanel = () => listPanel({ icon: "ban", text: t("blocks.title") }, t("blocks.description"), "blocked-list", "/api/me/blocks", {
  read: ({ blocks }) => blocks,
  row: ({ id, username, ownDirection }) => el("div", { class: "blocked-row" },
    el("span", { class: "blocked-name", text: `@${username}` }),
    ownDirection
      ? el("button", { type: "button", class: "button button-secondary", icon: "user-check", data: { action: "unblock-user", userId: id, username }, text: t("common.unblock") })
      : el("span", { class: "muted", text: t("blocks.blockedByThem") })),
  none: t("blocks.empty"),
  failed: t("blocks.loadError"),
});

function askToBlock({ dataset: { profileId, username } }) {
  const name = username || t("profile.thisMember");
  askFirst(t("profile.blockTitle", { name }), t("profile.blockBody"), "block", async () => {
    await api(`/api/users/${Number(profileId)}/block`, { method: "POST" });
    emit("blocked", Number(profileId));
    closeQuestion();
    await rerender();
    setMessage(t("profile.blocked", { name }));
  });
}

function askToUnblock({ dataset: { userId, username } }) {
  const name = username || t("blocks.thisMember");
  askFirst(t("blocks.unblockTitle", { username: name }), t("blocks.unblockMessage"), "unblock", async () => {
    await api(`/api/users/${Number(userId)}/block`, { method: "DELETE" });
    closeQuestion();
    await rerender();
    setMessage(t("blocks.unblocked", { username: name }));
  });
}

export const ACTIONS = { "toggle-follow": toggleFollow, "unfollow-user": unfollow, "block-user": askToBlock, "unblock-user": askToUnblock };
