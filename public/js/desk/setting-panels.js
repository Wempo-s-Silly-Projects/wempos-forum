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

// What opens under a switch on the Site settings page once it's on: invite
// codes, permalinks, screened links, canned replies, post templates and the
// list of illegal-content reports.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { boardLabel, BOARD_SLUGS } from "../core/boards.js";
import { button, dateOnly, dateTime, errorText, labelled, list, listEditor, muted, picker, statusLine, whileBusy } from "./parts.js";

const TEMPLATE_LENGTH = 5000;
const CANNED_LENGTH = 5000;
const CANNED_TITLE_LENGTH = 100;

const title = (key) => el("h4", { text: t(key) });
const field = (key, control) => labelled("permalinks-field", t(key), control);
const NAMES = { form: "permalinks-form", status: "permalinks-status", list: "permalinks-list" };
const at = (path, name, value) => `${path}?${name}=${encodeURIComponent(value)}`;
const removeButton = (path, change, key = "permalinks.delete") => button(t(key), "trash", change(() => api(path, { method: "DELETE" })), "button-link");

function inviteCodes() {
  const path = "/api/admin/invite-codes";
  const number = (max) => el("input", { type: "number", min: 1, max, step: 1, value: "1" });
  const [uses, days] = [number(50), number(30)];
  return listEditor({
    name: { panel: "invite-codes", form: "invite-codes-form", status: "invite-codes-fresh", list: "invite-codes-list" },
    intro: [title("inviteCodes.title")],
    fields: [labelled("invite-codes-field", t("inviteCodes.uses"), uses), labelled("invite-codes-field", t("inviteCodes.days"), days)],
    addLabel: t("inviteCodes.create"),
    // The code is shown this once: the server keeps only its hash.
    add: async () => {
      const { code } = await api(path, { method: "POST", body: { uses: Number(uses.value), days: Number(days.value) } });
      return code && t("inviteCodes.created", { code, link: `${location.origin}/register?invite=${code}` });
    },
    load: () => api(path),
    // A code stops when the admin who made it stops being one, so say whose it is.
    rows: ({ codes }, { change }) => list(codes).map((code) => el("li", {},
      el("span", { text: t("inviteCodes.row", { left: code.left, date: dateOnly(code.expiresAt) }) }),
      code.by && [" ", el("span", { class: "muted", text: `@${code.by}` })],
      removeButton(`${path}/${code.id}`, change, "inviteCodes.revoke"))),
    none: t("inviteCodes.none"),
  }).node;
}

export const permalinkTarget = (to) => (to?.kind === "post" ? t("permalinks.toPost", { id: to.value }) : String(to?.value ?? ""));
export function permalinkBody(from, kind, value) {
  const target = value.trim();
  if (kind === "post") return { from, postId: Number(target) };
  return kind === "url" ? { from, url: target } : { from, path: target };
}

function permalinks() {
  const path = "/api/admin/permalinks";
  const from = el("input", { type: "text", maxlength: 300, placeholder: "/t/old-topic/123" });
  const kind = picker([["post", t("permalinks.kindPost")], ["path", t("permalinks.kindPath")], ["url", t("permalinks.kindUrl")]]);
  const target = el("input", { type: "text", maxlength: 500 });
  return listEditor({
    name: { ...NAMES, panel: "permalinks" },
    intro: [title("permalinks.title")],
    fields: [field("permalinks.from", from), field("permalinks.sendTo", kind), field("permalinks.target", target)],
    addLabel: t("permalinks.create"),
    add: async () => {
      await api(path, { method: "POST", body: permalinkBody(from.value.trim(), kind.value, target.value) });
      from.value = target.value = "";
      return t("permalinks.saved");
    },
    load: () => api(path),
    rows: (answer, { change }) => list(answer.permalinks).map((link) => el("li", {},
      el("code", { text: link.from }), el("span", { text: " → " }), el("span", { text: permalinkTarget(link.to) }),
      removeButton(at(path, "from", link.from), change))),
    none: t("permalinks.none"),
    failed: "permalinks.failed",
  }).node;
}

const screenedAction = (action) => t(action === "flag" ? "screenedUrls.actionFlag" : "screenedUrls.actionWatch");
const screenedMatch = (match) => el("li", {},
  el("code", { text: match.link }), " · ", el("a", { href: `/posts/${match.postId}`, text: `#${match.postId}` }),
  match.at && ` · ${dateTime(match.at)}`,
  match.reported && el("span", { class: "muted", text: ` · ${t("screenedUrls.reported")}` }));

// It counts and flags. It never takes a post down.
function screenedLinks() {
  const path = "/api/admin/screened-urls";
  const url = el("input", { type: "text", maxlength: 300, placeholder: "spam.example" });
  const action = picker(["watch", "flag"].map((value) => [value, screenedAction(value)]));
  return listEditor({
    name: { ...NAMES, panel: "permalinks screened-urls" },
    intro: [title("modules.label.screenedUrls"), muted(t("screenedUrls.note"))],
    fields: [field("screenedUrls.url", url), field("screenedUrls.action", action)],
    addLabel: t("screenedUrls.create"),
    add: async () => {
      await api(path, { method: "POST", body: { url: url.value.trim(), action: action.value } });
      url.value = "";
      return t("screenedUrls.saved");
    },
    load: () => api(path),
    rows: ({ entries }, { change }) => list(entries).map((entry) => el("li", {},
      el("code", { text: entry.url }), el("span", { text: screenedAction(entry.action) }),
      el("span", { class: "muted", text: t("screenedUrls.matches", { count: entry.matches }) }),
      removeButton(at(path, "url", entry.url), change),
      list(entry.recent).length > 0 && el("ul", { class: "screened-urls-recent" }, entry.recent.map(screenedMatch)))),
    none: t("screenedUrls.none"),
    failed: "permalinks.failed",
  }).node;
}

function cannedReplies() {
  const path = "/api/admin/canned-replies";
  const name = el("input", { type: "text", maxlength: CANNED_TITLE_LENGTH });
  const body = el("textarea", { rows: 5, maxlength: CANNED_LENGTH });
  let editing = null;
  const cancel = button(t("common.cancel"), "x", () => edit(null), "button-link");
  const edit = (reply) => {
    editing = reply?.id ?? null;
    name.value = reply?.title ?? "";
    body.value = reply?.body ?? "";
    editor.adder.textContent = t(reply ? "common.save" : "cannedReplies.create");
    cancel.hidden = !reply;
    if (reply) name.focus();
  };
  const editor = listEditor({
    name: { ...NAMES, panel: "permalinks canned-replies-admin", form: "permalinks-form canned-replies-form" },
    intro: [title("modules.label.cannedReplies"), muted(t("cannedReplies.adminNote"))],
    fields: [field("cannedReplies.replyTitle", name), field("cannedReplies.replyBody", body)],
    addLabel: t("cannedReplies.create"),
    add: async () => {
      const reply = { title: name.value, body: body.value };
      await (editing ? api(at(path, "id", editing), { method: "PUT", body: reply }) : api(path, { method: "POST", body: reply }));
      edit(null);
      return t("cannedReplies.saved");
    },
    load: () => api(path),
    rows: ({ replies }, { change }) => list(replies).map((reply) => el("li", {},
      el("strong", { text: reply.title }),
      el("span", { class: "muted", text: t("cannedReplies.uses", { count: Number(reply.uses) || 0 }) }),
      button(t("common.edit"), "pen", () => edit(reply), "button-link"),
      button(t("common.delete"), "trash", change(async () => {
        await api(at(path, "id", reply.id), { method: "DELETE" });
        if (editing === reply.id) edit(null);
      }), "button-link"),
      el("pre", { class: "canned-replies-body", text: reply.body }))),
    none: t("cannedReplies.emptyStaff"),
    failed: "permalinks.failed",
  });
  editor.adder.after(cancel);
  cancel.hidden = true;
  return editor.node;
}

// One box per board; saving an empty one takes that board's template away.
function boardTemplates() {
  const path = "/api/admin/board-templates";
  const status = statusLine("permalinks-status");
  const boxes = el("div", { class: "board-templates-list" });
  const row = (slug, value) => {
    const id = `board-template-${slug}`;
    const box = el("textarea", { id, rows: 4, maxlength: TEMPLATE_LENGTH, value });
    const save = async (event) => {
      status.textContent = "";
      try {
        const { template } = await whileBusy(event.currentTarget, () => api(at(path, "board", slug), { method: "PUT", body: { template: box.value } }));
        if (typeof template === "string") box.value = template;
        status.textContent = t("boardTemplates.saved");
      } catch (error) {
        status.textContent = errorText(error, "permalinks.failed");
      }
    };
    return el("div", { class: "board-templates-row" },
      el("label", { for: id, text: t("boardTemplates.labelFor", { board: boardLabel(slug) }) }), box, button(t("common.save"), "save", save));
  };
  api(path).then(({ templates }) => boxes.replaceChildren(...BOARD_SLUGS.map((slug) => row(slug, templates?.[slug] ?? ""))))
    .catch((error) => { status.textContent = errorText(error, "permalinks.failed"); });
  return el("div", { class: "permalinks board-templates-admin" },
    title("modules.label.boardTemplates"), muted(t("boardTemplates.hint")), boxes, status);
}

const DECISIONS = Object.freeze({ action_taken: "dsaReports.decisionAction", no_action: "dsaReports.decisionNone" });

export const legalReportRow = (report) => el("li", {},
  `${t("dsaReports.auditReport", { report: report.reportId })} · `, el("a", { href: `/posts/${report.postId}`, text: `#${report.postId}` }),
  report.law && [" · ", el("q", { text: report.law })],
  ` · ${t("dsaReports.auditFrom", { reporter: report.reporter ?? "?" })} · ${dateTime(report.submittedAt)}`,
  el("span", { class: "muted", text: ` · ${t(DECISIONS[report.decision] ?? "dsaReports.decisionPending")}` }),
  report.decidedAt && el("span", { class: "muted", text: ` · ${report.decidedBy ?? "?"} · ${dateTime(report.decidedAt)}` }));

// To read only: the reports themselves are handled in the reports queue.
function legalReports() {
  const rows = el("ul", { class: "dsa-reports-list" });
  api("/api/admin/dsa-reports").then(({ reports }) => rows.replaceChildren(...(list(reports).length
    ? reports.map(legalReportRow) : [el("li", { class: "muted", text: t("dsaReports.auditEmpty") })])))
    .catch((error) => rows.replaceChildren(el("li", { class: "muted", text: errorText(error) })));
  return el("div", { class: "permalinks dsa-reports" }, title("dsaReports.auditTitle"), muted(t("dsaReports.auditNote")), rows);
}

/** Setting key -> what opens under it. */
export const SETTING_PANELS = Object.freeze({
  invite_only: inviteCodes,
  permalinks,
  "screened-urls": screenedLinks,
  "discourse-templates": cannedReplies,
  "topic-templates": boardTemplates,
  "dsa-reporting": legalReports,
});
