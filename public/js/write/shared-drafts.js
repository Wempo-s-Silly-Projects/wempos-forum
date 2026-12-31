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

// Shared drafts (module shared-drafts): posts the staff write together. The
// desk gives this an empty box to live in.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const PATH = "/api/shared-drafts";
const LONGEST = 50_000;
const LONGEST_BOARD = 32;

// Claimed first, so two people can't both send it. Then it goes out like any
// other post. A second press after a hiccup carries the same key, so it's
// still one post.
async function publish({ id, updatedAt }) {
  const { body, board } = await api(`${PATH}/${id}/claim`, { method: "POST" });
  await api("/api/posts", { method: "POST", body: { body, ...(board ? { board } : {}) }, idempotencyKey: `shared-draft-${id}-${Date.parse(updatedAt)}` });
  await api(`${PATH}/${id}`, { method: "DELETE" });
}

export async function fillSharedDrafts(box) {
  const status = el("p", { class: "shared-drafts-status", role: "status" });

  // Off while it runs; afterwards the list is drawn again.
  async function run(button, work, message = "") {
    button.disabled = true;
    try {
      await work();
      await draw();
      status.textContent = message;
    } catch (error) {
      status.textContent = error.message || t("sidebarLinks.failed");
    } finally {
      button.disabled = false;
    }
  }

  function editor({ id, body = "", board } = {}) {
    const text = el("textarea", { class: "shared-draft-body", maxlength: LONGEST, rows: 5, required: true, value: body, "aria-label": t("sharedDrafts.body") });
    const where = el("input", {
      type: "text", class: "shared-draft-board", maxlength: LONGEST_BOARD, value: board ?? "", "aria-label": t("sharedDrafts.board"), placeholder: t("sharedDrafts.board"),
    });
    const save = el("button", { type: "submit", class: "button button-primary", icon: "save", text: t("common.save") });
    const send = () => api(id ? `${PATH}/${id}` : PATH, { method: id ? "PUT" : "POST", body: { body: text.value, board: where.value.trim() } });
    return el("form", {
      class: "shared-draft-form",
      on: { submit: (event) => { event.preventDefault(); run(save, send, t("sidebarLinks.saved")); } },
    }, text, where, save);
  }

  const item = (draft) => el("li", { class: "shared-draft" },
    el("p", { class: "muted", text: [draft.author, draft.board].filter(Boolean).join(" · ") }),
    editor(draft),
    el("button", { type: "button", class: "button button-secondary", icon: "send", text: t("sharedDrafts.publish"), on: { click: (event) => run(event.currentTarget, () => publish(draft), t("sharedDrafts.published")) } }),
    el("button", { type: "button", class: "button button-quiet", icon: "trash", text: t("common.delete"), on: { click: (event) => run(event.currentTarget, () => api(`${PATH}/${draft.id}`, { method: "DELETE" })) } }));

  async function draw() {
    const { drafts, max } = await api(PATH);
    box.replaceChildren(el("div", { class: "shared-drafts" }, el("p", { class: "muted", text: t("sharedDrafts.count", { count: drafts.length, max }) }),
      editor(), el("ul", { class: "shared-drafts-list" }, drafts.map(item)), status));
  }
  await draw().catch((error) => box.replaceChildren(el("p", { class: "error-copy", text: error.message })));
}
