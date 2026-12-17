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

// Post templates on the Site settings page (Discourse-parity A12): under
// the topic-templates module's switch, one text box per board. Saving an
// empty box removes that board's template (api/board-templates.ts).
// Everything is textContent / value.
import { api, fieldOf,                 } from "../api.js";
import { BOARDS } from "../boards.js";
import { t } from "../i18n.js";
import { MAX_BOARD_TEMPLATE } from "../board-templates.js";

const PATH = "/api/admin/board-templates";

                                                                                 

/** The panel element; `ready` settles once the saved templates are shown. */
                                                      
                        
 

function node                                       (
  document          ,
  tag   ,
  value         ,
  className         ,
)                           {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

// createBoardTemplatesPanel(document, request) -> the panel; it loads itself.
export function createBoardTemplatesPanel(document          , request                   = api)                      {
  const panel                      = node(document, "div", undefined, "permalinks board-templates-admin");
  panel.append(node(document, "h4", t("modules.label.boardTemplates")), node(document, "p", t("boardTemplates.hint"), "muted"));
  const status = node(document, "p", "", "permalinks-status");
  status.setAttribute("role", "status");
  const list = node(document, "div", undefined, "board-templates-list");
  panel.append(list, status);

  function row(board                                 , value        )                 {
    const wrap = node(document, "div", undefined, "board-templates-row");
    const id = "board-template-" + board.slug;
    const label = node(document, "label", t("boardTemplates.labelFor", { board: board.label }));
    label.htmlFor = id;
    const box = document.createElement("textarea");
    Object.assign(box, { id, rows: 4, maxLength: MAX_BOARD_TEMPLATE, value });
    const save = node(document, "button", t("common.save"), "button");
    save.type = "button";
    save.addEventListener("click", async () => {
      save.disabled = true;
      status.textContent = "";
      try {
        const data = await request(PATH + "?board=" + encodeURIComponent(board.slug),
          { method: "PUT", body: { template: box.value } });
        const template = fieldOf(data, "template");
        box.value = typeof template === "string" ? template : box.value;
        status.textContent = t("boardTemplates.saved");
      } catch (error) {
        const message = fieldOf(error, "message");
        status.textContent = message ? String(message) : t("permalinks.failed");
      } finally {
        save.disabled = false;
      }
    });
    wrap.append(label, box, save);
    return wrap;
  }

  panel.ready = request(PATH).then((data) => {
    const saved = fieldOf(data, "templates");
    const templates = saved && typeof saved === "object" ? saved : {};
    list.replaceChildren(...BOARDS.map((board) => {
      const value          = Reflect.get(templates, board.slug);
      return row(board, typeof value === "string" ? value : "");
    }));
  }).catch((error         ) => {
    const message = fieldOf(error, "message");
    status.textContent = message ? String(message) : t("permalinks.failed");
  });
  return panel;
}
