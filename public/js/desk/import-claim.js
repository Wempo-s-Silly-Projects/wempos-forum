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

// "Bring your old members back", under a finished import: find a name that
// came over and make the one-use link that hands the account to its owner.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, copyText, labelled, onSubmit, whileBusy } from "./parts.js";

const BASE = "/api/admin/import";
const ERROR = "import.error.generic";

function memberRow({ jobId, sourceId, username }) {
  // Shown as well as copied: a browser may refuse, and it never comes back.
  const link = el("input", { readOnly: true, hidden: true, "aria-label": t("render.copyLink") });
  const make = button(t("render.copyLink"), "link", () => whileBusy(make, async () => {
    try {
      link.value = (await api(`${BASE}/claim-link`, { method: "POST", body: { jobId, sourceId } })).link;
      link.hidden = false;
      make.textContent = t(await copyText(link.value) ? "render.linkCopied" : "render.copyLink");
    } catch {
      make.textContent = t(ERROR);
    }
  }), "button-link");
  return el("li", {}, el("strong", { text: username }), make, link);
}

export function claimSection() {
  const name = el("input", { type: "search", maxLength: 24 });
  const found = el("ul", { class: "import-claim-list", "aria-live": "polite" });
  const say = (key) => found.replaceChildren(el("li", { text: t(key) }));
  const find = el("button", { type: "submit", class: "button button-secondary", icon: "magnifier", text: t("common.search") });
  const form = el("form", {}, labelled("import-field", t("auth.username"), name), find);
  onSubmit(form, () => whileBusy(find, async () => {
    try {
      const { members } = await api(`${BASE}/members?q=${encodeURIComponent(name.value.trim())}`);
      if (members.length) found.replaceChildren(...members.map(memberRow));
      else say("desk.bans.noMatch");
    } catch {
      say(ERROR);
    }
  }));
  return el("section", { class: "import-step import-claim" }, el("p", { text: t("import.claim.help") }), form, found);
}
