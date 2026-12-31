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

// The wall on a profile: visitors write on it, the profile's owner can pin.
import { api } from "../core/api.js";
import { el, panel, setMessage } from "../core/dom.js";
import { submitButton, textareaField } from "../core/forms.js";
import { currentLocale, t } from "../core/i18n.js";
import { chip, profileHref } from "../core/people.js";
import { rerender } from "../core/router.js";
import { renderText } from "../text/index.js";
import { actionButton } from "./bits.js";

const MAX_CHARS = 280;
const ROLES = Object.freeze({ owner: "wall.roleOwner", admin: "wall.roleAdmin" });

/** What the box says after "reply": the name in front once, the rest as it was typed. */
export function withMention(typed, username, max = MAX_CHARS) {
  const [text, mention] = [typed.trimStart(), `@${username} `];
  return (text.startsWith(mention) ? text : mention + text).slice(0, max);
}

function replyButton(username, box) {
  const button = el("button", { type: "button", class: "button button-quiet wall-reply", icon: "reply", "aria-label": t("wall.replyAria", { name: username }), text: t("wall.reply") });
  button.addEventListener("click", () => {
    box.value = withMention(box.value, username);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  });
  return button;
}

function note({ id, author, body, createdAt, pinnedAt }, { viewer, ownWall, box }) {
  const pin = pinnedAt ? ["wall-unpin", t("wall.unpin"), t("wall.unpinAria")] : ["wall-pin", t("wall.pin"), t("wall.pinAria")];
  const pinButton = ownWall && actionButton(pin[0], pin[1], "button button-quiet", { icon: "pin", wallPostId: id });
  if (pinButton) pinButton.setAttribute("aria-label", pin[2]);
  return el("div", { class: pinnedAt ? "wall-post wall-post-pinned" : "wall-post" },
    el("div", { class: "wall-post-header" },
      el("a", { class: "wall-post-author", href: profileHref(author.username), "data-app-link": "", text: author.username }),
      Object.hasOwn(ROLES, author.role ?? "") && chip(author.role, t(ROLES[author.role])),
      pinnedAt && el("span", { class: "post-pinned", text: t("wall.pinned") }),
      el("time", { class: "wall-post-time", datetime: createdAt, text: new Date(createdAt).toLocaleString(currentLocale()) })),
    el("div", { class: "wall-post-body" }, renderText(body, { author })),
    viewer && Number(author.id) !== Number(viewer.id) && replyButton(author.username, box),
    pinButton);
}

/** The wall fills itself in; the profile doesn't wait for it. */
export function wallPanel(profile, viewer) {
  const field = viewer && textareaField({
    id: `${profile.id}-wall-body`, name: "body", label: t("wall.postLabel"), rows: 3, maxlength: MAX_CHARS, required: true, counter: true, shortcut: true,
  });
  const list = el("div", { class: "wall-list" });
  const wall = panel({ icon: "chat", text: t("wall.title") }, t("wall.intro"),
    field && el("form", { data: { form: "wall-post", ownerId: profile.id } }, field, submitButton(t("wall.postButton"))), list);
  wall.classList.add("profile-wall");
  const say = (text) => list.replaceChildren(el("p", { class: "empty-state", text }));
  const known = { viewer, ownWall: Boolean(viewer) && Number(viewer.id) === Number(profile.id), box: field?.querySelector("textarea") };
  api(`/api/users/${encodeURIComponent(profile.id)}/wall`).then(({ wall: notes }) => {
    if (notes.length) list.replaceChildren(...notes.map((one) => note(one, known)));
    else say(t(viewer ? "wall.emptyViewer" : "wall.emptyGuest"));
  }).catch(() => say(t("wall.loadFailed")));
  return wall;
}

async function writeOnWall(sent, text) {
  await api(`/api/users/${encodeURIComponent(sent.dataset.ownerId)}/wall`, { method: "POST", body: { body: text("body") } });
  await rerender();
  setMessage(t("wall.posted"));
}

const pinning = (method, said) => async ({ dataset: { wallPostId } }) => {
  await api(`/api/wall/${encodeURIComponent(wallPostId)}/pin`, { method });
  await rerender();
  setMessage(t(said));
};

export const ACTIONS = { "wall-pin": pinning("POST", "wall.pinnedMsg"), "wall-unpin": pinning("DELETE", "wall.unpinnedMsg") };
export const FORMS = { "wall-post": writeOnWall };
