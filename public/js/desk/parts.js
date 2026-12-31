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

// The pieces the staff pages share: buttons that wait, dates, and the small
// editor most of them are (a few fields, a status line, a list).
import { el, main, setMessage } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { rerender } from "../core/router.js";

export const dateTime = (when) => (when ? new Date(when).toLocaleString(currentLocale()) : "");
export const dateOnly = (when) => (when ? new Date(when).toLocaleDateString(currentLocale()) : "");
export const count = (value) => (Number(value) || 0).toLocaleString(currentLocale());
export const list = (value) => (Array.isArray(value) ? value : []);

export const errorText = (error, key = "api.requestFailed") => error?.message || t(key, { status: 0 });
export const empty = (key) => el("p", { class: "empty-state", text: t(key) });
export const muted = (text) => el("p", { class: "muted", text });
/** What a post's pictures show, in the words that came with them. */
export const pictureWords = (all) => list(all).map((description) => el("p", { class: "attachment-described", text: t("desk.pictureWords", { description }) }));
export const statusLine = (name) => el("p", { class: name, role: "status" });

/** A label with its words in front of the control. */
export const labelled = (name, words, control) => el("label", { class: name }, el("span", { text: words }), control);
/** A checkbox with its words behind it. */
export function tick(name, words, attributes = {}) {
  const box = el("input", { type: "checkbox", ...attributes });
  return { box, label: el("label", { class: name }, box, el("span", { text: words })) };
}
/** pairs: [[value, words], ...] */
export const picker = (pairs, options = {}) => el("select", options, pairs.map(([value, words]) => el("option", { value, text: words })));

/** picture: the icon in front of the words. */
export const button = (words, picture, onClick, name = "button button-secondary") => el("button", { type: "button", class: name, icon: picture, text: words, on: { click: onClick } });
/** A button the router hands to the action of that name. */
export const actionButton = (action, words, data = {}, name = "button button-primary") =>
  el("button", { type: "button", class: name, text: words, data: { action, ...data } });
/** A form that is only its button. */
export const oneButtonForm = (name, words, data, look, picture) =>
  el("form", { data: { form: name, ...data } }, el("button", { type: "submit", class: look, icon: picture, text: words }));
export const actions = (...children) => el("div", { class: "form-actions" }, ...children);

/** Can't be pressed twice while it works. */
export async function whileBusy(control, run) {
  control.disabled = true;
  try {
    return await run();
  } finally {
    control.disabled = false;
  }
}

/** Shows the page again as it is now, then says what happened. */
export async function refreshed(message) {
  await rerender();
  setMessage(message);
}

/** The part with the pressed button is gone: carry on at the page's title. */
export function focusTitle() {
  const title = main().querySelector("h1");
  title?.setAttribute("tabindex", "-1");
  title?.focus();
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A form that sends itself: the router leaves one without a name alone. */
export const onSubmit = (form, run) => form.addEventListener("submit", (event) => {
  event.preventDefault();
  run();
});

/** A field whose only words are its placeholder; a screen reader gets them as its name. */
export const quietInput = (name, label, attributes = {}) =>
  el(attributes.rows ? "textarea" : "input", { class: name, "aria-label": t(label), placeholder: t(label), ...attributes });

/**
 * The small editor.
 *   name     { panel, form, status, list }: class names; panelTag and listTag when they aren't a div and a ul
 *   intro    what stands above the fields
 *   fields   what stands in the form, before its button
 *   addLabel, addIcon, add()   the button; add() may give back what to say when it worked
 *   load()   asks the server, rows(answer) turns it into list items
 *   canAdd() false: the list is full (asked after every load)
 *   none     what an empty list says, if anything
 *   failed   the text for an error that has none
 *   first    the answer, if the page already has it
 *   asForm   true: a real form, so Enter sends and the browser checks the fields
 *   listFirst  true: the list stands above the fields
 */
export function listEditor({ asForm = false, listFirst = false, name, intro = [], fields = [], addLabel, addIcon = "plus", add, load, rows, canAdd = () => true, none, failed, first }) {
  const status = statusLine(name.status);
  const items = el(name.listTag ?? "ul", { class: [name.list, "quick-list"].filter(Boolean).join(" "), tabindex: "-1" });
  const send = () => attempt(adder, async () => {
    status.textContent = "";
    const said = await add();
    await reload();
    if (said) status.textContent = said;
  }).then(() => { adder.disabled = !canAdd(); });
  const adder = addLabel && (asForm ? el("button", { type: "submit", class: "button button-primary", icon: addIcon, text: addLabel }) : button(addLabel, addIcon, send, "button button-primary"));

  const attempt = (control, run) => whileBusy(control, run).catch((error) => {
    status.textContent = errorText(error, failed);
  });
  // A button that can't be pressed while it works loses the keyboard at once.
  let wasInside = false;
  const paint = (answer) => {
    const made = rows(answer, { change });
    // The pressed button is about to go: keep the keyboard in the list, unless it went on to somewhere else.
    const at = document.activeElement;
    const inside = items.contains(at) || (wasInside && at === document.body);
    items.replaceChildren(...(made.length || !none ? made : [el(name.listTag ? "p" : "li", { class: "muted", text: none })]));
    if (inside) items.focus({ preventScroll: true });
    if (adder) adder.disabled = !canAdd();
  };
  const reload = async () => paint(await load());
  /** For a row's own button: do it, then show the list again. */
  const change = (run) => ({ currentTarget }) => {
    wasInside = items.contains(document.activeElement);
    return attempt(currentTarget, async () => {
      await run(currentTarget);
      await reload();
    }).finally(() => { wasInside = false; });
  };

  const top = el(asForm ? "form" : "div", { class: [name.form, "quick-form"].filter(Boolean).join(" ") }, fields, adder);
  if (asForm) onSubmit(top, send);
  const node = el(name.panelTag ?? "div", { class: name.panel }, intro, listFirst ? [items, top, status] : [top, status, items]);
  if (first === undefined) reload().catch((error) => { status.textContent = errorText(error, failed); });
  else paint(first);
  return { node, status, adder, reload };
}

let ids = 0;
/** An id no other field on the page has. */
export const uniqueId = (name) => {
  ids += 1;
  return `${name}-${ids}`;
};

const camelCase = (code) => String(code).replace(/_([a-z])/g, (_, next) => next.toUpperCase());
export const outcomeLabel = (outcome) => t(`modnotice.outcome.${camelCase(outcome)}`);
export const reasonLabel = (reason) => t(`modnotice.reason.${camelCase(reason)}`);
export const caseStatusLabel = (status) => t(`modnotice.status.${camelCase(status)}`);
