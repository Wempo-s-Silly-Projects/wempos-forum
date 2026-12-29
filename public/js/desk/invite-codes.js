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

// Invite codes on the Site settings page (Discourse-parity E2): under the
// invite_only row, staff make a code (uses, days), see the live ones and
// revoke them. A new code is shown once, as plain text and a /signin link;
// only its hash is kept (api/invite-codes.ts). Everything is textContent.
import { api, fieldOf } from "../api.js";
                                            
import { t } from "../i18n.js";

const PATH = "/api/admin/invite-codes";

                                                                                                          
                                                                           
                                                                              

function node                                       (
  document          , tag   , value         , className         ,
)                           {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function numberField(document          , label        , max        )                                                      {
  const wrap = node(document, "label", undefined, "invite-codes-field");
  const input = document.createElement("input");
  Object.assign(input, { type: "number", min: "1", max: String(max), step: "1", value: "1" });
  wrap.append(node(document, "span", label), input);
  return { wrap, input };
}

// createInviteCodesPanel(document, request) -> the panel; it loads itself.
export function createInviteCodesPanel(
  document          , request                = api, origin         = globalThis.location?.origin || "",
)                   {
  const panel                   = node(document, "div", undefined, "invite-codes");
  panel.append(node(document, "h4", t("inviteCodes.title")));
  const uses = numberField(document, t("inviteCodes.uses"), 50);
  const days = numberField(document, t("inviteCodes.days"), 30);
  const make = node(document, "button", t("inviteCodes.create"), "button");
  make.type = "button";
  const fresh = node(document, "p", "", "invite-codes-fresh");
  fresh.setAttribute("role", "status");
  const list = node(document, "ul", undefined, "invite-codes-list");
  const form = node(document, "div", undefined, "invite-codes-form");
  form.append(uses.wrap, days.wrap, make);
  panel.append(form, fresh, list);

  // A refusal ("pick uses from 1 to 50.") shows where a new code would.
  const showProblem = (error         )       => {
    fresh.textContent = error instanceof Error ? error.message : t("common.unknownError");
  };

  async function refresh()                {
    const data = await request(PATH);
    const raw = fieldOf(data, "codes");
    const codes               = Array.isArray(raw) ? raw : [];
    if (!codes.length) {
      list.replaceChildren(node(document, "li", t("inviteCodes.none"), "muted"));
      return;
    }
    list.replaceChildren(...codes.map((code) => {
      const item = node(document, "li");
      const date = new Date(code.expiresAt).toLocaleDateString();
      item.append(node(document, "span", t("inviteCodes.row", { left: code.left, date })));
      // Who made it (a username, not prose): codes stop when that person
      // stops being an admin, so it helps to know whose they are.
      if (code.by) item.append(" ", node(document, "span", "@" + code.by, "muted"));
      const revoke = node(document, "button", t("inviteCodes.revoke"), "button-link");
      revoke.type = "button";
      revoke.dataset.codeId = String(code.id);
      revoke.addEventListener("click", async () => {
        revoke.disabled = true;
        try {
          await request(PATH + "/" + String(code.id), { method: "DELETE" });
          await refresh();
        } catch (error) {
          showProblem(error);
          revoke.disabled = false;
        }
      });
      item.append(revoke);
      return item;
    }));
  }

  make.addEventListener("click", async () => {
    make.disabled = true;
    try {
      const made = await request(PATH, {
        method: "POST", body: { uses: Number(uses.input.value), days: Number(days.input.value) },
      });
      const code = fieldOf(made, "code");
      if (code) {
        fresh.textContent = t("inviteCodes.created", { code, link: origin + "/signin?invite=" + String(code) });
      }
      await refresh();
    } catch (error) {
      showProblem(error);
    } finally {
      make.disabled = false;
    }
  });

  panel.ready = refresh().catch(() => {
    list.replaceChildren(node(document, "li", t("inviteCodes.none"), "muted"));
  });
  return panel;
}
