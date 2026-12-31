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

// Bans, the member search, appeals, and the two waiting rooms: new members
// and new members' posts.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { form, inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { roleChip } from "../core/people.js";
import { unbanForm } from "./member-tools.js";
import { actions, button, dateOnly, dateTime, empty, errorText, list, muted, oneButtonForm, outcomeLabel, pictureWords, statusLine, whileBusy } from "./parts.js";

const NAME_LENGTH = 24;

const banCard = ({ user, reason, expiresAt }) => el("article", { class: "ban-card" },
  el("h3", { text: user.username }),
  el("p", { text: t("desk.bans.reason", { reason }) }),
  expiresAt && el("p", { text: t("desk.bans.expires", { when: dateTime(expiresAt) }) }),
  unbanForm(user, t("desk.bans.unbanUser")));

const memberSearch = () => el("div", { class: "member-search" },
  form("admin-member-search", [
    inputField({ id: "member-search-q", name: "q", label: t("desk.bans.searchLabel"), maxlength: NAME_LENGTH, description: t("desk.bans.searchHelp") }),
  ], t("desk.bans.searchButton")),
  el("div", { class: "member-search-results", role: "status", data: { memberSearchResults: "" } }));

export const bans = {
  load: (ask) => ask("/api/admin/bans"),
  build: ({ bans: all }) => [el("div", { class: "ban-list" }, all.length ? all.map(banCard) : empty("desk.bans.empty")), memberSearch()],
};

function banInfo({ banReason, banExpiresAt }) {
  const reason = banReason || t("desk.bans.noReasonRecorded");
  // Seconds here, not a date.
  return banExpiresAt ? t("desk.bans.bannedInfoExpires", { reason, when: dateTime(banExpiresAt * 1000) }) : t("desk.bans.bannedInfoPermanent", { reason });
}

const foundMember = (member) => el("article", { class: "member-search-row" },
  el("a", { href: `/users/${encodeURIComponent(member.username)}`, text: member.username }),
  roleChip(member.role),
  member.banned
    ? [el("p", { class: "member-search-ban-info", text: banInfo(member) }), unbanForm(member, t("desk.bans.unbanMember"))]
    : muted(t("desk.bans.notBanned")));

export const foundMembers = (members) => el("div", { class: "member-search-result-list" },
  members.length ? members.map(foundMember) : empty("desk.bans.noMatch"));

function appealAbout({ kind, caseId, caseOutcome }) {
  if (kind === "case") return t("desk.appeals.kindCase", { id: caseId || "?", outcome: caseOutcome ? outcomeLabel(caseOutcome) : "?" });
  return t(kind === "ban" ? "desk.appeals.kindBan" : "desk.appeals.kindLegacy");
}

function appealStanding({ status, createdAt, decidedAt }) {
  if (status === "pending") return t("desk.appeals.pending", { when: dateTime(createdAt) });
  return t(status === "approved" ? "desk.appeals.approved" : "desk.appeals.denied", { when: dateTime(decidedAt) });
}

const appealCard = (appeal) => el("article", { class: "appeal-card" },
  el("h3", { icon: "scale", text: t("desk.appeals.title", { id: appeal.id, username: appeal.username }) }),
  muted(appealAbout(appeal)),
  el("p", { text: t("desk.appeals.banReason", { reason: appeal.banReason || t("desk.appeals.noReason") }) }),
  el("p", { class: "appeal-body", text: `"${appeal.body}"` }),
  muted(appealStanding(appeal)),
  appeal.status === "pending" && actions(
    oneButtonForm("admin-appeal", t("desk.appeals.approveButton"), { appealId: appeal.id, decision: "approve" }, "button button-primary", "check"),
    oneButtonForm("admin-appeal", t("desk.appeals.denyButton"), { appealId: appeal.id, decision: "deny" }, "button button-danger", "x")));

export const appeals = {
  load: (ask) => ask("/api/admin/appeals"),
  build: ({ appeals: all }) => el("div", { class: "appeal-list" }, all.length ? all.map(appealCard) : empty("desk.appeals.empty")),
};

/**
 * Who (or what) waits for a yes, and who was turned away and can still get
 * one. `name` starts the class names, `words` the text keys.
 */
function waitingRoom({ path, name, words, about }) {
  const build = (first) => {
    const status = statusLine(`${name}-status`);
    const [pending, rejected] = ["pending", "rejected"].map((id) => el("ul", { class: `${name}-${id}`, tabindex: "-1" }));
    const decide = (entry, decision) => async ({ currentTarget }) => {
      status.textContent = "";
      try {
        await whileBusy(currentTarget, () => api(`${path}/${entry.id}/${decision}`, {
          method: "POST", ...(decision === "approve" && entry.version ? { body: { version: entry.version } } : {}) }));
        paint(await api(path));
        status.textContent = t(`${words}.${decision === "approve" ? "approved" : "rejected"}`, { username: entry.username });
        pending.focus({ preventScroll: true });
      } catch (error) {
        status.textContent = errorText(error, `${words}.failed`);
        // The text changed after it was read: show what's there now.
        if (error?.status === 409) await api(path).then(paint, () => undefined);
      }
    };
    const row = (entry, isRejected) => el("li", { class: `${name}-row` }, el("strong", { text: entry.username }), about(entry, isRejected),
      button(t(`${words}.approve`), "check", decide(entry, "approve")),
      !isRejected && button(t(`${words}.reject`), "x", decide(entry, "reject"), "button button-danger"));
    const fill = (into, entries, isRejected) => into.replaceChildren(...(list(entries).length ? entries.map((entry) => row(entry, isRejected))
      : [el("li", { class: "muted", text: t(`${words}.${isRejected ? "noneRejected" : "nonePending"}`) })]));
    const paint = (queue) => {
      fill(pending, queue.pending, false);
      fill(rejected, queue.rejected, true);
    };
    paint(first);
    return el("div", { class: name }, status, el("h2", { text: t(`${words}.pendingTitle`) }), pending, el("h2", { text: t(`${words}.rejectedTitle`) }), rejected);
  };
  return { load: (ask) => ask(path), build };
}

export const approvals = waitingRoom({
  path: "/api/admin/member-approvals", name: "member-approvals", words: "memberApprovals",
  about: ({ createdAt, decidedAt }, isRejected) => el("span", { class: "muted",
    text: ` ${t(isRejected ? "memberApprovals.rejectedOn" : "memberApprovals.signedUp", { date: dateOnly(decidedAt ?? createdAt) })}` }),
});

export const heldPosts = waitingRoom({
  path: "/api/admin/post-approvals", name: "post-approvals", words: "postApprovals",
  about: ({ id, isReply, preview, createdAt, decidedAt, pictureDescriptions }) => [
    el("span", { class: "muted", text: ` ${t("postApprovals.meta", {
      kind: t(isReply ? "postApprovals.reply" : "postApprovals.post"), date: dateOnly(decidedAt ?? createdAt) })}` }),
    el("p", { class: "post-approvals-preview", text: preview }),
    pictureWords(pictureDescriptions),
    el("a", { href: `/posts/${id}`, text: t("postApprovals.open") }),
  ],
});

// Posts the staff handed each other: yours first, then everybody's.
export const assigned = {
  load: (ask) => ask("/api/admin/assignments"),
  build: (first) => {
    const box = el("div", { class: "assignments-panel", tabindex: "-1" });
    const letGo = (id) => async ({ currentTarget }) => {
      try {
        await whileBusy(currentTarget, () => api(`/api/admin/assignments/post/${id}`, { method: "DELETE" }));
        paint(await api("/api/admin/assignments"));
        box.focus({ preventScroll: true });
      } catch {
        currentTarget.textContent = t("assign.failed");
      }
    };
    const row = ({ id, rootId, isReply, author, preview, assignee, assignedAt }) => el("li", { class: "assignment-row" },
      el("a", { class: "assignment-link", href: `/posts/${rootId}`, text: t(isReply ? "assign.reply" : "assign.post", { author }) }),
      el("p", { class: "assignment-meta", text: `${t("assign.with", { assignee: assignee.username })} · ${dateOnly(assignedAt)}` }),
      el("p", { class: "assignment-preview", text: preview }),
      button(t("assign.unassign"), "x", letGo(id), "button button-quiet assignment-remove"));
    const part = (title, entries) => el("section", { class: "assignment-list" }, el("h2", { text: t(title) }),
      list(entries).length ? el("ul", {}, entries.map(row)) : el("p", { class: "assignment-empty", text: t("assign.empty") }));
    const paint = ({ mine, all }) => box.replaceChildren(part("assign.mine", mine), part("assign.all", all));
    paint(first);
    return box;
  },
};
