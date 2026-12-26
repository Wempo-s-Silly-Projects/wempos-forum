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

// The "report this" window (it's in index.html), for a post or a profile.
import { api } from "../core/api.js";
import { setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";

const TAKE_IT_DOWN = "/take-it-down";
const TITLES = Object.freeze({ post: "reports.titlePost", profile: "reports.titleProfile" });
const PATHS = Object.freeze({ post: "posts", profile: "users" });

const part = (name) => document.querySelector(`#report-${name}`);

/** The form for pictures shared without consent, with the post filled in. */
export function takeItDownHref(postId) {
  const id = Number(postId);
  return Number.isSafeInteger(id) && id > 0 ? `${TAKE_IT_DOWN}?post=${id}` : TAKE_IT_DOWN;
}

// "It's illegal" asks for more: the law, and that they mean it.
function showIllegalPart() {
  const isIllegal = !part("illegal").hidden && part("illegal-toggle").checked;
  part("illegal-fields").hidden = !isIllegal;
  part("good-faith").required = isIllegal;
  if (!isIllegal) part("good-faith").checked = false;
  document.querySelector("label[for=report-reason]").textContent = t(isIllegal ? "dsaReports.explain" : "shell.reportReason");
  return isIllegal;
}

function open(kind, id) {
  if (!id) throw new Error(t("reports.targetGone"));
  const dialog = part("dialog");
  const { dataset } = dialog.querySelector("form");
  dataset.targetType = kind;
  dataset.targetId = id;
  part("title").textContent = t(TITLES[kind]);
  part("illegal").hidden = kind !== "post" || !moduleOptedIn("dsa-reporting");
  part("illegal-toggle").checked = false;
  part("illegal-toggle").onchange = showIllegalPart;
  showIllegalPart();
  part("take-it-down").setAttribute("href", takeItDownHref(kind === "post" ? id : null));
  part("take-it-down").onclick = () => dialog.close();
  dialog.showModal();
  part("reason").focus();
}

export const ACTIONS = {
  report: ({ dataset }) => open("post", dataset.postId),
  "report-profile": ({ dataset }) => open("profile", dataset.profileId),
  "close-report": () => part("dialog").close(),
};

export const FORMS = {
  report: async (form, text) => {
    const { targetType, targetId } = form.dataset;
    const illegal = showIllegalPart() && { law: text("law").trim(), goodFaith: text("goodFaith") === "on" };
    await api(`/api/${PATHS[targetType]}/${encodeURIComponent(targetId)}/reports`, {
      method: "POST", body: { reason: text("reason"), ...(illegal && { illegal }) },
    });
    part("dialog").close();
    form.reset();
    showIllegalPart();
    setMessage(t("reports.sent"));
  },
};
