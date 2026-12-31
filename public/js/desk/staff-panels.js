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

// Silencing members, hiding several posts at once and moving a reply.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, errorText, list, listEditor, onSubmit, quietInput, statusLine } from "./parts.js";

const FAILED = "sidebarLinks.failed";
const REASON = Object.freeze({ type: "text", maxlength: 500 });
const LONGEST_SILENCE_HOURS = 366 * 24;
const MOST_POSTS = 50;

const SILENCE = "/api/admin/silence";

export const silence = {
  load: (ask) => ask(SILENCE),
  build: (first) => {
    const name = quietInput("silence-name", "staffTools.username", { type: "text", maxlength: 40, required: true });
    const hours = quietInput("silence-hours", "staffTools.hours", { type: "number", min: 1, max: LONGEST_SILENCE_HOURS, required: true });
    const reason = quietInput("silence-reason", "staffTools.reason", { ...REASON, required: true });
    return listEditor({
      asForm: true,
      name: { panel: "silence-panel", form: "silence-form", status: "muted", list: "silence-list" },
      fields: [name, hours, reason],
      addLabel: t("staffTools.silence"),
      add: async () => {
        await api(SILENCE, { method: "POST", body: { username: name.value.trim(), hours: Number(hours.value), reason: reason.value } });
        name.value = hours.value = reason.value = "";
      },
      load: () => api(SILENCE),
      rows: ({ silences }, { change }) => list(silences).map(({ userId, username, expiresAt }) => el("li", { class: "silence-row" },
        `${username} · ${t("staffTools.until", { date: expiresAt.slice(0, 16).replace("T", " ") })}`,
        button(t("staffTools.lift"), "undo-2", change(() => api(`${SILENCE}/${userId}`, { method: "DELETE" })), "button button-quiet"))),
      none: t("staffTools.none"),
      failed: FAILED,
      first,
    }).node;
  },
};

/** "12, 15 18" -> [12, 15, 18]; null when anything else is in there, or too many. */
export function postNumbers(text) {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length || parts.length > MOST_POSTS || !parts.every((part) => /^\d{1,12}$/.test(part))) return null;
  const numbers = [...new Set(parts.map(Number))].filter((number) => number > 0);
  return numbers.length ? numbers : null;
}

function oneShotForm(name, fields, buttons, send) {
  const status = statusLine("muted");
  const made = el("form", { class: `${name} quick-form` }, fields, buttons, status);
  const run = async (task) => {
    for (const each of buttons) each.disabled = true;
    try {
      status.textContent = await task();
    } catch (error) {
      status.textContent = errorText(error, FAILED);
    }
    for (const each of buttons) each.disabled = false;
  };
  onSubmit(made, () => run(send));
  return { made, run };
}
const submit = (label, picture) => el("button", { type: "submit", class: "button button-primary", icon: picture, text: t(label) });

export const bulkActions = {
  load: async () => null,
  build: () => {
    const ids = quietInput("bulk-ids", "staffTools.postIds", { rows: 3, required: true });
    const reason = quietInput("bulk-reason", "staffTools.reason", REASON);
    const change = async (path, rest, done) => {
      const numbers = postNumbers(ids.value);
      if (!numbers) return t("staffTools.postIds");
      const answer = await api(path, { method: "POST", body: { ids: numbers, ...rest } });
      return t("staffTools.bulkDone", { count: answer[done] ?? 0, skipped: answer.skipped ?? 0 });
    };
    const restore = button(t("staffTools.restore"), "undo-2", () => run(() => change("/api/admin/posts/unhide", {}, "restored")), "button button-quiet");
    const { made, run } = oneShotForm("bulk-panel", [ids, reason], [submit("staffTools.hide", "eye-off"), restore],
      () => change("/api/admin/bulk-hide", { reason: reason.value }, "hidden"));
    return made;
  },
};

export const moveReply = {
  load: async () => null,
  build: () => {
    const [reply, root] = [["move-reply", "staffTools.replyId"], ["move-root", "staffTools.rootId"]]
      .map(([name, label]) => quietInput(name, label, { type: "number", required: true }));
    const reason = quietInput("move-reason", "staffTools.reason", REASON);
    return oneShotForm("move-panel", [reply, root, reason], [submit("staffTools.move", "arrow-right")], async () => {
      await api("/api/admin/move-reply", { method: "POST", body: { replyId: Number(reply.value), rootId: Number(root.value), reason: reason.value } });
      return t("staffTools.moved");
    }).made;
  },
};

/** Writing draws these; the desk only has the place for them. */
export const sharedDrafts = {
  load: async () => null,
  build: () => {
    const box = el("div");
    emit("place", "shared-drafts", box);
    return box;
  },
};
