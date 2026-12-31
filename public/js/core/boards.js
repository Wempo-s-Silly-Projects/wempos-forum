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
const KEYS = Object.freeze({
  general: "general", "game-dev": "gameDev", showcase: "showcase", help: "help", suggestions: "suggestions", updates: "updates", polls: "polls",
});

export const BOARD_SLUGS = Object.freeze(Object.keys(KEYS));
export const boardLabel = (slug) => t(`boards.${Object.hasOwn(KEYS, slug) ? KEYS[slug] : "general"}Label`);
const ICONS = Object.freeze({
  general: "chat", "game-dev": "puzzle", showcase: "palette", help: "circle-help", suggestions: "lightbulb", updates: "megaphone", polls: "poll",
});
export const boardIcon = (slug) => ICONS[slug] ?? "hash";
export const boardBlurb = (slug) => t(`boards.${KEYS[slug]}Blurb`);
/** The boards this member may start a post in. */
export const boardChoices = (user) => BOARD_SLUGS.filter((slug) => !BOARDS[slug].staffOnly || isStaff(user))
  .map((slug) => ({ value: slug, label: boardLabel(slug) }));
