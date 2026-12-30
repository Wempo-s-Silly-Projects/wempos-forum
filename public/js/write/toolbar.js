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

// The row of buttons above the box you write in. One stop for Tab; the arrow
// keys, Home and End go from button to button.
import { api } from "../core/api.js";
import { el, isPickingWord } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { menuIcon } from "../core/icons.js";
import { moduleOn, moduleOptedIn, setting } from "../core/site.js";
import { isStaff, state } from "../core/state.js";
import { emojiButton } from "./emoji-picker.js";
import { replaceRange } from "./field.js";
import { FORMATS, format } from "./format.js";
import { popupButton } from "./popup.js";

/** The format this key press asks for, if any. */
export function formatForKey(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || isPickingWord(event)) return null;
  return FORMATS.find(({ key }) => key === event.key.toLowerCase()) ?? null;
}

const formatButton = (field, entry) => el("button", {
  type: "button", class: "composer-tool", data: { format: entry.kind }, "aria-label": t(`format.${entry.kind}`), title: t(`format.${entry.kind}`),
  "aria-keyshortcuts": entry.key ? `Control+${entry.key.toUpperCase()} Meta+${entry.key.toUpperCase()}` : null,
  on: {
    // The box keeps the keyboard and what's selected in it.
    mousedown: (event) => event.preventDefault(),
    click: () => format(field, entry),
  },
}, menuIcon(entry.icon));

// The server checks again.
const mayUseCanned = () => state.user && moduleOptedIn("discourse-templates") && (isStaff() || setting("canned_replies_groups") === "members");

const cannedPanel = () => import("./canned-replies.js").catch(() => { throw new Error(t("cannedReplies.loadFailed")); });

const cannedButton = (field) => popupButton({
  name: "canned-replies",
  buttonClass: "composer-tool-canned",
  sign: "📋",
  label: t("modules.label.cannedReplies"),
  tooltip: t("cannedReplies.tooltip"),
  title: t("modules.label.cannedReplies"),
  // Fresh every time: staff may have just added one.
  load: () => Promise.all([api("/api/canned-replies"), cannedPanel()]),
  failed: (error) => error.message || t("cannedReplies.loadFailed"),
  draw: ([answer, { drawReplies }], close) => drawReplies(answer, (reply) => {
    close();
    // Behind your own words, never over them.
    replaceRange(field, field.selectionEnd, field.selectionEnd, reply.body);
    // Only a counter for the staff.
    api(`/api/canned-replies/${reply.id}/use`, { method: "POST" }).catch(() => {});
  }),
});

const STEPS = { ArrowRight: 1, ArrowLeft: -1 };
function moveAlong(event) {
  const buttons = [...event.currentTarget.querySelectorAll(":scope > button")];
  const at = buttons.indexOf(event.target);
  const to = { Home: 0, End: buttons.length - 1 }[event.key] ?? at + (STEPS[event.key] ?? NaN);
  if (at === -1 || Number.isNaN(to)) return;
  event.preventDefault();
  const next = buttons[(to + buttons.length) % buttons.length];
  for (const button of buttons) button.tabIndex = button === next ? 0 : -1;
  next.focus();
}

export function toolbar(field) {
  const buttons = [
    ...FORMATS.map((entry) => formatButton(field, entry)),
    moduleOn("emoji-picker") && emojiButton(field),
    mayUseCanned() && cannedButton(field),
  ].filter(Boolean);
  for (const [index, button] of buttons.entries()) button.tabIndex = index === 0 ? 0 : -1;
  field.addEventListener("keydown", (event) => {
    const entry = formatForKey(event);
    if (!entry) return;
    event.preventDefault();
    format(field, entry);
  });
  return el("div", {
    class: "composer-toolbar", role: "toolbar", "aria-label": t("composer.toolbarLabel"), "aria-controls": field.id, on: { keydown: moveAlong },
  }, buttons);
}
