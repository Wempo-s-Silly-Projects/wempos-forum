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

// A board can give new posts a starting text (module topic-templates). It goes
// into an empty box, and changes with the board as long as you haven't touched
// it. What you wrote is never replaced without asking.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { replaceRange, setText } from "./field.js";

const FALLBACK_BOARD = "general";
const LONGEST = 5000;

/** The board a composer posts to: its own, the one picked in it, or the usual one. */
export const boardOf = (form) => form.dataset.board || form.elements.board?.value || FALLBACK_BOARD;

/** draftReady settles once an unsent draft is back: that one wins. */
export async function attachTemplates(form, field, draftReady) {
  const status = el("p", { class: "visually-hidden board-template-status", "aria-live": "polite" });
  const reset = el("button", { type: "button", class: "button-link board-template-reset", icon: "undo-2", hidden: true, text: t("boardTemplates.reset"), on: { click: startOver } });
  form.append(reset, status);

  const [answer] = await Promise.all([api("/api/board-templates").catch(() => null), draftReady]);
  const templates = answer?.templates ?? {};
  const template = () => {
    const text = String(templates[boardOf(form)] ?? "").slice(0, LONGEST);
    return text.trim() ? text : "";
  };
  const isUntouched = () => !field.value.trim() || field.value === form.dataset.untouchedText;

  function fill(text, message, put) {
    // First, so the draft that listens to the box knows this isn't one.
    form.dataset.untouchedText = text;
    put(text);
    if (text) status.textContent = t(message);
  }
  const putBack = (text) => replaceRange(field, 0, field.value.length, text);

  function startOver() {
    const text = template();
    if (!text || (!isUntouched() && field.value !== text && !globalThis.confirm(t("boardTemplates.resetConfirm")))) return;
    fill(text, "boardTemplates.added", putBack);
  }

  form.elements.board?.addEventListener("change", (event) => {
    reset.hidden = !template();
    if (!isUntouched() || template() === field.value) return;
    fill(template(), "boardTemplates.swapped", putBack);
    event.target.focus();
  });
  reset.hidden = !template();
  if (template() && !field.value.trim()) fill(template(), "boardTemplates.added", (text) => setText(field, text));
}
