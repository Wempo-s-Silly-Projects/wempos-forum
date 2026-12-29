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

// Copies a link, and says so for two seconds.
import { copyText } from "../core/copy-button.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { icon } from "../core/icons.js";

const SHOWN_MS = 2000;

export const postLink = (postId) => `${location.origin}/posts/${postId}`;

/** link: something other than the post's own address. */
export function copyLinkButton(postId, { link = postLink(postId), label = t("render.copyLink") } = {}) {
  const status = el("span", { class: "copy-link-status", role: "status" });
  const copy = async ({ currentTarget: button }) => {
    const copied = await copyText(link);
    button.dataset.copied = String(copied);
    status.textContent = t(copied ? "render.linkCopied" : "render.copyLinkFailed");
    setTimeout(() => { status.textContent = ""; }, SHOWN_MS);
  };
  return el("span", { class: "copy-link-wrap" },
    el("button", { type: "button", class: "button button-quiet icon-button copy-link", "aria-label": label, title: label, on: { click: copy } }, icon("link")),
    status);
}
