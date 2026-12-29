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

// "Are you sure?" One <dialog> in index.html, filled in for each question.
import { t } from "./i18n.js";

const YES_LABELS = Object.freeze({ block: "common.block", delete: "common.delete", unblock: "common.unblock" });

let confirmed = null;

/** kind: "delete", "block" or "unblock". yes() runs on the red button and closes the question itself once it worked. */
export function askFirst(title, message, kind, yes) {
  if (!Object.hasOwn(YES_LABELS, kind)) throw new TypeError(`askFirst can't ask about: ${kind}`);
  const dialog = document.querySelector("#confirm-dialog");
  dialog.querySelector("#confirm-title").textContent = title;
  dialog.querySelector("#confirm-message").textContent = message;
  const [block, other] = [dialog.querySelector("#confirm-block"), dialog.querySelector("#confirm-delete")];
  block.hidden = kind !== "block";
  other.hidden = kind === "block";
  (kind === "block" ? block : other).textContent = t(YES_LABELS[kind]);
  confirmed = yes;
  dialog.showModal();
}

export function closeQuestion() {
  confirmed = null;
  document.querySelector("#confirm-dialog").close();
}

// Off while it runs, so a double click can't delete twice. When it fails the
// question stays open and the same button tries again.
async function answerYes(button) {
  if (!confirmed) return;
  const running = confirmed;
  button.disabled = true;
  try {
    await running();
    if (confirmed === running) confirmed = null;
  } finally {
    button.disabled = false;
  }
}

export const ACTIONS = { "confirm-cancel": closeQuestion, "confirm-delete": answerYes, "confirm-block": answerYes };
