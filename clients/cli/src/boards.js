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

// The boards: their names, what they're for, and which one a text sounds like.
// The texts are the website's (tests/pages.test.js compares them).
const board = (key, label, blurb) => Object.freeze({ key, label, blurb });

export const BOARDS = Object.freeze({
  general: board("general", "general chatter", "everyday chatter. talk about whatever's on your mind :3"),
  "game-dev": board("gameDev", "game dev stuff", "devlogs, works in progress and hangout builds. come see what everyone's cooking!"),
  showcase: board("showcase", "show & tell", "made something cool? show it off! games, art, sites, anything goes."),
  help: board("help", "help & bugs", "something broke or you're stuck? ask here and we'll figure it out!"),
  suggestions: board("suggestions", "ideas & suggestions", "got an idea for the forum? drop it here! sorted by likes, and admins mark them resolved or declined."),
  updates: board("updates", "forum news", "what's new on the forum, straight from the admins. everyone can reply, only admins can post."),
  polls: board("polls", "polls", "vote on stuff and help decide what changes on the forum!"),
  // Vertexia's keep their own names in every language.
  "vertexia-general": board(null, "Vertexia General", "anything about Vertexia, the building game. questions, news, ideas, all of it!"),
  "vertexia-off-topic": board(null, "Vertexia: Off-Topic", "for Vertexia people, about anything that isn't Vertexia."),
  "vertexia-showcases": board(null, "Vertexia: Showcases", "show off your Vertexia games, items, clans, themes and whatever else you made!"),
  "vertexia-trading": board(null, "Vertexia: Trading talk", "trade requests and anything else about trading in Vertexia."),
});

/** [label, blurb] in the language of `words`. */
export function aboutBoard(slug, words) {
  const { key, label, blurb } = BOARDS[slug];
  if (!key) return [label, blurb];
  return [words.say(`boards.${key}Label`, label), words.say(`boards.${key}Blurb`, blurb)];
}

const LEAST_CHARS = 15;
// The first one that fits wins, like on the website (public/js/read/board-hint.js).
const SOUNDS_LIKE = [
  ["suggestions", /\b(feature request|(?:i have|small|quick) (?:an? )?(?:suggestion|idea)|suggestion for the (?:forum|site)|what if we added|(?:you|we|u) should add|(?:could|can) (?:you|we|u) add|please add|pls add|(?:it would|it'd|itd) be (?:cool|nice|great) if|idea for the (?:forum|site))\b/i],
  ["help", /\b(bugs?|(?:got|getting|get|an) (?:an? )?error|error (?:message|code)|crash(?:es|ed|ing)?|(?:site|page|button|link|login|sign ?in|forum|app|upload|game) (?:is |seems |looks )?broken|(?:doesn't|doesnt|does not|won't|wont|isn't|isnt) work(?:ing)?|not working|how do i|how (?:can|do) (?:i|you)|can(?:'t|not|t) (?:figure|get|log ?in|sign ?in)|help me|need help)\b/i],
  ["game-dev", /\b(devlog|dev log|wip|work in progress|my game|game ?jam|godot|(?:in|with) unity|unity (?:game|project|engine)|unreal engine|gamemaker|pico-8|level design|sprites?|playtest(?:ing)?)\b/i],
  ["showcase", /\b(i (?:just )?(?:made|built|drew|finished|coded)(?! (?:an? |the |my )?(?:suggestion|mistake|typo|post|comment|reply|change|account|decision|choice))|check (?:it|this) out|look what i|my new (?:site|website|art|drawing|song|project))\b/i],
];
const HINTS = Object.freeze({
  suggestions: ["suggestions", "got an idea? try {board}?"],
  help: ["help", "sounds like a question! try {board}?"],
  "game-dev": ["gameDev", "working on a game? try {board}?"],
  showcase: ["showcase", "showing off something? try {board}?"],
});

/** The board this sounds like it belongs on, or null. */
export function betterBoard(text) {
  if (String(text ?? "").trim().length < LEAST_CHARS) return null;
  return SOUNDS_LIKE.find(([, shape]) => shape.test(text))?.[0] ?? null;
}

export const boardHint = (slug, words) => words.say(`boardHint.${HINTS[slug][0]}`, HINTS[slug][1], { board: aboutBoard(slug, words)[0] });
