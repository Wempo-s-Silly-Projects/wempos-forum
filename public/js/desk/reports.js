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

// Reports about posts, profiles and private messages, and what AutoMod did.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { botChip } from "../core/people.js";
import { banForm, hideRecentForm, peekToggle, reasonForm } from "./member-tools.js";
import { actionButton, actions, dateTime, empty, oneButtonForm } from "./parts.js";
import { deskPart, pickView, viewSwitch } from "./views.js";

// Whoever claims a report handles it; any other staff member can let it go.
function claim({ id, claiming, claim: held }) {
  const press = (action, key) => actionButton(action, t(key), { reportId: id }, "button button-quiet");
  if (held) {
    return [el("p", { class: "report-claimed-by", text: t("desk.claim.claimedBy", { username: held.username ?? "" }) }), press("report-release", "desk.claim.release")];
  }
  if (claiming === "disabled") return [];
  return [claiming === "required" && el("p", { class: "report-claim-hint", text: t("desk.claim.required") }), press("report-claim", "desk.claim.claim")];
}

const roleForms = ({ id, username }) => ["promote", "demote"].map((change) =>
  reasonForm(`admin-${change}`, id, t(`desk.reports.${change}Reason`, { username }), t(`desk.reports.${change}Button`)));

function postReport(report, samePost, viewer) {
  const { id, reporter, reason, post } = report;
  const decide = (action, key, look) => oneButtonForm("admin-resolve", t(key), { reportId: id, action }, look);
  return el("article", { class: "report-card", data: { reportId: id } },
    el("h2", { text: t("desk.reports.title", { id }) }),
    el("p", { text: t("desk.reports.reportedBy", { username: reporter.username, reason }) }),
    el("div", { class: "report-claim" }, claim(report)),
    samePost > 1 && el("p", { class: "report-repeat", data: { count: samePost }, text: t("desk.reports.repeat", { count: samePost }) }),
    el("a", { href: `/posts/${post.id}`, text: t("desk.reports.postBy", { username: post.author.username, body: post.body }) }),
    peekToggle(post.author.id),
    actions(
      decide("dismiss", "desk.reports.dismiss", "button button-secondary"),
      decide("hide_post", "desk.reports.hidePost", "button button-danger"),
      banForm(post.author, viewer), hideRecentForm(post.author),
      // The list doesn't say what role they have; the server refuses the wrong one.
      viewer.role === "owner" && roleForms(post.author)));
}

function postReports(all, viewer) {
  const perPost = Map.groupBy(all, (report) => report.post.id);
  return el("div", { class: "report-list" },
    all.length ? all.map((report) => postReport(report, perPost.get(report.post.id).length, viewer)) : empty("desk.reports.empty"));
}

const queueItem = (head, reason, ...rest) => el("div", { class: "report-queue-item" },
  el("p", { class: "report-queue-head", text: head }), el("p", { class: "report-queue-reason", text: reason }), ...rest);

const profileReports = (all, viewer) => el("div", { class: "profile-report-queue" },
  all.length ? all.map(({ id, profileUsername, profileUserId, reporter, reason }) => queueItem(
    t("admin.profileReportHead", { profile: profileUsername, reporter }), reason,
    actionButton("resolve-profile-report", t("admin.resolve"), { reportId: id }),
    el("a", { class: "button button-quiet", href: `/users/${encodeURIComponent(profileUsername)}`, text: t("admin.viewProfile") }),
    banForm({ id: profileUserId, username: profileUsername }, viewer))) : empty("admin.noProfileReports"));

const messageReports = (all) => el("div", { class: "dm-report-queue" },
  all.length ? all.map(({ id, reporter, other, reason }) => queueItem(t("admin.dmReportHead", { reporter, other }), reason,
    actionButton("resolve-dm-report", t("admin.resolve"), { reportId: id }))) : empty("admin.noDmReports"));

const PARTS = Object.freeze({
  posts: { path: "/api/admin/reports", field: "reports", name: "reports", list: postReports },
  profiles: { path: "/api/admin/profile-reports", field: "profileReports", name: "profileReports", list: profileReports },
  dms: { path: "/api/admin/dm-reports", field: "dmReports", name: "dmReports", list: messageReports },
});
const VIEWS = Object.freeze([["all", "desk.reports.all"], ...Object.entries(PARTS).map(([id, { name }]) => [id, `admin.section.${name}`])]);

export const reports = {
  load: async (ask, asked) => {
    const view = pickView(VIEWS, asked);
    const shown = view === "all" ? Object.values(PARTS) : [PARTS[view]];
    return { view, parts: await Promise.all(shown.map(async (part) => ({ ...part, items: (await ask(part.path))[part.field] }))) };
  },
  build: ({ view, parts }, viewer) => [
    viewSwitch("/admin/reports", VIEWS, view),
    ...parts.map(({ name, list, items }) => deskPart(`admin.section.${name}`, `admin.lede.${name}`, list(items, viewer))),
  ],
};

// The AI helpers sign their reports: "WempoGPT first pass ...".
const AI_HELPER = /^(WemposClaude|WempoGPT)\b/;
export const byAiHelper = (reason) => AI_HELPER.test(reason ?? "");

function autoModHead({ action, target, banHours }) {
  const user = target?.username || "?";
  if (action === "hide") return t("admin.automodHid", { user });
  return action === "ban" ? t("admin.automodBanned", { user, hours: banHours ?? "" }) : t("admin.automodReported", { user });
}

const autoModEntry = (entry) => el("div", { class: "report-queue-item automod-entry" },
  el("p", { class: "report-queue-head" }, autoModHead(entry), byAiHelper(entry.reason) && [" ", botChip()]),
  el("p", { class: "report-queue-reason", text: entry.reason }),
  el("p", { class: "hidden-post-when", text: dateTime(entry.createdAt) }),
  entry.action === "hide" && entry.stillHidden && actionButton("post-restore", t("admin.restore"), { postId: entry.targetId }));

export const automod = {
  load: (ask) => ask("/api/admin/automod"),
  build: ({ actions: log }) => el("div", { class: "automod-log" }, log.length ? log.map(autoModEntry) : empty("admin.noAutomod")),
};
