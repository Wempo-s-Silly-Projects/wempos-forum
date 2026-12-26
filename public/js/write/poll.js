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

// A poll on a new post. The window is in index.html; the poll goes out right
// after the post does.
import { el, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { attach } from "./pictures.js";

const SLOTS = [1, 2, 3, 4];
const FEWEST = 2;

const dialog = () => document.querySelector("#poll-dialog");
const field = (name) => dialog().querySelector(`#poll-${name}`);
const typed = (name) => field(name).value.trim();
const typedOptions = () => SLOTS.map((slot) => typed(`option-${slot}`));

let target = null;

/** Which of these say the same thing (capitals don't count): their places. */
export function repeated(options) {
  const said = options.map((option) => option.trim().toLowerCase());
  return said.flatMap((option, index) => (option && said.indexOf(option) !== said.lastIndexOf(option) ? [index] : []));
}

function preview(question, options) {
  const title = el("p", { class: "poll-preview-title", text: t("composer.pollPreview") });
  if (!question && !options.length) return el("div", { class: "poll-preview" }, title, el("p", { class: "poll-preview-empty muted", text: t("composer.pollPreviewEmpty") }));
  return el("div", { class: "poll-preview" }, title, el("p", { class: "poll-preview-question", text: question }),
    el("ul", { class: "poll-preview-options" }, options.map((option) => el("li", { class: "poll-preview-option", text: option }))));
}

function paint() {
  const options = typedOptions();
  const twice = repeated(options);
  for (const [index, slot] of SLOTS.entries()) {
    if (twice.includes(index)) field(`option-${slot}`).setAttribute("aria-invalid", "true");
    else field(`option-${slot}`).removeAttribute("aria-invalid");
  }
  dialog().querySelector(".poll-duplicate").hidden = twice.length === 0;
  dialog().querySelector(".poll-preview-slot").replaceChildren(preview(typed("question"), options.filter(Boolean)));
}

function open({ form }) {
  target = form;
  if (!dialog().querySelector(".poll-preview-slot")) {
    field("options-note").after(el("p", { class: "poll-duplicate", role: "alert", hidden: true, text: t("composer.pollDuplicate") }), el("div", { class: "poll-preview-slot" }));
    dialog().addEventListener("input", paint);
  }
  paint();
  dialog().showModal();
}

function add(form) {
  if (!target?.isConnected) {
    dialog().close();
    setMessage(t("composer.pollComposerGone"), true);
    return;
  }
  const [question, options, closing] = [typed("question"), typedOptions().filter(Boolean), field("closes").value];
  if (!question || options.length < FEWEST) throw new Error(t("composer.pollInvalid"));
  if (repeated(options).length) throw new Error(t("composer.pollDuplicate"));
  attach(target, { poll: { question, options, ...(closing ? { closesIn: Number(closing) } : {}) } });
  target = null;
  // It's on the post now. One you cancel keeps its words for next time.
  form.reset();
  dialog().close();
  setMessage(t("composer.pollAttached"));
}

export const ACTIONS = { "open-poll-dialog": open, "cancel-poll-dialog": () => dialog().close() };
export const FORMS = { "poll-dialog": add };
