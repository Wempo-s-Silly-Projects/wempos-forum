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

// Gentle hints while you answer a post (module composer-messages). The forum
// is asked once, with the first letter you type.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

/** The hint in words, or "" when there's none. */
export function hintText(message) {
  switch (message?.id) {
    case "dont_feed_the_trolls": return t("composerMessages.dontFeedTheTrolls");
    case "dominating_topic": return t("composerMessages.dominatingTopic");
    case "get_a_room": return message.username ? t("composerMessages.getARoom", { name: message.username }) : "";
    default: return "";
  }
}

export function attachHints(form, field, postId) {
  field.addEventListener("input", async () => {
    // No answer, no hint.
    const answer = await api(`/api/composer-messages?postId=${postId}`).catch(() => null);
    const text = hintText(answer?.message);
    if (!text) return;
    const urgent = answer.message.id === "dont_feed_the_trolls";
    const box = el("div", { class: urgent ? "composer-message composer-message-urgent" : "composer-message", role: "status" },
      el("p", { text }), el("button", { type: "button", class: "button-link", text: t("composerMessages.dismiss"), on: { click: () => box.remove() } }));
    form.before(box);
  }, { once: true });
}
