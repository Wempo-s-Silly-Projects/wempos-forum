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

// Post templates in the new-post composer (Discourse-parity A12; the
// "topic-templates" module, api/board-templates.ts). An admin-set starting
// text per board goes into an EMPTY composer: on open (loaded fresh then,
// never from cached board data), and again when the member picks another
// board, but only while the text still matches the template that went in
// (anything they wrote is never overwritten). "reset to template" puts the
// board's template back, asking first when the text was changed. Each fill
// is announced to screen readers. The untouched template rides on
// form.dataset.untouchedText so drafts.js doesn't save it as a draft.
// Template text is plain text: it only ever sets the textarea's value.
import { api, fieldOf } from "./api.ts";
import { replaceFieldRange } from "./field-edit.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const BOARD_TEMPLATES_MODULE = "topic-templates";
export const MAX_BOARD_TEMPLATE = 5000;
const DEFAULT_BOARD = "general";

export const boardTemplatesOn = (doc: Document | undefined = globalThis.document): boolean => siteModuleOptedIn(BOARD_TEMPLATES_MODULE, doc);

// The board this composer posts to: a category composer's locked board, the
// home composer's <select>, or the server's default.
export function composerBoard(form: HTMLFormElement | null | undefined): string {
  return form?.dataset?.board || form?.querySelector?.<HTMLSelectElement>('select[name="board"]')?.value || DEFAULT_BOARD;
}

// templateFor(templates, board) -> the text, or "" (blank counts as none).
export function templateFor(templates: unknown, board: string): string {
  const value: unknown = templates && typeof templates === "object" ? Reflect.get(templates, board) : undefined;
  const text = typeof value === "string" ? value : "";
  return text.trim() ? text.slice(0, MAX_BOARD_TEMPLATE) : "";
}

// setComposerText(field, text): a whole-body swap through field-edit.js, so
// Ctrl/Cmd+Z brings the old text back.
function setComposerText(field: HTMLTextAreaElement, text: string): void {
  replaceFieldRange(field, 0, String(field.value ?? "").length, text);
}

// attachBoardTemplates(form, field, document, options) -> { ready, reset }
// (null when the module is off). options.request (api) and options.confirm
// (window.confirm) are swappable for tests.
export interface BoardTemplateOptions {
  request?: (path: string) => Promise<unknown>;
  confirm?: (text: string) => boolean;
  enabled?: boolean;
}

export function attachBoardTemplates(
  form: HTMLFormElement | null | undefined, field: HTMLTextAreaElement | null | undefined, document: Document, {
    request = api, confirm = (text: string) => globalThis.confirm?.(text) ?? true, enabled = boardTemplatesOn(document),
  }: BoardTemplateOptions = {},
): { ready: Promise<void>; reset: HTMLButtonElement } | null {
  if (!enabled || !form || !field) return null;
  const box = field;
  let templates: unknown = {};
  const status = document.createElement("p");
  status.className = "visually-hidden board-template-status";
  status.setAttribute("aria-live", "polite");
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "button-link board-template-reset";
  reset.textContent = t("boardTemplates.reset");
  reset.hidden = true;
  form.append(reset, status);

  const announce = (key: string): void => { status.textContent = t(key); };
  const remember = (text: string): void => {
    if (text) form.dataset.untouchedText = text;
    else delete form.dataset.untouchedText;
  };
  const sync = () => { reset.hidden = !templateFor(templates, composerBoard(form)); };

  function fill(text: string, key: string): void {
    setComposerText(box, text);
    remember(text);
    if (text) announce(key);
  }

  const select = form.querySelector?.<HTMLSelectElement>('select[name="board"]');
  select?.addEventListener("change", () => {
    const next = templateFor(templates, composerBoard(form));
    const untouched = form.dataset.untouchedText;
    const value = String(field.value ?? "");
    sync();
    // Only swap text the member never touched (or an empty box).
    if (value.trim() && value !== untouched) return;
    if (next === value) return;
    fill(next, "boardTemplates.swapped");
  });

  reset.addEventListener("click", () => {
    const text = templateFor(templates, composerBoard(form));
    if (!text) return;
    const value = String(field.value ?? "");
    if (value.trim() && value !== text && !confirm(t("boardTemplates.resetConfirm"))) return;
    fill(text, "boardTemplates.added");
    field.focus?.();
  });

  const ready = Promise.resolve()
    .then(() => request("/api/board-templates"))
    .then((data: unknown) => {
      const loaded = fieldOf(data, "templates");
      templates = loaded && typeof loaded === "object" ? loaded : {};
      sync();
      // A restored draft or anything typed while loading wins.
      if (String(field.value ?? "").trim()) return;
      const text = templateFor(templates, composerBoard(form));
      if (text) fill(text, "boardTemplates.added");
    })
    .catch(() => {
      templates = {};
      sync();
    });
  return { ready, reset };
}
