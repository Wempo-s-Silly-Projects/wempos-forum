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

// What staff can do about a member, on a report card and in the member search:
// ban, hide a run of posts, look at their recent posts, leave a note.
import { el } from "../core/dom.js";
import { checkboxField, form, inputField, selectField } from "../core/forms.js";
import { t, tn } from "../core/i18n.js";
import { actionButton, dateTime, empty, muted, uniqueId } from "./parts.js";

const REASON_LENGTH = 500;
const NOTE_LENGTH = 500;
const MOST_HIDDEN = 50;
const USUAL_HIDDEN = 5;
// The picker's hours; 0 is for good.
const BAN_LENGTHS = Object.freeze([[0, "durPermanent"], [24, "dur1d"], [72, "dur3d"], [168, "dur7d"], [720, "dur30d"]]);

const aboutMember = (made, userId) => {
  made.dataset.userId = userId;
  return made;
};

export const reasonForm = (name, userId, label, button, required = false) => aboutMember(form(name, [
  inputField({ id: uniqueId("reason"), name: "reason", label, required, maxlength: REASON_LENGTH }),
], button), userId);

// Only the owner can block a whole network.
export const banForm = (member, viewer) => aboutMember(form("admin-ban", [
  inputField({ id: uniqueId("ban-reason"), name: "reason", label: t("desk.bans.reasonLabel", { username: member.username }), required: true, maxlength: REASON_LENGTH }),
  selectField({
    id: uniqueId("ban-duration"), name: "duration", label: t("desk.bans.durationLabel"), description: t("desk.bans.durationHelp"),
    options: BAN_LENGTHS.map(([hours, key]) => ({ value: hours, label: t(`desk.bans.${key}`) })),
  }),
  viewer.role === "owner" && checkboxField({ id: uniqueId("ban-ip"), name: "ipBan", label: t("desk.bans.ipLabel"), description: t("desk.bans.ipHelp") }),
].filter(Boolean), t("desk.bans.banButton")), member.id);

export const unbanForm = (member, button) =>
  reasonForm("admin-unban", member.id, t("desk.bans.unbanReason", { username: member.username }), button, true);

export function hideRecentForm(member) {
  const id = uniqueId("hide-recent");
  return el("form", { class: "hide-recent-form", data: { form: "admin-hide-recent", userId: member.id, username: member.username } },
    el("label", { for: id, text: t("desk.hideRecent.label", { username: member.username }) }),
    el("input", { id, name: "count", type: "number", min: 1, max: MOST_HIDDEN, value: String(USUAL_HIDDEN), required: true }),
    el("button", { type: "submit", class: "button button-danger", icon: "eye-off", text: t("desk.hideRecent.button") }));
}

/** Opens the member's recent posts and the staff's notes; they load on the first click. */
export function peekToggle(userId) {
  const id = uniqueId("member-peek");
  const toggle = actionButton("member-peek", t("desk.peek.show"), { icon: "eye", userId }, "button button-quiet");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", id);
  return el("div", { class: "member-peek-wrap" }, toggle, el("div", { id, class: "member-peek-region", hidden: true }));
}

const peekPost = (post) => el("li", { class: "member-peek-item" },
  el("p", { class: "member-peek-meta" }, el("a", { href: `/posts/${post.threadId}`, text: dateTime(post.createdAt) }),
    post.hidden && el("span", { class: "member-peek-hidden", text: t("desk.peek.hiddenTag") })),
  el("p", { class: "member-peek-body", text: post.body }));

export const memberPeek = ({ member, publicCount, activeBan, posts }) => el("section", { class: "member-peek" },
  el("h3", { class: "member-peek-title", icon: "eye", text: t("desk.peek.title", { username: member.username }) }),
  muted([tn("desk.peek.publicCount", publicCount), activeBan && t("desk.peek.banned")].filter(Boolean).join(" · ")),
  posts.length ? el("ol", { class: "member-peek-list" }, posts.map(peekPost)) : empty("desk.peek.empty"));

const memberNote = (memberId, note) => el("li", { class: "member-note" },
  el("p", { class: "member-note-body", text: note.body }),
  el("p", { class: "member-note-meta muted", text: t("desk.notes.by", { username: note.author?.username ?? "", date: dateTime(note.createdAt) }) }),
  actionButton("member-note-delete", t("desk.notes.delete"), { icon: "trash", memberId, noteId: note.id }, "button button-quiet"));

/** The staff's own notes about a member. The member never sees them. */
export function memberNotes({ member, notes }) {
  const id = `member-note-${member.id}`;
  return el("section", { class: "member-notes", data: { memberId: member.id } },
    el("h4", { class: "member-notes-title", icon: "clipboard", text: t("desk.notes.title") }),
    el("p", { class: "member-notes-hint muted", text: t("desk.notes.hint") }),
    notes.length ? el("ol", { class: "member-notes-list" }, notes.map((note) => memberNote(member.id, note))) : empty("desk.notes.empty"),
    el("form", { class: "member-note-form", data: { form: "member-note-add", memberId: member.id } },
      el("label", { for: id, text: t("desk.notes.label", { username: member.username }) }),
      el("textarea", { id, name: "body", rows: 2, maxlength: NOTE_LENGTH, required: true }),
      el("button", { type: "submit", class: "button button-secondary", icon: "plus", text: t("desk.notes.add") })));
}
