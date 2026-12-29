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

// Canned replies: saved answers that staff keep (module discourse-templates).
// The one you pick goes in behind your own words, never over them.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { maskSpoilers } from "../shared/markdown-core.js";
import { replaceRange } from "./field.js";
import { popupButton } from "./popup.js";
import { oneLine } from "./snippet.js";

const PREVIEW_CHARS = 140;

/** The replies with every word you looked for in their title or text. */
export function findReplies(replies, wanted) {
  const words = wanted.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return replies.filter(({ title, body }) => {
    const text = `${title}\n${body}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** One line of it. What a spoiler hides stays hidden. */
export function previewOf(body) {
  const line = oneLine(maskSpoilers(body));
  return line.length > PREVIEW_CHARS ? `${line.slice(0, PREVIEW_CHARS - 1)}…` : line;
}

function draw({ replies, canManage }, pick) {
  const search = el("input", { type: "search", class: "canned-replies-search", "aria-label": t("cannedReplies.search"), placeholder: t("cannedReplies.search") });
  const status = el("p", { class: "canned-replies-empty muted", role: "status" });
  const list = el("ul", { class: "canned-replies-list" });

  const item = (reply) => el("li", {}, el("button", { type: "button", class: "canned-replies-item", on: { click: () => pick(reply) } },
    el("strong", { text: reply.title }), el("span", { class: "muted", text: previewOf(reply.body) })));
  function paint() {
    const found = findReplies(replies, search.value);
    const nothing = replies.length ? "cannedReplies.noMatches" : canManage ? "cannedReplies.emptyStaff" : "cannedReplies.empty";
    status.textContent = found.length ? "" : t(nothing);
    list.replaceChildren(...found.map(item));
  }
  // Up and down go through the list and back to the search.
  function onKey(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const stops = [search, ...list.querySelectorAll("button")];
    const at = stops.indexOf(event.target);
    if (!step || at === -1) return;
    event.preventDefault();
    stops[Math.min(stops.length - 1, Math.max(0, at + step))].focus();
  }
  search.addEventListener("input", paint);
  for (const node of [search, list]) node.addEventListener("keydown", onKey);
  paint();
  return [search, status, list];
}

export const cannedButton = (field) => popupButton({
  name: "canned-replies",
  buttonClass: "composer-tool-canned",
  sign: "📋",
  label: t("modules.label.cannedReplies"),
  tooltip: t("cannedReplies.tooltip"),
  title: t("modules.label.cannedReplies"),
  // Fresh every time: staff may have just added one.
  load: () => api("/api/canned-replies"),
  failed: (error) => error.message || t("cannedReplies.loadFailed"),
  draw: (answer, close) => draw(answer, (reply) => {
    close();
    replaceRange(field, field.selectionEnd, field.selectionEnd, reply.body);
    // Only a counter for the staff.
    api(`/api/canned-replies/${reply.id}/use`, { method: "POST" }).catch(() => {});
  }),
});
