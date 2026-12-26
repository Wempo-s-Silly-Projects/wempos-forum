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

// "About me" fields (Discourse-parity D7, module user-fields;
// api/user-fields.ts): the profile's "about me" list and the member's own
// settings panel. Fields and answers are plain text painted with
// textContent. Private answers only ever come from /api/me/user-fields.
import { api, fieldOf } from "./api.ts";
import type { ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const USER_FIELDS_MODULE = "user-fields";
export const ME_USER_FIELDS_PATH = "/api/me/user-fields";
export const PROFILE_FIELDS_PATH = "/api/user-fields/u/";
export const MAX_ANSWER_CHARS = 200;
export const userFieldsOn = (doc: Document | undefined = globalThis.document): boolean => siteModuleOptedIn(USER_FIELDS_MODULE, doc);

export type FieldKind = "text" | "dropdown" | "checkbox";
export interface AboutMeField { id: number; label: string; kind: FieldKind; options: string[]; showOnProfile: boolean; editable: boolean }
export interface ProfileAnswer { label: string; kind: FieldKind; value: string }
type Request = (path: string, options?: ApiOptions) => Promise<unknown>;

const KINDS: readonly string[] = ["text", "dropdown", "checkbox"];
const text = (key: string): string => String(t(key));

export function readFields(data: unknown): AboutMeField[] {
  const list = fieldOf(data, "fields");
  if (!Array.isArray(list)) return [];
  return list.flatMap((row: unknown) => {
    const id = Number(fieldOf(row, "id"));
    const kind = String(fieldOf(row, "kind"));
    const label = String(fieldOf(row, "label") ?? "");
    if (!Number.isSafeInteger(id) || !KINDS.includes(kind) || !label) return [];
    const options = fieldOf(row, "options");
    return [{
      id, label, kind: kind as FieldKind, options: Array.isArray(options) ? options.map(String) : [],
      showOnProfile: fieldOf(row, "showOnProfile") !== false, editable: fieldOf(row, "editable") !== false,
    }];
  });
}

export function readAnswers(data: unknown): ProfileAnswer[] {
  if (fieldOf(data, "available") !== true) return [];
  const list = fieldOf(data, "fields");
  if (!Array.isArray(list)) return [];
  return list.flatMap((row: unknown) => {
    const kind = String(fieldOf(row, "kind"));
    const label = String(fieldOf(row, "label") ?? "");
    const value = String(fieldOf(row, "value") ?? "");
    return KINDS.includes(kind) && label && value ? [{ label, kind: kind as FieldKind, value }] : [];
  });
}

// The text a profile shows for an answer: a ticked checkbox reads "yes".
export const answerText = (answer: ProfileAnswer): string => (answer.kind === "checkbox" ? text("userFields.yes") : answer.value);

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

export function createAboutMe(doc: Document, answers: readonly ProfileAnswer[]): HTMLElement {
  const section = node(doc, "section", undefined, "about-me");
  const list = node(doc, "dl");
  for (const answer of answers) list.append(node(doc, "dt", answer.label), node(doc, "dd", answerText(answer)));
  section.append(node(doc, "h3", text("userFields.profileTitle")), list);
  return section;
}

// Appends a slot now (so the page order holds), then fills or removes it.
export async function renderProfileFields(
  container: Element,
  profile: { username?: string | null } | null | undefined,
  doc: Document,
  { request = api, isCurrent = () => true }: { request?: Request; isCurrent?: () => boolean } = {},
): Promise<HTMLElement | null> {
  if (!userFieldsOn(doc) || !profile?.username) return null;
  const slot = node(doc, "div", undefined, "about-me-slot");
  container.append(slot);
  let answers: ProfileAnswer[];
  try {
    answers = readAnswers(await request(PROFILE_FIELDS_PATH + encodeURIComponent(profile.username)));
  } catch {
    answers = [];
  }
  if (!isCurrent() || !answers.length) {
    slot.remove();
    return null;
  }
  const section = createAboutMe(doc, answers);
  slot.replaceWith(section);
  return section;
}

interface Control { field: AboutMeField; read: () => string | boolean; element: HTMLInputElement | HTMLSelectElement }

function controlFor(doc: Document, field: AboutMeField, value: string): Control {
  const locked = !field.editable && Boolean(value);
  if (field.kind === "checkbox") {
    const box = node(doc, "input");
    box.type = "checkbox";
    box.checked = value === "1";
    box.disabled = locked;
    return { field, element: box, read: () => box.checked };
  }
  if (field.kind === "dropdown") {
    const select = node(doc, "select");
    const none = node(doc, "option", text("userFields.noAnswer"));
    none.value = "";
    select.append(none, ...field.options.map((choice) => {
      const option = node(doc, "option", choice);
      option.value = choice;
      return option;
    }));
    select.value = value;
    select.disabled = locked;
    return { field, element: select, read: () => select.value };
  }
  const input = node(doc, "input");
  Object.assign(input, { type: "text", maxLength: MAX_ANSWER_CHARS, value });
  input.disabled = locked;
  return { field, element: input, read: () => input.value.trim() };
}

function fieldRow(doc: Document, control: Control, value: string): HTMLElement {
  const row = node(doc, "label", undefined, "about-me-field");
  const notes: string[] = [];
  if (!control.field.showOnProfile) notes.push(text("userFields.private"));
  if (!control.field.editable) notes.push(text(value ? "userFields.locked" : "userFields.lockOnce"));
  if (control.field.kind === "checkbox") row.append(control.element, node(doc, "span", control.field.label));
  else row.append(node(doc, "span", control.field.label), control.element);
  if (notes.length) row.append(node(doc, "small", notes.join(" · "), "muted"));
  return row;
}

// fillAboutMePanel(panel, doc, data, request) -> false when the owner hasn't
// made any fields (the caller drops the panel). Saving re-fills the same panel.
export function fillAboutMePanel(panel: HTMLElement, doc: Document, data: unknown, request: Request = api, notice = ""): boolean {
  const fields = readFields(data);
  if (!fields.length) return false;
  const stored = fieldOf(data, "values");
  const values = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const body = node(doc, "div", undefined, "about-me-fields");
  const controls = fields.map((field) => {
    const value = String(values[String(field.id)] ?? "");
    const control = controlFor(doc, field, value);
    body.append(fieldRow(doc, control, value));
    return control;
  });
  const save = node(doc, "button", text("userFields.save"), "button");
  save.type = "button";
  const status = node(doc, "p", notice, "muted");
  status.setAttribute("role", "status");
  save.addEventListener("click", async () => {
    save.disabled = true;
    status.textContent = "";
    const answers: Record<string, string | boolean> = {};
    for (const control of controls) if (!control.element.disabled) answers[String(control.field.id)] = control.read();
    try {
      const fresh = await request(ME_USER_FIELDS_PATH, { method: "PUT", body: { values: answers } });
      fillAboutMePanel(panel, doc, fresh, request, text("userFields.saved"));
    } catch (error) {
      status.textContent = String(fieldOf(error, "message") || text("userFields.failed"));
      save.disabled = false;
    }
  });
  panel.replaceChildren(node(doc, "h2", text("userFields.title")), node(doc, "p", text("userFields.hint"), "muted"), body, save, status);
  panel.hidden = false;
  return true;
}

export function createAboutMeShell(doc: Document): HTMLElement {
  const panel = node(doc, "section", undefined, "panel about-me-panel");
  panel.append(node(doc, "h2", text("userFields.title")));
  panel.hidden = true;
  return panel;
}

// Settings hook: the panel (with its heading, so the settings tabs file it
// under "profile") goes in now; it fills in, or goes away, once loaded.
export async function renderAboutMeSettings(container: Element, doc: Document = globalThis.document, request: Request = api): Promise<HTMLElement | null> {
  if (!userFieldsOn(doc)) return null;
  const panel = createAboutMeShell(doc);
  container.append(panel);
  let filled: boolean;
  try {
    filled = fillAboutMePanel(panel, doc, await request(ME_USER_FIELDS_PATH), request);
  } catch {
    filled = false;
  }
  if (!filled) panel.remove();
  return filled ? panel : null;
}
