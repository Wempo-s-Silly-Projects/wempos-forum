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

// Batch H: a small formatting toolbar above the composer textarea (in place
// of EasyMDE, which would swap the textarea for its own editor and break the
// live preview, drafts and the mention picker). It is a WAI-ARIA toolbar: one
// Tab stop, arrow keys / Home / End move between buttons. Each button is
// named by the existing format.* string and shows a vendored icon (v5.95).
// Ctrl/Cmd+B, I and K format from the textarea itself. Every edit goes
// through field-edit.js, so Ctrl/Cmd+Z undoes it.
import { t } from "./i18n.ts";
import { FORMAT_KINDS, applyFormat } from "./composer-format.ts";
import { isImeComposing } from "./focus-utils.ts";
import { vendorIcon } from "./icons.ts";
import { createEmojiToggle, emojiPickerOn } from "./emoji-picker.ts";
import { createCannedRepliesToggle } from "./canned-replies.ts";

interface FormatEntry { kind: string; icon: string; labelKey: string; key?: string }

const SHORTCUTS = new Map<string, string>(FORMAT_KINDS.filter((entry) => entry.key).map((entry: FormatEntry): [string, string] => [entry.key ?? "", entry.kind]));

// The formatting kind a textarea keydown asks for, or null.
export function shortcutFormat(event: KeyboardEvent | null | undefined): string | null {
  if (!event || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  if (isImeComposing(event)) return null;
  return SHORTCUTS.get(String(event.key ?? "").toLowerCase()) ?? null;
}

// Only the toolbar's own buttons rove.
const toolButtons = (toolbar: HTMLElement): HTMLButtonElement[] =>
  Array.from(toolbar.children).filter((node): node is HTMLButtonElement => node.tagName === "BUTTON");

function moveFocus(toolbar: HTMLElement, event: KeyboardEvent): void {
  const buttons = toolButtons(toolbar);
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index === -1) return;
  const last = buttons.length - 1;
  const moves: Readonly<Record<string, number>> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: last };
  const next = moves[event.key];
  if (next === undefined) return;
  event.preventDefault();
  const target = buttons[(next + buttons.length) % buttons.length];
  if (!target) return;
  for (const button of buttons) button.tabIndex = button === target ? 0 : -1;
  target.focus();
}

function formatButton(document: Document, entry: FormatEntry, field: HTMLTextAreaElement | null | undefined): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "composer-tool";
  button.dataset.format = entry.kind;
  // v5.95: an icon in place of the marker glyph; the name stays in aria-label.
  button.append(vendorIcon(document, entry.icon));
  button.setAttribute("aria-label", t(entry.labelKey));
  button.title = t(entry.labelKey);
  if (entry.key) button.setAttribute("aria-keyshortcuts", "Control+" + entry.key.toUpperCase() + " Meta+" + entry.key.toUpperCase());
  // mousedown keeps the textarea's selection where the member left it.
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", () => applyFormat(field, entry.kind));
  return button;
}

export function createComposerToolbar(
  field: HTMLTextAreaElement | null | undefined, document: Document,
  { emoji = true, cannedReplies = false }: { emoji?: boolean; cannedReplies?: boolean } = {},
): HTMLDivElement {
  const toolbar = document.createElement("div");
  toolbar.className = "composer-toolbar";
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", t("composer.toolbarLabel"));
  if (field?.id) toolbar.setAttribute("aria-controls", field.id);
  const buttons: HTMLElement[] = FORMAT_KINDS.map((entry: FormatEntry) => formatButton(document, entry, field));
  // Emoji picker module (on by default): the 🙂 button rides last.
  if (emoji && field && emojiPickerOn(document)) buttons.push(createEmojiToggle(document, field));
  // Canned replies (C6): only when the caller says this viewer may use them.
  if (cannedReplies && field) buttons.push(createCannedRepliesToggle(document, field));
  buttons.forEach((button, index) => { button.tabIndex = index === 0 ? 0 : -1; });
  toolbar.append(...buttons);
  toolbar.addEventListener("keydown", (event) => moveFocus(toolbar, event));
  field?.addEventListener?.("keydown", (event) => {
    const kind = shortcutFormat(event);
    if (!kind) return;
    event.preventDefault();
    applyFormat(field, kind);
  });
  return toolbar;
}
