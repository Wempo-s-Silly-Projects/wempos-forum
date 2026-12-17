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

import { BOARD_BY_SLUG } from "./boards.js";
import { t } from "./i18n.js";

// Board hint (quiet boards, 12-17): almost every post lands in general
// chatter, while help, show & tell, game dev and ideas sit empty. When a new
// post in the home composer reads like it belongs on one of those boards, a
// quiet note under the board picker says so and offers a one-tap move. It
// never switches the board on its own, only shows while general is picked,
// and "keep it here" hides it for the rest of that composer's life.
// It's a plain word check on the text the member typed: nothing is stored,
// sent or run through AI. English words only; other languages simply never
// see a hint (a missed hint costs nothing, a wrong one is a nag).

export const BOARD_HINT_MIN_CHARS = 15;
// One friendly line per board ({board} is the board's real label).
export const BOARD_HINT_KEYS                                   = Object.freeze({
  help: "boardHint.help",
  showcase: "boardHint.showcase",
  "game-dev": "boardHint.gameDev",
  suggestions: "boardHint.suggestions",
});
const HINT_FROM = "general";

// First match wins, so the order matters: a forum idea that mentions a bug
// is still an idea, and "how do I fix my game" is a help ask.
export const BOARD_HINT_RULES                                                = Object.freeze([
  {
    board: "suggestions",
    pattern: /\b(feature request|(?:i have|small|quick) (?:an? )?(?:suggestion|idea)|suggestion for the (?:forum|site)|what if we added|(?:you|we|u) should add|(?:could|can) (?:you|we|u) add|please add|pls add|(?:it would|it'd|itd) be (?:cool|nice|great) if|idea for the (?:forum|site))\b/i,
  },
  {
    board: "help",
    pattern: /\b(bugs?|(?:got|getting|get|an) (?:an? )?error|error (?:message|code)|crash(?:es|ed|ing)?|(?:site|page|button|link|login|sign ?in|forum|app|upload|game) (?:is |seems |looks )?broken|(?:doesn't|doesnt|does not|won't|wont|isn't|isnt) work(?:ing)?|not working|how do i|how (?:can|do) (?:i|you)|can(?:'t|not|t) (?:figure|get|log ?in|sign ?in)|help me|need help)\b/i,
  },
  {
    board: "game-dev",
    pattern: /\b(devlog|dev log|wip|work in progress|my game|game ?jam|godot|(?:in|with) unity|unity (?:game|project|engine)|unreal engine|gamemaker|pico-8|level design|sprites?|playtest(?:ing)?)\b/i,
  },
  {
    board: "showcase",
    pattern: /\b(i (?:just )?(?:made|built|drew|finished|coded)(?! (?:an? |the |my )?(?:suggestion|mistake|typo|post|comment|reply|change|account|decision|choice))|check (?:it|this) out|look what i|my new (?:site|website|art|drawing|song|project))\b/i,
  },
]);

// suggestBoard(text) -> a board slug, or null when nothing fits well enough.
export function suggestBoard(text         )                {
  if (typeof text !== "string" || text.trim().length < BOARD_HINT_MIN_CHARS) return null;
  for (const rule of BOARD_HINT_RULES) if (rule.pattern.test(text)) return rule.board;
  return null;
}

const makeButton = (document          , className        , label        )                    => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  return button;
};

const offers = (select                   , board        )          =>
  Array.from(select.options ?? []).some((option) => option.value === board);

// createBoardHint(select, bodyField, document): the note element; the
// caller puts it right after the board picker.
export function createBoardHint(select                   , bodyField                     ,
  document          )                 {
  const note = document.createElement("div");
  note.className = "board-hint";
  note.setAttribute("role", "status");
  note.hidden = true;
  const text = document.createElement("span");
  text.className = "board-hint-text";
  const move = makeButton(document, "button button-quiet board-hint-move", t("boardHint.move"));
  const keep = makeButton(document, "button button-quiet board-hint-keep", t("boardHint.keep"));
  note.append(text, move, keep);

  let dismissed = false;
  let suggested                = null;
  let movedTo                = null;

  const paint = ()       => {
    const board = select.value === HINT_FROM ? suggestBoard(String(bodyField.value ?? "")) : null;
    suggested = !dismissed && board && offers(select, board) ? board : null;
    const label = (slug        )         => BOARD_BY_SLUG[slug]?.label ?? slug;
    note.hidden = !suggested && !movedTo;
    move.hidden = !suggested;
    keep.hidden = !suggested;
    text.textContent = suggested ? t(BOARD_HINT_KEYS[suggested] ?? "boardHint.help", { board: label(suggested) })
      : movedTo ? t("boardHint.moved", { board: label(movedTo) }) : "";
  };

  move.addEventListener("click", () => {
    if (!suggested) return;
    select.value = suggested;
    movedTo = suggested;
    // board-templates.js and anything else watching the picker hear it.
    select.dispatchEvent?.(new Event("change", { bubbles: true }));
    paint();
    bodyField.focus?.();
  });
  keep.addEventListener("click", () => {
    dismissed = true;
    paint();
    bodyField.focus?.();
  });
  bodyField.addEventListener("input", paint);
  select.addEventListener("change", () => {
    // A board picked by hand (not our move) clears the "moved" line.
    if (select.value !== movedTo) movedTo = null;
    paint();
  });
  paint();
  return note;
}

// Board blurb under the home composer's picker (quiet boards): what the
// picked board is for, in the board's own words, updated as the pick changes.
export function createBoardBlurb(select                   , document          )                       {
  const line = document.createElement("p");
  line.className = "muted board-picker-blurb";
  const paint = ()       => { line.textContent = BOARD_BY_SLUG[select.value]?.blurb ?? ""; };
  select.addEventListener("change", paint);
  paint();
  return line;
}
