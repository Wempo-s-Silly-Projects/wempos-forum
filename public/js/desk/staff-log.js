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

// Everything the staff changed, newest first. Only the owner sees this.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, dateTime, empty, errorText, statusLine, whileBusy } from "./parts.js";

const PATH = "/api/admin/actions";

const row = ({ at, actor, method, path }) => el("li", {
  text: t("desk.cases.eventLine", { when: dateTime(at), actor: actor?.username ?? "?", action: method, reason: path }),
});

export const staffLog = {
  load: (ask) => ask(PATH),
  build: ({ actions, nextBefore }) => {
    if (!actions.length) return empty("desk.cases.logEmpty");
    const rows = el("ul", { class: "desk-cases-events" }, actions.map(row));
    const status = statusLine("muted");
    let before = nextBefore;
    const older = button(t("chat.loadOlder"), "history", () => whileBusy(older, async () => {
      try {
        const next = await api(`${PATH}?before=${before}`);
        rows.append(...next.actions.map(row));
        before = next.nextBefore;
        older.hidden = !before;
      } catch (error) {
        status.textContent = errorText(error);
      }
    }), "button button-quiet");
    older.hidden = !before;
    return [rows, older, status];
  },
};
