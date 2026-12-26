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

// A small button that copies a text and says whether it worked.
import { el } from "./dom.js";
import { t } from "./i18n.js";
import { icon } from "./icons.js";

const SHOWN_MS = 2000;

/** False when the browser won't let us. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The button of a code block. getText runs on the press, so it copies what's there then. */
export function copyButton(getText) {
  const label = t("render.copyCode");
  const status = el("span", { class: "copy-code-status", role: "status" });
  const button = el("button", {
    type: "button", class: "button button-quiet icon-button copy-code", "aria-label": label, title: label,
    on: {
      async click() {
        const copied = await copyText(getText());
        button.dataset.copied = String(copied);
        status.textContent = t(copied ? "render.codeCopied" : "render.copyCodeFailed");
        setTimeout(() => { status.textContent = ""; }, SHOWN_MS);
      },
    },
  }, icon("copy"));
  return el("span", { class: "codeblock-tools" }, status, button);
}
