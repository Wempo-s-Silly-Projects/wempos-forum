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

import { api, fieldOf } from "./api.ts";
import { BOARDS, boardLabel } from "./boards.ts";
import { currentLocale, t } from "./i18n.ts";

// Move a post to another board (quiet boards, 12-17; api/move-board.ts).
// Staff get a small "move to another board" disclosure on root posts: a
// picker of the member boards (never the current one, never the admin-only
// ones) and a Move button. Only the board changes: replies, reactions,
// attachments and notifications all stay with the post. The author gets a
// friendly bell, and the desk's "board moves" page lists who moved what,
// from where to where, and when.

export const MOVE_BOARD_PATH = "/api/admin/move-board";
export const MOVE_BOARD_LABEL_PREFIX = "move:board:";

type Request = <T = unknown>(path: string, options?: { method?: string; body?: unknown }) => Promise<T>;
interface MovablePost { readonly id: unknown; readonly board?: unknown; readonly parent?: unknown }

// The boards a member's post may move to from `current`.
export const moveTargets = (current: string): string[] =>
  BOARDS.filter((board) => !board.staffOnly && board.slug !== current).map((board) => board.slug);

// "move:board:help" -> "help"; anything else -> null.
export function moveBoardFromLabel(label: unknown): string | null {
  if (typeof label !== "string" || !label.startsWith(MOVE_BOARD_LABEL_PREFIX)) return null;
  const slug = label.slice(MOVE_BOARD_LABEL_PREFIX.length);
  return BOARDS.some((board) => board.slug === slug) ? slug : null;
}

const messageOf = (error: unknown): string => (error instanceof Error && error.message) || t("common.unknownError");

// Laid out like the slow-mode form (label, select, quiet button) so it sits in
// the staff panel as one more staff row instead of a one-off disclosure.
export function createMoveBoardControl(document: Document, post: MovablePost, request: Request = api): HTMLFormElement | null {
  const postId = Number(post.id);
  if (post.parent || !Number.isSafeInteger(postId) || postId < 1) return null;
  const current = typeof post.board === "string" && post.board ? post.board : "general";
  const form = document.createElement("form");
  form.className = "move-board-form";
  const select = document.createElement("select");
  select.id = `move-board-${postId}`;
  select.className = "move-board-select";
  for (const slug of moveTargets(current)) {
    const option = document.createElement("option");
    option.value = slug;
    option.textContent = boardLabel(slug);
    select.append(option);
  }
  const label = document.createElement("label");
  label.setAttribute("for", select.id);
  label.textContent = t("moveBoard.summary");
  const go = document.createElement("button");
  go.type = "button";
  go.className = "button button-quiet move-board-go";
  go.textContent = t("boardHint.move");
  const status = document.createElement("p");
  status.className = "muted move-board-status";
  status.setAttribute("role", "status");
  form.addEventListener("submit", (event: Event) => event.preventDefault());
  go.addEventListener("click", () => {
    const board = select.value;
    if (!board) return;
    go.disabled = true;
    request(MOVE_BOARD_PATH, { method: "POST", body: { postId, board } })
      .then(() => { status.textContent = t("boardHint.moved", { board: boardLabel(board) }); })
      .catch((error: unknown) => { status.textContent = messageOf(error); go.disabled = false; });
  });
  form.append(label, select, go, status);
  return form;
}

export interface BoardMoveView { postId: number; from: string; to: string; actor: string; at: number }

export function readBoardMoves(data: unknown): BoardMoveView[] {
  const list = fieldOf(data, "moves");
  return (Array.isArray(list) ? list : []).flatMap((row: unknown): BoardMoveView[] => {
    const postId = Number(fieldOf(row, "postId"));
    const from = String(fieldOf(row, "from") ?? "");
    const to = String(fieldOf(row, "to") ?? "");
    if (!Number.isSafeInteger(postId) || postId < 1 || !to) return [];
    const actor = fieldOf(row, "actor");
    return [{ postId, from, to, actor: typeof actor === "string" && actor ? actor : "?", at: Number(fieldOf(row, "at")) || 0 }];
  });
}

export interface BoardStatView { board: string; newPosts: number; authors: number; replies: number; baseline: number }

/** The scoreboard rows: new public posts per board since the Dec 17 baseline, and that day's totals. */
export function readBoardStats(data: unknown): BoardStatView[] {
  const list = fieldOf(data, "boards");
  return (Array.isArray(list) ? list : []).flatMap((row: unknown): BoardStatView[] => {
    const board = fieldOf(row, "board");
    if (typeof board !== "string" || !BOARDS.some((known) => known.slug === board)) return [];
    return [{
      board, newPosts: Number(fieldOf(row, "newPosts")) || 0, authors: Number(fieldOf(row, "authors")) || 0,
      replies: Number(fieldOf(row, "replies")) || 0, baseline: Number(fieldOf(row, "baseline")) || 0,
    }];
  });
}

function createBoardStats(data: unknown, document: Document): HTMLElement | null {
  const rows = readBoardStats(data);
  const since = Number(fieldOf(data, "since"));
  if (!rows.length || !Number.isFinite(since) || since <= 0) return null;
  const date = new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium" }).format(new Date(since * 1000));
  const table = document.createElement("table");
  table.className = "board-stats";
  const caption = document.createElement("caption");
  caption.textContent = t("quietStats.title", { date });
  const head = document.createElement("tr");
  for (const label of [t("nav.boards"), t("quietStats.new"), t("feed.peopleTitle"), t("render.replies"), t("quietStats.before", { date })]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    head.append(cell);
  }
  const body = document.createElement("tbody");
  const number = new Intl.NumberFormat(currentLocale());
  for (const row of rows) {
    const line = document.createElement("tr");
    const name = document.createElement("th");
    name.scope = "row";
    name.textContent = boardLabel(row.board);
    line.append(name);
    for (const value of [row.newPosts, row.authors, row.replies, row.baseline]) {
      const cell = document.createElement("td");
      cell.textContent = number.format(value);
      line.append(cell);
    }
    body.append(line);
  }
  const thead = document.createElement("thead");
  thead.append(head);
  table.append(caption, thead, body);
  return table;
}

/** Desk page: the quiet-boards scoreboard, then the latest board moves, newest first (who, which post, from, to, when). */
export function createBoardMovesPanel(data: unknown, document: Document): HTMLElement {
  const moves = readBoardMoves(data);
  const box = document.createElement("div");
  box.className = "board-moves";
  const stats = createBoardStats(data, document);
  if (stats) box.append(stats);
  if (!moves.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = t("moveBoard.logEmpty");
    box.append(empty);
    return box;
  }
  const list = document.createElement("ul");
  const when = new Intl.DateTimeFormat(currentLocale(), { dateStyle: "medium", timeStyle: "short" });
  for (const move of moves) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = "/posts/" + move.postId;
    link.setAttribute("data-app-link", "");
    link.textContent = t("moveBoard.logLine", {
      who: move.actor, from: boardLabel(move.from), to: boardLabel(move.to), at: when.format(new Date(move.at * 1000)),
    });
    item.append(link);
    list.append(item);
  }
  box.append(list);
  return box;
}
