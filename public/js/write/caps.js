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

// A post that's nearly all capitals reads like shouting. A quiet note says so
// and offers to lower them. Nothing changes unless you press the button.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { setText } from "./field.js";

const LETTERS = 12;
const SHARE = 0.7;
// Links, `code` and @names stay the way they were typed. Splitting on this
// puts them at the odd places.
const KEPT = /(https?:\/\/\S+|`[^`\n]*`|@[\w-]+)/gi;
const LONE_I = /(?<![\p{L}\p{N}_])i(?![\p{L}\p{N}_])/gu;

// Chinese, Arabic and many more have no capitals at all.
const hasCase = (letter) => letter.toLowerCase() !== letter.toUpperCase();

export function isShouting(text) {
  const letters = [...text.split(KEPT).filter((_, index) => index % 2 === 0).join(" ")].filter(hasCase);
  return letters.length >= LETTERS && letters.filter((letter) => letter === letter.toUpperCase()).length / letters.length >= SHARE;
}

/** "HI THERE. I AM HERE" -> "Hi there. I am here" */
export function sentenceCase(text) {
  let starting = true;
  const lower = (part) => [...part.toLowerCase()].map((letter) => {
    const first = starting && hasCase(letter);
    if (/[.!?\n]/.test(letter)) starting = true;
    else if (/\S/.test(letter)) starting = false;
    return first ? letter.toUpperCase() : letter;
  }).join("").replace(LONE_I, "I");
  return text.split(KEPT).map((part, index) => {
    if (index % 2 === 0) return lower(part);
    starting = false;
    return part;
  }).join("");
}

export function capsNote(field) {
  // What it said before we lowered it, until the next key press.
  let before = null;
  let ours = false;
  const text = el("span", { class: "caps-guard-text" });
  const button = (name, picture, click) => el("button", { type: "button", class: `button button-quiet caps-guard-${name}`, icon: picture, text: t(`capsGuard.${name}`), on: { click } });

  function change(value, undoTo) {
    ours = true;
    setText(field, value);
    ours = false;
    before = undoTo;
    paint();
    field.focus();
  }
  const fix = button("fix", "type", () => change(sentenceCase(field.value), field.value));
  const undo = button("undo", "undo-2", () => change(before, null));
  const note = el("div", { class: "caps-guard", role: "status", hidden: true }, text, fix, undo);

  function paint() {
    const lowered = before !== null;
    const loud = !lowered && isShouting(field.value);
    note.hidden = !lowered && !loud;
    fix.hidden = !loud;
    undo.hidden = !lowered;
    text.textContent = lowered ? t("capsGuard.lowered") : loud ? t("capsGuard.notice") : "";
  }
  field.addEventListener("input", () => {
    if (ours) return;
    before = null;
    paint();
  });
  paint();
  return note;
}
