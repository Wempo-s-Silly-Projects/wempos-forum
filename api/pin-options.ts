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

// Pin options routes (Discourse-parity A4). What the rows mean and the
// advisories this is built against: api/core/pin-options.ts.
//   PUT  /api/admin/threads/:id/pin-options  staff: pin now, with an end
//        date and/or board-only scope ({ until: epoch seconds | null,
//        global: boolean })
//   POST /api/threads/:id/pin-clear          member: unpin it for me
// Both answer 404 while the "pin-options" module is off (its paths).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff, requireUser, type SessionUser } from "./core/auth.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { nowSeconds } from "./core/crypto.ts";
import { postById } from "./core/shapers.ts";
import { canViewPost } from "./core/visibility.ts";
import { isModuleOn } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";
import {
  PIN_BOARD_ONLY_PREFIX, PIN_OPTIONS_MODULE, PIN_UNTIL_PREFIX, clearPinFor, clearPinRows,
} from "./core/pin-options.ts";

export const PIN_OPTIONS_ROUTE = /^\/api\/admin\/threads\/(\d+)\/pin-options$/;
export const PIN_CLEAR_ROUTE = /^\/api\/threads\/(\d+)\/pin-clear$/;
// The furthest a pin's end date may sit: five years.
export const MAX_PIN_SECONDS = 5 * 365 * 24 * 60 * 60;

// null (no end), or a whole epoch second in the future within the cap.
export function cleanPinUntil(value: unknown, now: number): number | null {
  if (value === null || value === undefined || value === "") return null;
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds) || seconds <= now || seconds > now + MAX_PIN_SECONDS) {
    throw new HttpError(400, "that end date doesn't work. pick a day in the future (up to five years out).");
  }
  return seconds;
}

function postIdFrom(match: RegExpMatchArray): number {
  const postId = Number(match[1]);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, ERROR_CODES.thread_not_found);
  return postId;
}

async function pinWithOptions(request: Request, env: Env, postId: number): Promise<Response> {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "pin-options:" + session.user.id);
  const body = await readJson(request);
  const now = nowSeconds();
  const until = cleanPinUntil(body?.until, now);
  const global = body?.global !== false;
  const db = forumDb(env);
  const row = await db.prepare("SELECT id, parent_id FROM posts WHERE id = ? LIMIT 1").bind(postId).first();
  if (!row) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (row.parent_id !== null) throw new HttpError(400, "only a post can be pinned, not a reply.");
  // A fresh stamp re-pins a lapsed pin too, and makes every old "unpin for
  // me" stale (they compare against pinned_at).
  const result = await db.prepare("UPDATE posts SET pinned_at = ? WHERE id = ? AND parent_id IS NULL")
    .bind(now, postId).run();
  requireMutationApplied(result);
  await clearPinRows(db, postId);
  const upsert = "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";
  const writes = [];
  if (until !== null) writes.push(db.prepare(upsert).bind(PIN_UNTIL_PREFIX + postId, String(until), now));
  if (!global) writes.push(db.prepare(upsert).bind(PIN_BOARD_ONLY_PREFIX + postId, "1", now));
  if (writes.length) await db.batch(writes);
  return json({ ok: true, postId, pinned: true, until, global });
}

async function clearForMe(request: Request, env: Env, postId: number): Promise<Response> {
  const session = await requireUser(request, env);
  const viewer = session.user;
  await rateLimit(request, env, "write", "pin-clear:" + viewer.id);
  const row = await postById(env, postId, viewer.id);
  // GHSA-9c7p-fqc5-c24f: a post you can't see answers like one that
  // doesn't exist.
  if (!row || !(await canViewPost(env, row, viewer))) throw new HttpError(404, ERROR_CODES.thread_not_found);
  if (row.parent_id !== null || row.pinned_at === null || row.pinned_at === undefined) {
    throw new HttpError(409, "this post isn't pinned.");
  }
  await clearPinFor(forumDb(env), postId, viewer.id, Number(row.pinned_at), nowSeconds());
  return json({ ok: true, postId, pinned: false });
}

export async function handlePinOptionsRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const staff = path.match(PIN_OPTIONS_ROUTE);
  if (staff) {
    if (method !== "PUT") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return pinWithOptions(request, env, postIdFrom(staff));
  }
  const member = path.match(PIN_CLEAR_ROUTE);
  if (member) {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return clearForMe(request, env, postIdFrom(member));
  }
  return null;
}

// automatically_unpin_topics: opening a pinned post unpins it for the
// reader (Discourse waits for the reader to reach the bottom; this forum
// counts the open). Detached and best-effort, like the view counter.
export function scheduleAutoUnpin(
  env: Env, ctx: ExecutionContext | null | undefined, request: Request | null,
  row: Record<string, unknown>, viewer: SessionUser | null | undefined,
): Promise<void> | undefined {
  if (!viewer || row.parent_id !== null || row.pinned_at === null || row.pinned_at === undefined) return;
  const task = (async () => {
    if (!(await isModuleOn(env, PIN_OPTIONS_MODULE, request))) return;
    if (!(await getSetting(env, "automatically_unpin_topics", request))) return;
    await clearPinFor(forumDb(env), Number(row.id), viewer.id, Number(row.pinned_at), nowSeconds());
  })().catch((error) => console.error("Auto-unpin failed (the read itself succeeded):", error));
  try {
    ctx?.waitUntil?.(task);
  } catch (error) {
    console.error("Auto-unpin could not be scheduled:", error);
  }
  return task;
}
