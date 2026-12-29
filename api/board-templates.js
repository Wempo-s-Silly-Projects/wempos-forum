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

// Board templates (module topic-templates): a starting text for new posts on
// a board. The composer puts it in an empty box and the member edits it from
// there; nothing remembers which template a post came from.
//
//   GET    /api/board-templates                 { templates: { board: text } }
//   GET    /api/admin/board-templates           { templates, boards, max }
//   PUT    /api/admin/board-templates?board=    { template }   blank removes it
//   DELETE /api/admin/board-templates?board=
//
// Each is a site_settings row, "board_template.<board>", holding the text.
import { requireSignedInRead, requireStaff } from "./core/auth.js";
import { BOARDS, boardNamed, isStaffOnlyBoard } from "./core/boards.js";
import { db, rows, saveSettingRow } from "./core/db.js";
import { HttpError, fail, json, readJson } from "./core/http.js";
import { isStaffViewer } from "./core/roles.js";
import { cleanComposerText } from "./core/text.js";
import { startStaffWrite } from "./core/writers.js";

const PREFIX = "board_template.";
const MAX_CHARS = 5000;

async function readTemplates(env, mayUse = () => true) {
  const boards = Object.keys(BOARDS).filter(mayUse);
  const stored = await rows(db(env).prepare("SELECT key, value FROM site_settings WHERE key IN (SELECT value FROM json_each(?)) ORDER BY key")
    .bind(JSON.stringify(boards.map((board) => PREFIX + board))));
  return Object.fromEntries(stored.map(({ key, value }) => [key.slice(PREFIX.length), cleanComposerText(value)]).filter(([, text]) => text));
}

// Members only hear about boards they can start posts on.
async function listForWriting(request, env) {
  const { user } = await requireSignedInRead(request, env);
  return json({ templates: await readTemplates(env, isStaffViewer(user) ? undefined : (board) => !isStaffOnlyBoard(board)) });
}

async function listForStaff(request, env) {
  await requireStaff(request, env, false);
  return json({ templates: await readTemplates(env), boards: Object.keys(BOARDS), max: MAX_CHARS });
}

async function startChange(request, env, url) {
  await startStaffWrite(request, env, "board-templates:");
  const board = url.searchParams.get("board");
  if (!boardNamed(board)) throw new HttpError(400, "pick one of the boards.");
  return board;
}

async function drop(env, board) {
  await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PREFIX + board).run();
  return json({ ok: true, board, template: "" });
}

async function save(request, env, url) {
  const board = await startChange(request, env, url);
  const template = cleanComposerText((await readJson(request)).template);
  if (template.length > MAX_CHARS) throw new HttpError(400, `that's too long (${MAX_CHARS} characters max).`);
  if (!template) return drop(env, board);
  await saveSettingRow(db(env), PREFIX + board, template).run();
  return json({ ok: true, board, template });
}

const ROUTES = Object.freeze({
  "/api/board-templates": { GET: listForWriting },
  "/api/admin/board-templates": { GET: listForStaff, PUT: save, DELETE: async (request, env, url) => drop(env, await startChange(request, env, url)) },
});

export function handleBoardTemplateRoutes(request, env, url, path, method) {
  if (!Object.hasOwn(ROUTES, path)) return null;
  return (ROUTES[path][method] ?? fail(405, "method_not_supported"))(request, env, url);
}
