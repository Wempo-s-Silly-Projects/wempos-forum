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

// Shared drafts (Discourse-parity A8; Discourse's shared drafts, rebuilt for
// this forum with no Discourse code): posts the owner and admins write
// together in the desk before one of them publishes. Staff only, always; a
// member never sees or touches a draft. Publishing is NOT done here: the desk
// claims the draft (a short lease so two admins can't both publish it), then
// sends the body through the normal POST /api/posts as the publisher, so every
// word filter, rate limit and visibility rule still applies, and finally
// deletes the draft. Caps live inside the INSERT.
//
//   GET    /api/shared-drafts            -> { drafts, max }
//   POST   /api/shared-drafts            { body, board? } -> 201 { id }
//   PUT    /api/shared-drafts/<id>       { body, board? }
//   POST   /api/shared-drafts/<id>/claim -> { id, body, board }  (409 while someone else holds it)
//   DELETE /api/shared-drafts/<id>
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { STAFF_BODY_MAX_CHARS, STAFF_JSON_BYTES, isAdminOrOwner } from "./core/roles.ts";

export const SHARED_DRAFTS_MODULE = "shared-drafts";
export const SHARED_DRAFTS_PATH = "/api/shared-drafts";
export const MAX_SHARED_DRAFTS = 50;
export const MAX_DRAFT_CHARS = STAFF_BODY_MAX_CHARS; // admin-only, so the staff composer cap
export const CLAIM_LEASE_SECONDS = 120;
const BOARD = /^[a-z0-9][a-z0-9-]{0,31}$/;
const NO_STORE = { "Cache-Control": "no-store" };
const NOT_FOUND = "couldn't find that draft.";

export interface SharedDraft { id: number; body: string; board: string | null; author: string | null; updatedAt: string }

export function parseDraftBody(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.normalize("NFC").trim();
  return body && body.length <= MAX_DRAFT_CHARS ? body : null;
}

// undefined = not given, null = no board, string = a valid slug, false = invalid.
export function parseDraftBoard(raw: unknown): string | null | false {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") return false;
  const board = raw.trim().toLowerCase();
  return BOARD.test(board) ? board : false;
}

async function staff(request: Request, env: Env, write: boolean): Promise<number> {
  // Reads skip the same-origin + CSRF check (a browser GET sends neither);
  // every write goes through requireUser.
  const session = write ? await requireUser(request, env) : await requireSignedInRead(request, env);
  const id = Number(session.user.id);
  if (!isAdminOrOwner(String(session.user.role))) throw new HttpError(403, "only admins can use shared drafts.");
  if (write) {
    await assertNotBanned(env, id);
    await rateLimit(request, env, "write", "shared-drafts:" + id);
  } else {
    await rateLimit(request, env, "read");
  }
  return id;
}

const idOf = (path: string, tail = ""): number => {
  const rest = path.slice(SHARED_DRAFTS_PATH.length + 1);
  const raw = tail && rest.endsWith(tail) ? rest.slice(0, -tail.length) : rest;
  const id = /^[0-9]{1,12}$/.test(raw) ? Number(raw) : 0;
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, NOT_FOUND);
  return id;
};

async function readDrafts(request: Request, env: Env): Promise<Response> {
  await staff(request, env, false);
  const { results = [] } = await forumDb(env).prepare(
    "SELECT d.id, d.body, d.board, d.updated_at, u.username FROM shared_drafts d LEFT JOIN users u ON u.id = d.author_id " +
    "ORDER BY d.updated_at DESC, d.id DESC LIMIT ?",
  ).bind(MAX_SHARED_DRAFTS).all<{ id: number; body: string; board: string | null; updated_at: number; username: string | null }>();
  const drafts: SharedDraft[] = results.map((row) => ({
    id: Number(row.id), body: String(row.body), board: row.board ? String(row.board) : null,
    author: row.username ? String(row.username) : null, updatedAt: new Date(Number(row.updated_at) * 1000).toISOString(),
  }));
  return json({ drafts, max: MAX_SHARED_DRAFTS }, 200, NO_STORE);
}

async function readFields(request: Request): Promise<{ body: string; board: string | null }> {
  const input = ((await readJson(request, STAFF_JSON_BYTES)) ?? {}) as { body?: unknown; board?: unknown };
  const body = parseDraftBody(input.body);
  if (!body) throw new HttpError(400, `a draft needs some text, up to ${MAX_DRAFT_CHARS} characters.`);
  const board = parseDraftBoard(input.board);
  if (board === false) throw new HttpError(400, "that board name doesn't look right.");
  return { body, board };
}

const CREATE_SQL =
  "INSERT INTO shared_drafts (author_id, body, board, created_at, updated_at) SELECT ?, ?, ?, ?, ? " +
  "WHERE (SELECT COUNT(*) FROM shared_drafts) < ?";

async function createDraft(request: Request, env: Env): Promise<Response> {
  const userId = await staff(request, env, true);
  const { body, board } = await readFields(request);
  const at = nowSeconds();
  const result = await forumDb(env).prepare(CREATE_SQL).bind(userId, body, board, at, at, MAX_SHARED_DRAFTS).run();
  if (Number(result?.meta?.changes) !== 1) throw new HttpError(409, `the draft list is full (${MAX_SHARED_DRAFTS}). publish or delete one first.`);
  return json({ id: Number(result.meta.last_row_id) }, 201, NO_STORE);
}

async function updateDraft(request: Request, env: Env, path: string): Promise<Response> {
  await staff(request, env, true);
  const id = idOf(path);
  const { body, board } = await readFields(request);
  const result = await forumDb(env).prepare(
    "UPDATE shared_drafts SET body = ?, board = ?, updated_at = ? WHERE id = ?",
  ).bind(body, board, nowSeconds(), id).run();
  if (Number(result?.meta?.changes) !== 1) throw new HttpError(404, NOT_FOUND);
  return json({ ok: true }, 200, NO_STORE);
}

async function claimDraft(request: Request, env: Env, path: string): Promise<Response> {
  await staff(request, env, true);
  const id = idOf(path, "/claim");
  const at = nowSeconds();
  // One statement: take the lease only if nobody holds a fresh one.
  const result = await forumDb(env).prepare(
    "UPDATE shared_drafts SET claimed_at = ? WHERE id = ? AND (claimed_at IS NULL OR claimed_at < ?)",
  ).bind(at, id, at - CLAIM_LEASE_SECONDS).run();
  if (Number(result?.meta?.changes) !== 1) {
    const exists = await forumDb(env).prepare("SELECT 1 AS one FROM shared_drafts WHERE id = ?").bind(id).first();
    throw exists ? new HttpError(409, "someone else is publishing that draft right now.") : new HttpError(404, NOT_FOUND);
  }
  const row = await forumDb(env).prepare("SELECT body, board FROM shared_drafts WHERE id = ?").bind(id).first<{ body: string; board: string | null }>();
  if (!row) throw new HttpError(404, NOT_FOUND);
  return json({ id, body: String(row.body), board: row.board ? String(row.board) : null }, 200, NO_STORE);
}

async function deleteDraft(request: Request, env: Env, path: string): Promise<Response> {
  await staff(request, env, true);
  const result = await forumDb(env).prepare("DELETE FROM shared_drafts WHERE id = ?").bind(idOf(path)).run();
  if (Number(result?.meta?.changes) !== 1) throw new HttpError(404, NOT_FOUND);
  return json({ ok: true }, 200, NO_STORE);
}

export async function handleSharedDraftRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path === SHARED_DRAFTS_PATH) {
    if (request.method === "GET") return readDrafts(request, env);
    if (request.method === "POST") return createDraft(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  if (!path.startsWith(SHARED_DRAFTS_PATH + "/")) return null;
  if (path.endsWith("/claim")) {
    if (request.method === "POST") return claimDraft(request, env, path);
    throw new HttpError(405, "that doesn't work here.");
  }
  if (request.method === "PUT") return updateDraft(request, env, path);
  if (request.method === "DELETE") return deleteDraft(request, env, path);
  throw new HttpError(405, "that doesn't work here.");
}
