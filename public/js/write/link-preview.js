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

// A line in a post that's only a link gets a "show link preview" button. The
// forum fetches that page, and only when somebody presses, so the other site
// never sees who reads here. The card is text; their pictures aren't shown.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

/** The outside https link this line is, or null. */
export function onlyLink(line) {
  const [link] = line.children;
  if (line.children.length !== 1 || link.tagName !== "A" || line.textContent.trim() !== link.textContent.trim()) return null;
  return link.protocol === "https:" && link.host !== location.host ? link : null;
}

const card = ({ url, title, description, siteName, host }) => el("aside", { class: "link-preview-card", "aria-label": t("safety.previewLabel") },
  el("a", { class: "link-preview-title", href: url, target: "_blank", rel: "noopener noreferrer nofollow ugc", text: title }),
  description && el("p", { class: "link-preview-description", text: description }),
  el("p", { class: "link-preview-site muted", text: siteName || host }));

async function show(button, url) {
  button.disabled = true;
  const answer = await api(`/api/link-preview?url=${encodeURIComponent(url)}`).catch(() => null);
  button.replaceWith(answer?.ok ? card(answer.preview) : el("p", { class: "link-preview-unavailable muted", text: t("safety.previewUnavailable") }));
}

export function addPreviewButtons(root) {
  for (const line of root.querySelectorAll(".post-card p.post-body")) {
    const link = line.closest(".post-quote") ? null : onlyLink(line);
    if (!link || line.nextElementSibling?.matches("[class^='link-preview-']")) continue;
    line.after(el("button", { type: "button", class: "link-preview-show", text: t("safety.previewShow"), on: { click: (event) => show(event.currentTarget, link.href) } }));
  }
}
