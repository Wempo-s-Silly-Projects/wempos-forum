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

// v4.0 plan 4 Task 9: the report-dialog concern — the shared report dialog
// (posts and profiles both funnel here), its submit, and the dispatch
// entries (report / close-report / report-profile). Bodies moved verbatim
// out of app.js. The dialog + form singletons live in ../dom.js.
import { api } from "../api.js";
import { reportDialog, reportForm, setMessage } from "../dom.js";
import { t } from "../i18n.js";
import { illegalPayload, prepareIllegalReport, syncIllegalFields } from "../dsa-reports.js";
import { takeItDownHref } from "../safety-notices.js";
import { illegalReportHref } from "../site-settings.js";

                                          
                                                  
                                                               

// The dialog, form and title are page singletons: a missing one is a broken
// page, so throw the same TypeError the old bare property access did.
function present   (node          , name        )    {
  if (node == null) throw new TypeError(name + " is missing");
  return node;
}

// The dialog opener: a card's Report button passes the button (the post id
// rides its dataset); the profile button passes a {type, id} pair.
function openReportDialog(target                                  )       {
  const isButton = target instanceof HTMLButtonElement;
  const targetType = isButton ? "post" : target.type;
  const targetId = isButton ? target.dataset.postId : target.id;
  if (!["post", "profile"].includes(targetType) || !targetId) {
    throw new Error(t("reports.targetGone"));
  }
  const form = present(reportForm, "reportForm");
  form.dataset.targetType = targetType;
  form.dataset.targetId = String(targetId);
  present(document.querySelector("#report-title"), "#report-title").textContent =
    targetType === "profile" ? t("reports.titleProfile") : t("reports.titlePost");
  // Illegal-content reports (F9, opt-in): posts only.
  prepareIllegalReport(document, targetType);
  // TAKE IT DOWN: the intimate-image request form, with this post named.
  const takeItDown = document.querySelector                   ("#report-take-it-down");
  if (takeItDown) {
    takeItDown.setAttribute("href", takeItDownHref(targetType === "post" ? targetId : null));
    takeItDown.onclick = () => present(reportDialog, "reportDialog").close();
  }
  // Illegal content: the form anyone can use, with this post named.
  const illegalPage = document.querySelector                   ("#report-illegal-page");
  if (illegalPage) {
    illegalPage.setAttribute("href", illegalReportHref(targetType === "post" ? targetId : null));
    illegalPage.onclick = () => present(reportDialog, "reportDialog").close();
  }
  present(reportDialog, "reportDialog").showModal();
  present(form.querySelector("textarea"), "textarea").focus();
}

async function submitReportForm(text           , values                         )                {
  const form = present(reportForm, "reportForm");
  const targetType = form.dataset.targetType || "post";
  const targetId = encodeURIComponent(form.dataset.targetId || "");
  const endpoint = targetType === "profile"
    ? "/api/users/" + targetId + "/reports"
    : "/api/posts/" + targetId + "/reports";
  const illegal = targetType === "post" && values ? illegalPayload(values, document) : null;
  await api(endpoint, { method: "POST", body: illegal ? { reason: text("reason"), illegal } : { reason: text("reason") } });
  present(reportDialog, "reportDialog").close();
  form.reset();
  syncIllegalFields(document);
  delete form.dataset.targetType;
  delete form.dataset.targetId;
  present(document.querySelector("#report-title"), "#report-title").textContent = t("reports.titlePost");
  setMessage(t("reports.sent"));
}

// The registration seam: the report form submits through FORM_HANDLERS; the
// dialog's open/close buttons merge into handleButtonAction's dispatch map.
export const FORM_HANDLERS = {
  report: (_form                 , text           , values              ) => submitReportForm(text, values),
};

export const ACTIONS = {
  report: (button                   ) => openReportDialog(button),
  "close-report": () => present(reportDialog, "reportDialog").close(),
  "report-profile": (button                   ) => openReportDialog({ type: "profile", id: button.dataset.profileId }),
};
