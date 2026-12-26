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

// The buttons and small forms on the desk's queues.
import { api } from "../core/api.js";
import { setMessage } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { memberNotes, memberPeek } from "./member-tools.js";
import { focusTitle, refreshed } from "./parts.js";
import { foundMembers } from "./people-pages.js";

const post = (path, body) => api(path, { method: "POST", ...(body && { body }) });
const inPath = encodeURIComponent;

/** Says yes or no to something waiting: path(dataset, verdict), then the page again. */
const verdict = (path, answer, message) => async ({ dataset }) => {
  await post(path(dataset, answer));
  await refreshed(t(message));
};
const both = (name, path, messages) => ({
  [`${name}-approve`]: verdict(path, "approve", `admin.msg.${messages}Approved`),
  [`${name}-reject`]: verdict(path, "reject", `admin.msg.${messages}Rejected`),
});

const avatar = (answer, message) => async ({ dataset }) => {
  // The server only answers for the picture this page showed.
  await post(`/api/admin/avatars/${dataset.userId}/${answer}`, dataset.pendingVersion ? { pendingVersion: dataset.pendingVersion } : {});
  await refreshed(t(message));
};

const settle = (kind) => async (button) => {
  await post(`/api/admin/${kind}/${inPath(button.dataset.reportId)}/resolve`);
  button.closest(".report-queue-item").remove();
  setMessage(t("admin.msg.reportResolved"));
};

const claim = (method, message) => async ({ dataset }) => {
  await api(`/api/admin/reports/${inPath(dataset.reportId)}/claim`, { method });
  await refreshed(t(message));
};

const notesPath = (memberId, noteId) => `/api/admin/members/${inPath(memberId)}/notes${noteId ? `/${inPath(noteId)}` : ""}`;

async function renewNotes(node) {
  const section = node.closest(".member-notes");
  section.replaceWith(memberNotes(await api(notesPath(section.dataset.memberId))));
}

async function restorePost(button) {
  const ids = [Number(button.dataset.postId)];
  const restore = async (extra) => {
    const { restored } = await post("/api/admin/posts/unhide", { ids, ...extra });
    await refreshed(tn("admin.msg.restored", restored));
    focusTitle();
  };
  try {
    await restore();
  } catch (error) {
    // Somebody else's hold keeps it hidden: show whose, to let go of them.
    if (!Array.isArray(error.stillHeld) || button.parentNode?.querySelector(".release-holds")) throw error;
    const { releaseHolds } = await import("./cases.js");
    button.after(releaseHolds(error.stillHeld, restore));
    setMessage(error.message, true);
  }
}

export const ACTIONS = {
  ...both("gif", ({ gifId }, answer) => `/api/admin/gifs/${inPath(gifId)}/${answer}`, "gif"),
  ...both("emoji", ({ emojiId }, answer) => `/api/admin/emoji/${inPath(emojiId)}/${answer}`, "emoji"),
  ...both("css", ({ userId, version = "" }, answer) => `/api/admin/css/${inPath(userId)}/${answer}?version=${inPath(version)}`, "css"),
  "resolve-profile-report": settle("profile-reports"),
  "resolve-dm-report": settle("dm-reports"),
  "report-claim": claim("POST", "desk.claim.claimed"),
  "report-release": claim("DELETE", "desk.claim.released"),
  "post-restore": restorePost,
  "member-peek": async (button) => {
    const region = document.getElementById(button.getAttribute("aria-controls"));
    const opening = button.getAttribute("aria-expanded") !== "true";
    if (opening && !region.childElementCount) {
      const { userId } = button.dataset;
      const [recent, notes] = await Promise.all([api(`/api/admin/users/${inPath(userId)}/recent-posts`), api(notesPath(userId))]);
      region.replaceChildren(memberPeek(recent), memberNotes(notes));
    }
    region.hidden = !opening;
    button.setAttribute("aria-expanded", String(opening));
    button.textContent = t(opening ? "desk.peek.hide" : "desk.peek.show");
  },
  "member-note-delete": async (button) => {
    await api(notesPath(button.dataset.memberId, button.dataset.noteId), { method: "DELETE" });
    await renewNotes(button);
    setMessage(t("desk.notes.deleted"));
  },
};

export const FORMS = {
  "admin-resolve": async ({ dataset }) => {
    await post(`/api/admin/reports/${dataset.reportId}/resolve`, { action: dataset.action });
    await refreshed(t("admin.msg.reportUpdated"));
  },
  "admin-avatar-approve": avatar("approve", "admin.msg.avatarApproved"),
  "admin-avatar-reject": avatar("reject", "admin.msg.avatarRejected"),
  ...both("admin-attachment", ({ attachmentId }, answer) => `/api/admin/attachments/${attachmentId}/${answer}`, "image"),
  "admin-appeal": async ({ dataset }) => {
    await post(`/api/admin/appeals/${dataset.appealId}/${dataset.decision}`);
    await refreshed(t(dataset.decision === "approve" ? "appeals.approved" : "appeals.denied"));
  },
  "admin-member-search": async (form, text) => {
    const { members } = await api(`/api/admin/users/search?q=${inPath(text("q").trim())}`);
    form.parentElement.querySelector("[data-member-search-results]").replaceChildren(foundMembers(members));
    setMessage();
  },
  "member-note-add": async (form, text) => {
    await post(notesPath(form.dataset.memberId), { body: text("body") });
    await renewNotes(form);
    setMessage(t("desk.notes.added"));
  },
};
