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

// Whispers (Discourse-parity A7; Discourse's whispers, rebuilt with no
// Discourse code): staff-only notes inside a thread. Module whispers, off by
// default, admin/owner only. A whisper is NOT a post: it lives in its own
// table, so no posts query, feed, search, export, notification or visibility
// path can ever return one. It is read and written only here, never notified,
// never indexed, and deleted with its root.
//   GET    /api/whispers?root=<id>     -> { whispers, max }
//   POST   /api/whispers               { rootId, body } -> 201 { id }
//   DELETE /api/whispers/<id>
// 50 whispers per thread, the cap decided inside the INSERT. Writes and
// deletes are logged to mod_staff_events (the mod log).
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { publicRole } from "./core/roles.ts";
import { wroteRow } from "./core/write-result.ts";

export const WHISPERS_MODULE = "whispers";
export const WHISPERS_PATH = "/api/whispers";
export const MAX_WHISPERS_PER_THREAD = 50;
export const MAX_WHISPER_CHARS = 2000;
const NO_STORE = { "Cache-Control": "no-store" };

export function parseWhisperBody(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.normalize("NFC").trim();
  return body && body.length <= MAX_WHISPER_CHARS ? body : null;
}

const rootExists = async (db: ForumDb, id: number): Promise<boolean> =>
  (await db.prepare("SELECT 1 AS one FROM posts WHERE id = ? AND parent_id IS NULL LIMIT 1").bind(id).first()) !== null;

async function readWhispers(request: Request, env: Env, url: URL): Promise<Response> {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const raw = url.searchParams.get("root") ?? "";
  const rootId = /^[0-9]{1,12}$/.test(raw) ? Number(raw) : 0;
  if (!rootId) throw new HttpError(400, "send the post to read whispers for.");
  const { results = [] } = await forumDb(env).prepare(
    "SELECT w.id, w.body, w.created_at, u.username, u.role FROM whispers w LEFT JOIN users u ON u.id = w.author_id " +
    "WHERE w.root_id = ? ORDER BY w.id LIMIT ?",
  ).bind(rootId, MAX_WHISPERS_PER_THREAD).all<Record<string, unknown>>();
  return json({
    whispers: results.map((row) => ({
      id: Number(row.id), body: String(row.body),
      author: row.username ? { username: String(row.username), role: publicRole(String(row.role)) } : null,
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
    max: MAX_WHISPERS_PER_THREAD,
  }, 200, NO_STORE);
}

async function addWhisper(request: Request, env: Env): Promise<Response> {
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "whisper:" + me);
  const input = ((await readJson(request)) ?? {}) as { rootId?: unknown; body?: unknown };
  const body = parseWhisperBody(input.body);
  if (body === null) throw new HttpError(400, `a whisper needs some text, up to ${MAX_WHISPER_CHARS} characters.`);
  if (typeof input.rootId !== "number" || !Number.isSafeInteger(input.rootId) || input.rootId < 1 || !(await rootExists(forumDb(env), input.rootId))) {
    throw new HttpError(404, "couldn't find that post.");
  }
  const now = nowSeconds();
  const done = await forumDb(env).prepare(
    "INSERT INTO whispers (root_id, author_id, body, created_at) SELECT ?, ?, ?, ? " +
    "WHERE (SELECT count(*) FROM whispers WHERE root_id = ?) < ?",
  ).bind(input.rootId, me, body, now, input.rootId, MAX_WHISPERS_PER_THREAD).run();
  if (!wroteRow(done)) throw new HttpError(409, `this thread already has ${MAX_WHISPERS_PER_THREAD} whispers.`);
  await forumDb(env).prepare(
    "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'whisper', NULL, NULL, ?, ?)",
  ).bind(me, JSON.stringify({ rootId: input.rootId, whisperId: Number(done.meta?.last_row_id) || null }), now).run();
  return json({ ok: true, id: Number(done.meta?.last_row_id) || null }, 201);
}

async function deleteWhisper(request: Request, env: Env, id: number): Promise<Response> {
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "whisper:" + me);
  const row = await forumDb(env).prepare("SELECT root_id FROM whispers WHERE id = ?").bind(id).first<{ root_id: number }>();
  if (!row) throw new HttpError(404, "couldn't find that whisper.");
  await forumDb(env).batch([
    forumDb(env).prepare("DELETE FROM whispers WHERE id = ?").bind(id),
    forumDb(env).prepare(
      "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'whisper_delete', NULL, ?, NULL, ?)",
    ).bind(me, JSON.stringify({ rootId: Number(row.root_id), whisperId: id }), nowSeconds()),
  ]);
  return json({ ok: true });
}

export async function handleWhisperRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path === WHISPERS_PATH) {
    if (request.method === "GET") return readWhispers(request, env, url);
    if (request.method === "POST") return addWhisper(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  const match = path.match(/^\/api\/whispers\/([0-9]{1,12})$/);
  if (!match) return null;
  if (request.method !== "DELETE") throw new HttpError(405, "that doesn't work here.");
  return deleteWhisper(request, env, Number(match[1]));
}
