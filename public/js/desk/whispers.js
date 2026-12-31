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

// Notes only the staff can read, under a post.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, list, listEditor, quietInput } from "./parts.js";

const PATH = "/api/whispers";
const LONGEST = 2000;

/** Fills the place the post's page kept for them. */
export function showWhispers(box, rootId) {
  const words = quietInput("whisper-body", "whispers.placeholder", { rows: 2, maxlength: LONGEST, required: true });
  box.replaceChildren(listEditor({
    asForm: true, listFirst: true,
    name: { panelTag: "section", panel: "whispers", form: "whisper-form", status: "muted", list: "whisper-list" },
    intro: [el("h3", { icon: "volume-x", text: t("whispers.title") })],
    fields: [words],
    addLabel: t("whispers.add"),
    add: async () => {
      await api(PATH, { method: "POST", body: { rootId, body: words.value } });
      words.value = "";
    },
    load: () => api(`${PATH}?root=${rootId}`),
    rows: ({ whispers }, { change }) => list(whispers).map(({ id, author, body }) => el("li", { class: "whisper", text: `${author ?? ""}: ${body}` },
      button(t("common.delete"), "trash", change(() => api(`${PATH}/${id}`, { method: "DELETE" })), "button button-quiet"))),
    failed: "sidebarLinks.failed",
  }).node);
}
