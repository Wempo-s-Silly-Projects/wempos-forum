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

import { t } from "./i18n.js";

// Quiet-board ideas (quiet boards, 12-17): help, show & tell, game dev and
// ideas & suggestions have almost nothing in them, so a fresh board page can
// feel like a dead end. While a board is still quiet (fewer than
// QUIET_BOARD_MAX_POSTS posts on its first page), a small box under the list
// shows two example openers in the forum's own voice (rotating daily through
// the board's three, so it doesn't feel frozen), so starting a post
// there feels normal. Once the board has real discussions the box goes away
// on its own. Examples only: nothing is posted, stored or requested.

export const QUIET_BOARD_MAX_POSTS = 5;
export const QUIET_BOARD_SHOWN = 2;
const DAY_MS = 86_400_000;

// The openers shown on a given day: QUIET_BOARD_SHOWN of the board's keys,
// starting at a different one each day.
export function pickQuietBoardIdeas(keys                   , day        )           {
  if (!keys.length) return [];
  const start = ((Math.trunc(day) % keys.length) + keys.length) % keys.length;
  return Array.from({ length: Math.min(QUIET_BOARD_SHOWN, keys.length) }, (_, i) => keys[(start + i) % keys.length]          );
}
export const QUIET_BOARD_IDEAS                                              = Object.freeze({
  showcase: ["quietBoard.showcase1", "quietBoard.showcase2", "quietBoard.showcase3"],
  suggestions: ["quietBoard.suggestions1", "quietBoard.suggestions2", "quietBoard.suggestions3"],
  "game-dev": ["quietBoard.gameDev1", "quietBoard.gameDev2", "quietBoard.gameDev3"],
  help: ["quietBoard.help1", "quietBoard.help2", "quietBoard.help3"],
});

export const isQuietBoard = (board        , postCount        )          =>
  Object.hasOwn(QUIET_BOARD_IDEAS, board) && postCount < QUIET_BOARD_MAX_POSTS;

// createQuietBoardIdeas(document, board, postCount) -> the box, or null when
// the board isn't one of the quiet ones or already has discussions.
export function createQuietBoardIdeas(document          , board        , postCount        , day         = Math.floor(Date.now() / DAY_MS))                     {
  if (!isQuietBoard(board, postCount)) return null;
  const box = document.createElement("aside");
  box.className = "quiet-board-ideas";
  const heading = document.createElement("p");
  heading.className = "quiet-board-ideas-title";
  heading.textContent = t("quietBoard.title");
  const list = document.createElement("ul");
  for (const key of pickQuietBoardIdeas(QUIET_BOARD_IDEAS[board] ?? [], day)) {
    const item = document.createElement("li");
    item.textContent = t(key);
    list.append(item);
  }
  box.append(heading, list);
  return box;
}
