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

// While you write a post: what the picked board is for, and a hint when the
// text sounds like it belongs on another one.
import { BOARD_SLUGS, boardBlurb, boardLabel } from "../core/boards.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

const LEAST_CHARS = 15;
// Only a post for this board gets a hint: everybody else picked one.
const FROM = "general";

// The first one that fits wins. English only, like most posts.
const SOUNDS_LIKE = [
  ["suggestions", "boardHint.suggestions", /\b(feature request|(?:i have|small|quick) (?:an? )?(?:suggestion|idea)|suggestion for the (?:forum|site)|what if we added|(?:you|we|u) should add|(?:could|can) (?:you|we|u) add|please add|pls add|(?:it would|it'd|itd) be (?:cool|nice|great) if|idea for the (?:forum|site))\b/i],
  ["help", "boardHint.help", /\b(bugs?|(?:got|getting|get|an) (?:an? )?error|error (?:message|code)|crash(?:es|ed|ing)?|(?:site|page|button|link|login|sign ?in|forum|app|upload|game) (?:is |seems |looks )?broken|(?:doesn't|doesnt|does not|won't|wont|isn't|isnt) work(?:ing)?|not working|how do i|how (?:can|do) (?:i|you)|can(?:'t|not|t) (?:figure|get|log ?in|sign ?in)|help me|need help)\b/i],
  ["game-dev", "boardHint.gameDev", /\b(devlog|dev log|wip|work in progress|my game|game ?jam|godot|(?:in|with) unity|unity (?:game|project|engine)|unreal engine|gamemaker|pico-8|level design|sprites?|playtest(?:ing)?)\b/i],
  ["showcase", "boardHint.showcase", /\b(i (?:just )?(?:made|built|drew|finished|coded)(?! (?:an? |the |my )?(?:suggestion|mistake|typo|post|comment|reply|change|account|decision|choice))|check (?:it|this) out|look what i|my new (?:site|website|art|drawing|song|project))\b/i],
];

/** [board, text key] for what this sounds like, or null. */
export function betterBoard(text) {
  if (String(text ?? "").trim().length < LEAST_CHARS) return null;
  return SOUNDS_LIKE.find(([, , shape]) => shape.test(text))?.slice(0, 2) ?? null;
}

/** Adds the board's description and the hint under the board picker. */
export function boardHint(select, area) {
  const blurb = el("p", { class: "muted board-picker-blurb" });
  const text = el("span", { class: "board-hint-text" });
  const button = (name, picture, click) => el("button", { type: "button", class: `button button-quiet board-hint-${name}`, icon: picture, on: { click }, text: t(`boardHint.${name}`) });
  let better = null;
  let movedTo = null;
  let ignored = false;
  const move = button("move", "arrow-right", () => {
    movedTo = better;
    select.value = better;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    area.focus();
  });
  const keep = button("keep", "check", () => {
    ignored = true;
    paint();
    area.focus();
  });
  const note = el("div", { class: "board-hint", role: "status" }, text, move, keep);
  function paint() {
    blurb.textContent = BOARD_SLUGS.includes(select.value) ? boardBlurb(select.value) : "";
    if (select.value !== movedTo) movedTo = null;
    const [board, key] = (select.value === FROM && !ignored && betterBoard(area.value)) || [];
    better = [...select.options].some(({ value }) => value === board) ? board : null;
    note.hidden = !better && !movedTo;
    move.hidden = keep.hidden = !better;
    if (better) text.textContent = t(key, { board: boardLabel(better) });
    else text.textContent = movedTo ? t("boardHint.moved", { board: boardLabel(movedTo) }) : "";
  }
  area.addEventListener("input", paint);
  select.addEventListener("change", paint);
  select.closest(".form-field").after(blurb, note);
  paint();
}
