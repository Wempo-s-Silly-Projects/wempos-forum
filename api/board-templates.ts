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

// Post templates (Discourse-parity A12; Discourse's per-category "topic
// template"), rebuilt for this forum (no Discourse code). An admin can give
// any board a starting text; the new-post composer puts it into an empty
// body when that board is picked (public/js/board-templates.js). Boards are
// a fixed list in code (api/boards.ts), so each template is one row,
// "board_template.<board>" in site_settings holding the plain text (like
// canned replies, no table). Text only: it goes into the composer as
// Markdown the member then edits, and is never rendered as HTML here. A
// submitted post keeps no link to the template it started from.
// Off by default (the "topic-templates" module).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { BOARD_VALUES, isStaffOnlyBoard } from "./boards.ts";
import { cleanBody } from "./canned-replies.ts";

export const BOARD_TEMPLATES_MODULE = "topic-templates";
export const BOARD_TEMPLATE_PREFIX = "board_template.";
export const MAX_BOARD_TEMPLATE = 5000;
const LIST_PATH = "/api/board-templates";
const ADMIN_PATH = "/api/admin/board-templates";
const NO_STORE = { "Cache-Control": "no-store" };

type TemplateRow = { key: string; value: string };
export type BoardTemplates = Record<string, string>;

// cleanTemplate(raw) -> the stored text, or "" when only whitespace is left
// (an empty template means "no template").
export function cleanTemplate(raw: unknown): string {
  return cleanBody(raw);
}

export async function listBoardTemplates(env: Env): Promise<BoardTemplates> {
  const { results = [] } = await forumDb(env).prepare(
    "SELECT key, value FROM site_settings WHERE substr(key, 1, ?) = ? LIMIT ?",
  ).bind(BOARD_TEMPLATE_PREFIX.length, BOARD_TEMPLATE_PREFIX, BOARD_VALUES.length).all<TemplateRow>();
  const templates: BoardTemplates = {};
  for (const row of results) {
    const board = String(row.key).slice(BOARD_TEMPLATE_PREFIX.length);
    const text = cleanTemplate(row.value);
    if (BOARD_VALUES.includes(board) && text) templates[board] = text;
  }
  return templates;
}

function boardFrom(url: URL): string {
  const board = String(url.searchParams.get("board") ?? "");
  if (!BOARD_VALUES.includes(board)) throw new HttpError(400, "pick one of the boards.");
  return board;
}

async function staffWrite(request: Request, env: Env): Promise<void> {
  const session = await requireStaff(request, env);
  if (!session.user) throw new HttpError(401, ERROR_CODES.sign_in_required);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "board-templates:" + session.user.id);
}

async function saveTemplate(request: Request, env: Env, url: URL): Promise<Response> {
  await staffWrite(request, env);
  const board = boardFrom(url);
  const body = (await readJson(request)) as { template?: unknown } | null;
  const text = cleanTemplate(body?.template);
  if (text.length > MAX_BOARD_TEMPLATE) throw new HttpError(400, `that's too long (${MAX_BOARD_TEMPLATE} characters max).`);
  if (!text) return removeTemplate(env, board);
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(BOARD_TEMPLATE_PREFIX + board, text, nowSeconds()).run();
  return json({ ok: true, board, template: text });
}

async function removeTemplate(env: Env, board: string): Promise<Response> {
  await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(BOARD_TEMPLATE_PREFIX + board).run();
  return json({ ok: true, board, template: "" });
}

// The module gate (paths in api/core/modules.ts) 404s every route here while
// the module is off, before this handler runs.
export async function handleBoardTemplateRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path === LIST_PATH) {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    const session = await requireSignedInRead(request, env);
    const role = session.user?.role;
    const staff = role === "owner" || role === "admin";
    // Members only get templates for boards they can start posts in (the
    // staff-only boards' templates stay with staff; cf. CVE-2026-33514,
    // where Discourse handed out templates of categories a user couldn't use).
    const all = await listBoardTemplates(env);
    const templates = staff ? all : Object.fromEntries(Object.entries(all).filter(([board]) => !isStaffOnlyBoard(board)));
    return json({ templates }, 200, NO_STORE);
  }
  if (path !== ADMIN_PATH) return null;
  if (method === "GET") {
    await requireStaff(request, env, false);
    return json({ templates: await listBoardTemplates(env), boards: BOARD_VALUES, max: MAX_BOARD_TEMPLATE }, 200, NO_STORE);
  }
  if (method === "PUT") return saveTemplate(request, env, url);
  if (method === "DELETE") {
    await staffWrite(request, env);
    return removeTemplate(env, boardFrom(url));
  }
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
