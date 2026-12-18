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

// v4.0 plan 4 Task 1: the boot shell's DOM singletons and the tiny panel
// helpers every route module builds screens out of. The singletons are the
// static markup's fixed nodes (#main-content, the status/error bar, the
// report/confirm/lightbox dialogs), queried once at import exactly as app.js
// did at boot; the helpers (element/setMessage/addHeading/createPanel/
// addSubmit) moved verbatim from app.js. No other module imports app.js, so
// this file is the shared homegoing forward.
//
// The confirm dialog's pending destructive handler lives HERE as module-private
// mutable state: a `let` re-export cannot be mutated by an importer, so the
// boot layer's confirm-ok / confirm-cancel actions reach it through the
// getConfirmHandler/clearConfirmHandler accessors instead of the bare binding
// the monolith shared.
import { addText } from "./forms.js";
import { t } from "./i18n.js";

                                                           
                                           
const CONFIRM_ACTIONS                    = ["block", "delete", "unblock"];

// A fixed node the code is about to use. Like the old bare property access, a
// missing one throws a TypeError right there (now with its name).
export function need   (node          , name        )    {
  if (!node) throw new TypeError(`${name} is missing from the page`);
  return node;
}

export const main = document.querySelector             ("#main-content");
/** #main-content for route renderers; throws a TypeError if the shell lacks it. */
export const mainContent = ()              => need(main, "#main-content");
export const accountActions = document.querySelector             ("#account-actions");
export const statusMessage = document.querySelector             ("#status-message");
export const errorMessage = document.querySelector             ("#error-message");
export const reportDialog = document.querySelector                   ("#report-dialog");
export const reportForm = need(reportDialog, "#report-dialog").querySelector                 ('[data-form="report"]');
export const attachmentLightbox = document.querySelector                   ("#attachment-lightbox");
export const confirmDialog = document.querySelector                   ("#confirm-dialog");
export const confirmBlock = need(confirmDialog, "#confirm-dialog").querySelector                   ("#confirm-block");
export const confirmDelete = need(confirmDialog, "#confirm-dialog").querySelector                   ("#confirm-delete");
const confirmTitle = need(confirmDialog, "#confirm-dialog").querySelector             ("#confirm-title");
const confirmMessage = need(confirmDialog, "#confirm-dialog").querySelector             ("#confirm-message");
let confirmHandler                        = null;
export let action                       = null;

function isConfirmAction(value         )                         {
  return typeof value === "string" && CONFIRM_ACTIONS.includes(value);
}
// Destructive-action confirmation (v2.4.1 feature): one shared dialog for both
// deletion flows. openConfirmDialog fills the copy from the pending action and
// stores its handler; the confirm-ok button runs it. Copy always reaches the
// DOM through textContent, never markup.
export function openConfirmDialog(title        , message        , actionType         , onConfirm                )       {
  if (!isConfirmAction(actionType)) {
    throw new TypeError(`Unsupported confirmation action: ${String(actionType)}`);
  }
  if (typeof onConfirm !== "function") {
    throw new TypeError("A confirmation callback is required.");
  }

  need(confirmTitle, "#confirm-title").textContent = title;
  need(confirmMessage, "#confirm-message").textContent = message;

  // The dialog has separate Block and Delete/Unblock buttons. Configure their
  // visibility and label on every open so Cancel, Escape, and failed requests
  // cannot leave stale button state for the next confirmation.
  const isBlock = actionType === "block";
  need(confirmBlock, "#confirm-block").hidden = !isBlock;
  const deleteButton = need(confirmDelete, "#confirm-delete");
  deleteButton.hidden = isBlock;
  deleteButton.textContent = actionType === "unblock" ? t("common.unblock") : t("common.delete");

  action = actionType;
  confirmHandler = onConfirm;
  need(confirmDialog, "#confirm-dialog").showModal();
}

export const getConfirmHandler = ()                        => confirmHandler;
export const clearConfirmHandler = ()       => {
  confirmHandler = null;
};

                                                                                                                                        
                                                                                         
function element(tagName        , className = "", text                )              {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function setMessage(message = "", isError = false)       {
  need(statusMessage, "#status-message").textContent = isError ? "" : message;
  need(errorMessage, "#error-message").textContent = isError ? message : "";
}

export function addHeading(parent            , text        , level = 1)              {
  const heading = element(`h${level}`, level === 1 ? "page-heading" : "", text);
  parent.append(heading);
  return heading;
}

export function createPanel(title        , description = "")              {
  const panel = element("section", "panel");
  addHeading(panel, title, 2);
  if (description) addText(document, panel, "p", description, "muted");
  return panel;
}

export function addSubmit(form            , label        )                    {
  const button = element("button", "button button-primary", label);
  button.type = "submit";
  form.append(button);
  return button;
}

export { element };
