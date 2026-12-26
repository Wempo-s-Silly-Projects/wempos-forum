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

// Group chats: making one, and the strip above its messages with who's in it.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { state } from "../core/state.js";

const NAME_MAX = 60;

const plainName = (text) => text.trim().replace(/^@/, "");
/** "ann, @bob" is two names. */
export const namesIn = (text) => text.split(",").map(plainName).filter(Boolean);

const textInput = (className, label, options = {}) =>
  el("input", { type: "text", class: className, autocomplete: "off", placeholder: label, "aria-label": label, ...options });

/** A one-line form that can't be sent twice at once. send() may throw; failed(message) shows it. */
function smallForm(className, fields, button, send, failed, fallback) {
  const submit = el("button", { type: "submit", class: button.class, text: button.text });
  return el("form", { class: className, on: {
    async submit(event) {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        await send();
      } catch (error) {
        failed(error.message || t(fallback));
      } finally {
        submit.disabled = false;
      }
    },
  } }, fields, submit);
}

/** open(id) shows the new group. */
export function newGroupBox(open, failed) {
  const members = textInput("chat-widget-new-group-members", t("dm.groupMembers"), { required: true });
  const name = textInput("chat-widget-new-group-name", t("dm.groupName"), { maxlength: NAME_MAX });
  const box = el("details", { class: "chat-widget-new-group" }, el("summary", { class: "chat-widget-new-group-summary", text: t("dm.newGroup") }));
  box.append(smallForm("chat-widget-new-group-form", [members, name], { class: "button button-primary chat-widget-new-group-send", text: t("dm.createGroup") }, async () => {
    const usernames = namesIn(members.value);
    if (!usernames.length) return;
    const { id } = await api("/api/dm/groups", { method: "POST", body: { usernames, name: name.value } });
    members.value = "";
    name.value = "";
    box.open = false;
    await open(id);
  }, failed, "dm.groupFailed"));
  return box;
}

/**
 * Who's in the group; whoever made it can rename it, add people and take them
 * out. changed(): ask for the group again. left(): you're out.
 */
export function groupStrip(path, { changed, left, failed }) {
  const box = el("details", { class: "chat-widget-group-manage" });
  const run = async (work) => {
    try {
      await work();
    } catch (error) {
      failed(error.message || t("dm.manageFailed"));
    }
  };
  const change = async (where, options) => {
    await api(path + where, options);
    await changed();
  };

  const memberItem = ({ id, username }, canRemove) => el("li", { class: "chat-widget-group-member" }, username, canRemove && el("button", {
    type: "button", class: "chat-widget-group-remove", "aria-label": t("dm.removeMember", { name: username }), text: "×",
    on: { click: () => run(() => change(`/members/${encodeURIComponent(id)}`, { method: "DELETE" })) },
  }));

  let current = "";
  const rename = textInput("chat-widget-group-rename-input", t("dm.groupNameLabel"), { maxlength: NAME_MAX });
  const renameForm = smallForm("chat-widget-group-rename", rename, { class: "button chat-widget-group-rename-send", text: t("dm.renameGroup") }, async () => {
    const name = rename.value.trim();
    // An empty name is fine: the group goes by its members again.
    if (name !== current) await change("", { method: "PATCH", body: { name } });
  }, failed, "dm.manageFailed");

  const add = textInput("chat-widget-group-add-input", t("dm.addMemberPlaceholder"), { "aria-label": t("dm.addMember") });
  const addForm = smallForm("chat-widget-group-add", add, { class: "button chat-widget-group-add-send", text: t("dm.addMember") }, async () => {
    const username = plainName(add.value);
    if (!username) return;
    await api(`${path}/members`, { method: "POST", body: { username } });
    add.value = "";
    await changed();
  }, failed, "dm.manageFailed");

  const leave = el("button", { type: "button", class: "button chat-widget-group-leave", text: t("dm.leaveGroup"), on: {
    click: () => confirm(t("dm.leaveConfirm")) && run(async () => {
      await api(`${path}/leave`, { method: "POST" });
      await left();
    }),
  } });

  const count = el("summary", { class: "chat-widget-group-count" });
  const list = el("ul", { class: "chat-widget-group-members" });
  box.append(count, list, renameForm, addForm, leave);

  return {
    box,
    /** Only what changed is touched, so a half-typed name stays. */
    update({ members = [], name, canManage }) {
      count.textContent = tn("dm.membersCount", members.length);
      list.replaceChildren(...members.map((member) => memberItem(member, canManage && Number(member.id) !== Number(state.user?.id))));
      for (const managing of [renameForm, addForm]) managing.hidden = !canManage;
      const now = name?.trim() ?? "";
      if (rename.value.trim() === current) rename.value = now;
      current = now;
    },
  };
}
