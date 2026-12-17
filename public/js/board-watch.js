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

// Watch or mute whole boards (Discourse-parity A18, module
// category-notification-levels; api/board-watch.ts): a small "notify me
// about this board" picker under a board's blurb, for signed-in members.
// All text goes in with textContent.
import { api, fieldOf,                 } from "./api.js";
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const BOARD_WATCH_MODULE = "category-notification-levels";
export const BOARD_WATCH_LABEL_PREFIX = "boardwatch:";
export const BOARD_WATCH_CHOICES = Object.freeze(["normal", "first", "watch", "mute"]);
const ROUTE = "/api/board-watch";

                                                                                    

export const boardWatchOn = (doc           = globalThis.document)          => siteModuleOptedIn(BOARD_WATCH_MODULE, doc);

/** The board a "boardwatch:<board>" notification label names, or null. */
export function boardFromLabel(label        )                {
  if (!label.startsWith(BOARD_WATCH_LABEL_PREFIX)) return null;
  const board = label.slice(BOARD_WATCH_LABEL_PREFIX.length);
  return /^[a-z-]{1,40}$/.test(board) ? board : null;
}

/** The stored level for a board in a GET /api/board-watch answer. */
export function levelFor(data         , board        )         {
  const level = fieldOf(fieldOf(data, "levels"), board);
  return typeof level === "string" && BOARD_WATCH_CHOICES.includes(level) ? level : "normal";
}

const CHOICE_KEYS                                   = Object.freeze({
  normal: "boardWatch.normal", first: "boardWatch.first", watch: "boardWatch.watch", mute: "boardWatch.mute",
});

// The picker, filled in once the member's levels load. Null when the module
// is off or nobody is signed in.
export function createBoardWatchPicker(
  doc          , board        , signedIn         , { request = api }                             = {},
)                     {
  if (!boardWatchOn(doc) || !signedIn) return null;
  const wrap = doc.createElement("p");
  wrap.className = "board-watch";
  const label = doc.createElement("label");
  label.className = "board-watch-label";
  label.textContent = t("boardWatch.label") + " ";
  const select = doc.createElement("select");
  select.className = "board-watch-select";
  select.disabled = true;
  for (const value of BOARD_WATCH_CHOICES) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = t(CHOICE_KEYS[value] ?? "boardWatch.normal");
    select.append(option);
  }
  label.append(select);
  const status = doc.createElement("span");
  status.className = "board-watch-status";
  status.setAttribute("role", "status");
  wrap.append(label, status);
  let current = "normal";
  request(ROUTE).then((data) => {
    current = levelFor(data, board);
    select.value = current;
    select.disabled = false;
  }).catch(() => {
    status.textContent = t("boardWatch.failed");
  });
  select.addEventListener("change", () => {
    const level = select.value;
    select.disabled = true;
    request(ROUTE, { method: "PUT", body: { board, level } }).then(() => {
      current = level;
      status.textContent = t("boardWatch.saved");
    }).catch(() => {
      select.value = current;
      status.textContent = t("boardWatch.failed");
    }).finally(() => {
      select.disabled = false;
    });
  });
  return wrap;
}
