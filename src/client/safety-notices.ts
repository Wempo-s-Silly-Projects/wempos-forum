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

// Safety notices: the TAKE IT DOWN page's form and receipt (47 USC 223a), the
// sign-up line about parental controls (47 USC 230(d)). The desk where requests
// are answered is removal-desk.ts, loaded only for people who can use it.
// Server side: api/take-it-down.ts. Everything is textContent, never HTML.
import { fieldOf } from "./api.ts";
import { t } from "./i18n.ts";
import { TAKE_IT_DOWN_PATH } from "./site-settings.ts";

export { TAKE_IT_DOWN_PATH };
// FTC consumer advice: lists current parental control providers (Apple,
// Google, Microsoft and more), checked 2026-12-20.
export const PARENTAL_CONTROLS_URL = "https://consumer.ftc.gov/articles/how-use-parental-controls-keep-your-kid-safer-online";
const MAX_LONG = 2000;
// Same cap as the server (api/take-it-down.ts MAX_REMOVE_POSTS).
const MAX_REMOVE_POSTS = 20;
type Values = { get(name: string): unknown };

export function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

// The sign-up line (230(d)): tools exist, and here is who makes them.
export function parentalControlsNote(doc: Document): HTMLParagraphElement {
  const note = node(doc, "p", t("signupSafety.parentalControls") + " ", "muted parental-controls");
  const link = node(doc, "a", t("signupSafety.parentalControlsLink"));
  link.setAttribute("href", PARENTAL_CONTROLS_URL);
  link.setAttribute("rel", "noopener noreferrer"); // i18n-ignore: link relation tokens
  note.append(link);
  return note;
}

// The report dialog's link: carries the post so the form can name it.
export function takeItDownHref(postId: unknown): string {
  const id = Number(postId);
  return Number.isSafeInteger(id) && id > 0 ? TAKE_IT_DOWN_PATH + "?post=" + id : TAKE_IT_DOWN_PATH;
}

// ?post=123 -> "https://<site>/posts/123", else "".
export function prefilledLocation(search: string, origin: string): string {
  const id = Number(new URLSearchParams(search).get("post"));
  return Number.isSafeInteger(id) && id > 0 ? origin + "/posts/" + id : "";
}

function labelled(doc: Document, labelKey: string, control: HTMLElement, hintKey?: string): HTMLLabelElement {
  const label = node(doc, "label", undefined, "take-it-down-field");
  label.append(node(doc, "span", t(labelKey)));
  if (hintKey) label.append(node(doc, "small", t(hintKey), "muted"));
  label.append(control);
  return label;
}

function textArea(doc: Document, name: string, required: boolean, value = ""): HTMLTextAreaElement {
  const area = doc.createElement("textarea");
  area.name = name;
  area.rows = 3;
  area.maxLength = MAX_LONG;
  area.required = required;
  area.value = value;
  return area;
}

function textInput(doc: Document, name: string, maxLength: number, autocomplete: string): HTMLInputElement {
  const input = doc.createElement("input");
  input.type = "text";
  input.name = name;
  input.maxLength = maxLength;
  input.required = true;
  input.setAttribute("autocomplete", autocomplete);
  return input;
}

function radio(doc: Document, value: string, labelKey: string): HTMLLabelElement {
  const label = node(doc, "label", undefined, "report-check");
  const input = doc.createElement("input");
  input.type = "radio";
  input.name = "actingFor";
  input.value = value;
  input.required = true;
  label.append(input, doc.createTextNode(" "), node(doc, "span", t(labelKey)));
  return label;
}

// The request form (data-form="take-it-down"; pages.ts submits it).
export function createTakeItDownForm(doc: Document, location = ""): HTMLFormElement {
  const form = node(doc, "form", undefined, "take-it-down-form");
  form.dataset.form = "take-it-down";
  form.append(node(doc, "h3", t("takeItDown.formTitle")));
  form.append(node(doc, "p", t("takeItDown.noImage"), "notice take-it-down-no-image"));
  form.append(labelled(doc, "takeItDown.locations", textArea(doc, "locations", true, location), "takeItDown.locationsHint"));
  const who = node(doc, "fieldset", undefined, "take-it-down-who");
  who.append(node(doc, "legend", t("takeItDown.actingFor")), radio(doc, "self", "takeItDown.actingSelf"), radio(doc, "behalf", "takeItDown.actingBehalf"));
  form.append(who);
  const goodFaith = node(doc, "label", undefined, "report-check");
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.name = "goodFaith";
  box.required = true;
  goodFaith.append(box, doc.createTextNode(" "), node(doc, "span", t("takeItDown.goodFaith")));
  form.append(goodFaith);
  form.append(labelled(doc, "takeItDown.details", textArea(doc, "details", false), "takeItDown.detailsHint"));
  form.append(labelled(doc, "takeItDown.signature", textInput(doc, "signature", 200, "name"), "takeItDown.signatureHint"));
  form.append(labelled(doc, "takeItDown.contact", textInput(doc, "contact", 320, "email"), "takeItDown.contactHint"));
  const submit = node(doc, "button", t("takeItDown.send"));
  submit.type = "submit";
  form.append(submit);
  return form;
}

// The request body from the form's values.
export function takeItDownBody(values: Values): Record<string, unknown> {
  const text = (name: string) => String(values.get(name) ?? "");
  return {
    locations: text("locations"),
    actingFor: text("actingFor"),
    goodFaith: values.get("goodFaith") === "on",
    details: text("details"),
    signature: text("signature"),
    contact: text("contact"),
  };
}

// What the person sees after sending: the request number and the 48-hour promise.
// No exact time on purpose: the clock runs from a *valid* request, which the
// owner judges, so a date here would over-promise.
export function takeItDownReceipt(doc: Document, reply: unknown): HTMLElement {
  const box = node(doc, "div", undefined, "notice take-it-down-receipt");
  box.setAttribute("role", "status");
  const id = Number(fieldOf(reply, "id"));
  box.append(node(doc, "p", t("takeItDown.sent", { id: Number.isSafeInteger(id) ? id : "?" })));
  box.append(node(doc, "p", t("takeItDown.sentDue")));
  return box;
}

// ---- small helpers the removal desk shares ---------------------------------

// Post numbers named in the request's links: "/posts/123" is 123, and
// "/posts/12#reply-34" is the reply 34, never the thread it's in.
export function postIdsIn(text: string): number[] {
  const ids = [...String(text).matchAll(/\/posts\/([0-9]{1,15})(?![0-9])(?:[^\s<>"')\]#]*#reply-([0-9]{1,15})(?![0-9]))?/g)]
    .map((match) => Number(match[2] ?? match[1]));
  return [...new Set(ids)].slice(0, MAX_REMOVE_POSTS);
}
// "12, 13 14" -> [12, 13, 14]
export const readPostNumbers = (text: string): number[] =>
  [...new Set(String(text).split(/[\s,]+/).filter(Boolean).map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);
