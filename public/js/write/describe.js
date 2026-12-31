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

// What's in a picture, in words, for members who can't see it. Every picture
// you add gets a row with a box for that. A draft from the writer's own device
// can go in the box too, but only while it's empty, and the writer always has
// the last word.
import { el } from "../core/dom.js";
import { textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";

/** The server stops at the same number (api/picture-descriptions.js). */
export const MAX_DESCRIPTION = 1000;

// form -> Map of a File or a GIF's id -> { area, node, draft, agreed, repaint }
const rows = new WeakMap();
const rowsOf = (form) => rows.get(form) ?? rows.set(form, new Map()).get(form);
let count = 0;

const words = ({ area }) => area.value.trim();

/** Where the words came from: null (typed), "kept", "agreed" or "changed". */
export function answerTo({ draft, agreed, text }) {
  if (!draft || !text) return null;
  if (text !== draft) return "changed";
  return agreed ? "agreed" : "kept";
}

function draftNote(row) {
  const agree = el("button", {
    type: "button", class: "button button-quiet", icon: "check", text: t("pictureWords.agree"),
    on: { click() { row.agreed = true; row.repaint(); row.area.focus(); } },
  });
  const note = el("p", { class: "picture-words-draft", hidden: true }, el("span", { text: t("pictureWords.draftNote") }), agree);
  row.repaint = () => { note.hidden = answerTo({ ...row, text: words(row) }) !== "kept"; };
  row.area.addEventListener("input", row.repaint);
  return note;
}

/** The box for one picture. The same picture gets the same box back, with the words still in it. */
export function descriptionBox(form, key) {
  const known = rowsOf(form).get(key);
  if (known) return known.node;
  count += 1;
  const field = textareaField({
    id: `picture-words-${count}`, name: null, label: t("pictureWords.label"), description: t("pictureWords.help"), rows: 2, maxlength: MAX_DESCRIPTION, counter: true,
  });
  field.classList.add("picture-words");
  const row = { area: field.querySelector("textarea"), node: field, draft: null, agreed: false };
  field.append(draftNote(row));
  rowsOf(form).set(key, row);
  return field;
}

/** Puts a computer's words in the box. False when the writer was there first. */
export function offerDraft(form, key, text) {
  const row = rowsOf(form).get(key);
  const draft = String(text ?? "").trim().slice(0, MAX_DESCRIPTION);
  if (!row || !draft || words(row)) return false;
  Object.assign(row, { draft, agreed: false });
  row.area.value = draft;
  // Counters listen to this.
  row.area.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}

/** Forgets the ones that were taken off. */
export function forgetOthers(form, keys) {
  for (const key of rowsOf(form).keys()) if (!keys.includes(key)) rowsOf(form).delete(key);
}

/** What travels with the post: a place for each picture, files first and then GIFs. Nothing when nobody wrote anything. */
export function describedAs(form, { files, gifs }) {
  const all = [...files, ...gifs].map((key) => {
    const row = rowsOf(form).get(key);
    const text = row ? words(row) : "";
    return { text: text || null, answer: row ? answerTo({ ...row, text }) : null };
  });
  if (!all.some(({ text }) => text)) return {};
  return { descriptions: all.map(({ text }) => text), descriptionDrafts: all.map(({ answer }) => answer) };
}
