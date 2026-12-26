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

// Whispers (module whispers): notes under a post that only staff can read.
// They have their own table and are only read here, so no list, search,
// export or ping of posts can ever show one. They go when their post goes.
//
//   GET    /api/whispers?root=<post id>   { whispers, max }
//   POST   /api/whispers                  { rootId, body }
//   DELETE /api/whispers/<id>
//
// Writing and deleting one is noted in mod_staff_events, without its text.
import { requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { publicRole } from "./core/roles.js";
import { startStaffWrite } from "./core/writers.js";

const PATH = "/api/whispers";
const MOST_PER_POST = 50;
const MAX_CHARS = 2000;

async function read(request, env, url) {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const root = url.searchParams.get("root") ?? "";
  if (!/^[0-9]{1,12}$/.test(root) || Number(root) === 0) throw new HttpError(400, "send the post to read whispers for.");
  const whispers = await rows(db(env).prepare(
    "SELECT w.id, w.body, w.created_at, u.username, u.role FROM whispers w LEFT JOIN users u ON u.id = w.author_id WHERE w.root_id = ? ORDER BY w.id LIMIT ?",
  ).bind(Number(root), MOST_PER_POST));
  return json({
    whispers: whispers.map(({ id, body, created_at: at, username, role }) => ({
      id: Number(id),
      body,
      author: username ? { username, role: publicRole(role) } : null,
      createdAt: new Date(Number(at) * 1000).toISOString(),
    })),
    max: MOST_PER_POST,
  });
}

async function write(request, env) {
  const user = await startStaffWrite(request, env, "whisper:");
  const { rootId, body: sent } = await readJson(request);
  const body = typeof sent === "string" ? sent.normalize("NFC").trim() : "";
  if (!body || body.length > MAX_CHARS) throw new HttpError(400, `a whisper needs some text, up to ${MAX_CHARS} characters.`);
  const post = Number.isSafeInteger(rootId) && await db(env).prepare("SELECT 1 FROM posts WHERE id = ? AND parent_id IS NULL").bind(rootId).first();
  if (!post) fail(404, "post_not_found");
  const now = nowSeconds();
  const [saved] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO whispers (root_id, author_id, body, created_at) SELECT ?1, ?2, ?3, ?4 " +
        "WHERE (SELECT COUNT(*) FROM whispers WHERE root_id = ?1) < ?5 RETURNING id",
    ).bind(rootId, user.id, body, now, MOST_PER_POST),
    db(env).prepare(
      "INSERT INTO mod_staff_events (actor_id, action, after_json, created_at) " +
        "SELECT ?, 'whisper', json_object('rootId', CAST(? AS INTEGER), 'whisperId', last_insert_rowid()), ? WHERE changes() > 0",
    ).bind(user.id, rootId, now),
  ]);
  const id = Number(saved.results?.[0]?.id);
  if (!id) throw new HttpError(409, `this thread already has ${MOST_PER_POST} whispers.`);
  return json({ ok: true, id }, 201);
}

async function remove(request, env, id) {
  const user = await startStaffWrite(request, env, "whisper:");
  const whisper = await db(env).prepare("SELECT root_id FROM whispers WHERE id = ?").bind(id).first();
  if (!whisper) throw new HttpError(404, "couldn't find that whisper.");
  await db(env).batch([
    db(env).prepare("DELETE FROM whispers WHERE id = ?").bind(id),
    db(env).prepare("INSERT INTO mod_staff_events (actor_id, action, before_json, created_at) VALUES (?, 'whisper_delete', ?, ?)")
      .bind(user.id, JSON.stringify({ rootId: Number(whisper.root_id), whisperId: id }), nowSeconds()),
  ]);
  return json({ ok: true });
}

const METHODS = Object.freeze({ GET: read, POST: write });
const wrongMethod = () => {
  throw new HttpError(405, "that doesn't work here.");
};

export function handleWhisperRoutes(request, env, url, path, method) {
  if (path === PATH) return (METHODS[method] ?? wrongMethod)(request, env, url);
  const [, id] = /^\/api\/whispers\/([0-9]{1,12})$/.exec(path) ?? [];
  if (!id) return null;
  return method === "DELETE" ? remove(request, env, Number(id)) : wrongMethod();
}
