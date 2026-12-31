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

// The boards, in the reader's language.
import { BOARDS } from "../shared/boards.js";
import { t } from "./i18n.js";
import { isStaff } from "./state.js";

// The order they're listed in everywhere, and the start of their text keys.
// The boards of a category come after them and bring their own words.
const KEYS = Object.freeze({
  general: "general", "game-dev": "gameDev", showcase: "showcase", help: "help", suggestions: "suggestions", updates: "updates", polls: "polls",
});

const categoryOf = (slug) => (Object.hasOwn(BOARDS, slug) ? BOARDS[slug].category : undefined);
/** The boards that stand on their own, without a category. */
export const MAIN_BOARDS = Object.freeze(Object.keys(KEYS));
/** [category, its boards] */
export const BOARD_CATEGORIES = Object.freeze(Object.entries(Object.groupBy(Object.keys(BOARDS).filter(categoryOf), categoryOf)));
export const BOARD_SLUGS = Object.freeze([...MAIN_BOARDS, ...BOARD_CATEGORIES.flatMap(([, slugs]) => slugs)]);

export const boardLabel = (slug) => (categoryOf(slug) ? BOARDS[slug].label : t(`boards.${Object.hasOwn(KEYS, slug) ? KEYS[slug] : "general"}Label`));
/** Its name where the category is already written above it. */
export const boardName = (slug) => (categoryOf(slug) ? BOARDS[slug].name : boardLabel(slug));
const ICONS = Object.freeze({
  general: "chat", "game-dev": "puzzle", showcase: "palette", help: "circle-help", suggestions: "lightbulb", updates: "megaphone", polls: "poll",
  "vertexia-general": "puzzle", "vertexia-off-topic": "chat", "vertexia-showcases": "palette", "vertexia-trading": "tag",
});
export const boardIcon = (slug) => ICONS[slug] ?? "hash";
export const boardBlurb = (slug) => (categoryOf(slug) ? BOARDS[slug].blurb : t(`boards.${KEYS[slug]}Blurb`));
/** The boards this member may start a post in. */
export const boardChoices = (user) => BOARD_SLUGS.filter((slug) => !BOARDS[slug].staffOnly || isStaff(user))
  .map((slug) => ({ value: slug, label: boardLabel(slug) }));
