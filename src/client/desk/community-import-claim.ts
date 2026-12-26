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

// "old members": find an imported account and make its one-use link
// (api/import/claim.ts). Shown under a finished import.
import { t } from "../i18n.ts";
import { button, el, type ImportRequest } from "./community-import-setup.ts";

interface Unclaimed { jobId: number; sourceId: string; username: string }

function memberRow(document: Document, request: ImportRequest, member: Unclaimed): HTMLElement {
  const row = el(document, "li");
  const make = button(document, t("render.copyLink"), "button-link");
  // The link is painted too: a browser may refuse the clipboard, and it's
  // never shown again.
  const link = el(document, "input");
  link.readOnly = true;
  link.hidden = true;
  link.setAttribute("aria-label", t("render.copyLink"));
  make.addEventListener("click", async () => {
    make.disabled = true;
    try {
      const made = await request<{ link: string }>("/api/admin/import/claim-link", { method: "POST", body: { jobId: member.jobId, sourceId: member.sourceId } });
      link.value = made.link;
      link.hidden = false;
      await globalThis.navigator?.clipboard?.writeText(made.link);
      make.textContent = t("render.linkCopied");
    } catch {
      make.textContent = link.value ? t("render.copyLink") : t("import.error.generic");
    }
    make.disabled = false;
  });
  row.append(el(document, "strong", member.username), make, link);
  return row;
}

export function createClaimSection(document: Document, request: ImportRequest): HTMLElement {
  const section = el(document, "section", undefined, "import-step import-claim");
  const label = el(document, "label", undefined, "import-field");
  const input = el(document, "input");
  input.type = "search";
  input.maxLength = 24;
  label.append(el(document, "span", t("auth.username")), input);
  const find = button(document, t("common.search"));
  const list = el(document, "ul", undefined, "import-claim-list");
  list.setAttribute("aria-live", "polite");
  const search = async (): Promise<void> => {
    find.disabled = true;
    try {
      const found = await request<{ members: Unclaimed[] }>("/api/admin/import/members?q=" + encodeURIComponent(input.value.trim()));
      list.replaceChildren(...(found.members.length > 0
        ? found.members.map((member) => memberRow(document, request, member))
        : [el(document, "li", t("desk.bans.noMatch"))]));
    } catch {
      list.replaceChildren(el(document, "li", t("import.error.generic")));
    }
    find.disabled = false;
  };
  find.addEventListener("click", () => void search());
  input.addEventListener("keydown", (event) => { if (event.key === "Enter") void search(); });
  section.append(el(document, "p", t("import.claim.help")), label, find, list);
  return section;
}
