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

// Server-side drafts (Discourse-parity A23, module server-drafts, off by
// default): a signed-in member's unsent composer text, copied to D1 so it
// follows them to another device. The browser keeps its own IndexedDB copy
// (src/client/drafts.ts); this is the cross-device mirror.
//
//   GET    /api/drafts/<key>  -> { draft: { body, savedAt } | null }
//   PUT    /api/drafts/<key>  { body } -> { savedAt }   (blank body = delete)
//   DELETE /api/drafts/<key>  -> { ok: true }
//
// Only the owner ever reads a row (every query is keyed on the session's
// user id). Discourse GHSA-rqgr-g6v7-jcfc (unbounded draft data) and
// GHSA-7wpp-4pqg-gvp8 (unlimited drafts with very long keys): the key is a
// short fixed shape, the body is capped at the composer's own limit, and each
// save prunes old rows and evicts past max_drafts_per_user in the same batch.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { getSetting } from "./core/site-settings.ts";
import { MAX_COMPOSER_BODY_CHARS } from "./posts-write.ts";
import { bodyCapFor, jsonBytesFor } from "./core/roles.ts";

export const SERVER_DRAFTS_MODULE = "server-drafts";
export const DRAFTS_ROUTE_PREFIX = "/api/drafts/";
export const MAX_DRAFT_KEY_CHARS = 96;
// The composer's key minus the browser prefix and account scope:
// "<form>:<post id or new>[:<board>]", e.g. "reply:42" or "post:new:general".
const DRAFT_KEY_PATTERN = /^[a-z][a-z0-9-]{0,23}:(?:new|[1-9][0-9]{0,15})(?::[A-Za-z0-9_-]{1,48})?$/;
const DAY_SECONDS = 86400;
const NO_STORE = { "Cache-Control": "no-store" };

export function parseDraftKey(raw: unknown): string {
  let key: string;
  try {
    key = decodeURIComponent(String(raw ?? ""));
  } catch {
    key = "";
  }
  if (key.length > MAX_DRAFT_KEY_CHARS || !DRAFT_KEY_PATTERN.test(key)) {
    throw new HttpError(400, "that draft name doesn't look right.");
  }
  return key;
}

async function draftLimits(env: Env, request: Request): Promise<{ maxDrafts: number; maxAge: number }> {
  const [maxDrafts, days] = await Promise.all([
    getSetting(env, "max_drafts_per_user", request),
    getSetting(env, "delete_drafts_older_than_n_days", request),
  ]);
  return { maxDrafts: Number(maxDrafts), maxAge: Number(days) * DAY_SECONDS };
}

async function readDraft(request: Request, env: Env, key: string): Promise<Response> {
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const { maxAge } = await draftLimits(env, request);
  const row = await forumDb(env).prepare(
    "SELECT body, updated_at FROM user_drafts WHERE user_id = ? AND draft_key = ? AND updated_at >= ?",
  ).bind(session.user.id, key, nowSeconds() - maxAge).first<{ body: string; updated_at: number }>();
  const draft = row ? { body: row.body, savedAt: Number(row.updated_at) * 1000 } : null;
  return json({ draft }, 200, NO_STORE);
}

function deleteStatement(db: ForumDb, userId: number, key: string): ForumStatement {
  return db.prepare("DELETE FROM user_drafts WHERE user_id = ? AND draft_key = ?").bind(userId, key);
}

async function saveDraft(request: Request, env: Env, key: string): Promise<Response> {
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "write", "drafts:" + userId);
  const raw = (await readJson(request, jsonBytesFor(session.user.role))).body;
  if (typeof raw !== "string") throw new HttpError(400, "send the draft text.");
  const db = forumDb(env);
  if (!raw.trim()) {
    await deleteStatement(db, userId, key).run();
    return json({ savedAt: null }, 200, NO_STORE);
  }
  if (raw.length > bodyCapFor(session.user.role, MAX_COMPOSER_BODY_CHARS)) throw new HttpError(400, "that draft is too long to keep.");
  const now = nowSeconds();
  const { maxDrafts, maxAge } = await draftLimits(env, request);
  await db.batch([
    db.prepare(
      "INSERT INTO user_drafts (user_id, draft_key, body, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id, draft_key) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
    ).bind(userId, key, raw, now),
    db.prepare("DELETE FROM user_drafts WHERE user_id = ? AND updated_at < ?").bind(userId, now - maxAge),
    // Over the cap: the oldest go first (Discourse evicts the same way).
    db.prepare(
      "DELETE FROM user_drafts WHERE user_id = ? AND draft_key NOT IN (" +
      "SELECT draft_key FROM user_drafts WHERE user_id = ? ORDER BY updated_at DESC, draft_key DESC LIMIT ?)",
    ).bind(userId, userId, maxDrafts),
  ]);
  return json({ savedAt: now * 1000 }, 200, NO_STORE);
}

async function clearDraft(request: Request, env: Env, key: string): Promise<Response> {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", "drafts:" + session.user.id);
  await deleteStatement(forumDb(env), Number(session.user.id), key).run();
  return json({ ok: true }, 200, NO_STORE);
}

// The module gate (paths in api/core/modules.ts) 404s every route here while
// the module is off, before this handler runs.
export async function handleServerDraftRoutes(
  request: Request, env: Env, _url: URL, path: string, method: string,
): Promise<Response | null> {
  if (!path.startsWith(DRAFTS_ROUTE_PREFIX)) return null;
  const key = parseDraftKey(path.slice(DRAFTS_ROUTE_PREFIX.length));
  if (method === "GET") return readDraft(request, env, key);
  if (method === "PUT") return saveDraft(request, env, key);
  if (method === "DELETE") return clearDraft(request, env, key);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
