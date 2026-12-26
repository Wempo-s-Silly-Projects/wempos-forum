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

// Drafts that follow a member to their other devices (module server-drafts).
// The browser keeps its own copy too; this is the shared one.
//
//   GET    /api/drafts/<key>   { draft: { body, savedAt } | null }
//   PUT    /api/drafts/<key>   { body }   blank text removes it
//   DELETE /api/drafts/<key>
//
// A key says which box the text was in: "reply:42", "post:new:general". Every
// save also clears the member's old drafts and the ones over the limit, so
// nobody can fill the database with them.
import { requireSignedInRead, requireUser } from "./core/auth.js";
import { db, nowSeconds } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { bodyCapFor, jsonBytesFor } from "./core/roles.js";
import { getSetting } from "./core/settings.js";
import { startMemberWrite } from "./core/writers.js";
import { MEMBER_MAX_CHARS } from "./post-text.js";

const PREFIX = "/api/drafts/";
const KEY = /^[a-z][a-z0-9-]{0,23}:(?:new|[1-9][0-9]{0,15})(?::[A-Za-z0-9_-]{1,48})?$/;
const DAY_SECONDS = 86400;

function draftKey(encoded) {
  let key = "";
  try {
    key = decodeURIComponent(encoded);
  } catch {
    // Not a key either way.
  }
  if (!KEY.test(key)) throw new HttpError(400, "that draft name doesn't look right.");
  return key;
}

/** Drafts last saved before this are gone. */
const oldestKept = async (env, request, now) =>
  now - Number(await getSetting(env, "delete_drafts_older_than_n_days", request)) * DAY_SECONDS;

const dropDraft = (env, userId, key) =>
  db(env).prepare("DELETE FROM user_drafts WHERE user_id = ? AND draft_key = ?").bind(userId, key).run();

async function read(request, env, key) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const draft = await db(env).prepare("SELECT body, updated_at FROM user_drafts WHERE user_id = ? AND draft_key = ? AND updated_at >= ?")
    .bind(user.id, key, await oldestKept(env, request, nowSeconds())).first();
  return json({ draft: draft && { body: draft.body, savedAt: Number(draft.updated_at) * 1000 } });
}

async function save(request, env, key) {
  const user = await startMemberWrite(request, env, "drafts:");
  const { body } = await readJson(request, jsonBytesFor(user.role));
  if (typeof body !== "string") throw new HttpError(400, "send the draft text.");
  if (!body.trim()) {
    await dropDraft(env, user.id, key);
    return json({ savedAt: null });
  }
  if (body.length > bodyCapFor(user.role, MEMBER_MAX_CHARS)) throw new HttpError(400, "that draft is too long to keep.");
  const now = nowSeconds();
  const most = Number(await getSetting(env, "max_drafts_per_user", request));
  await db(env).batch([
    db(env).prepare(
      "INSERT INTO user_drafts (user_id, draft_key, body, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(user_id, draft_key) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at",
    ).bind(user.id, key, body, now),
    db(env).prepare(
      "DELETE FROM user_drafts WHERE user_id = ?1 AND (updated_at < ?2 OR draft_key NOT IN " +
        "(SELECT draft_key FROM user_drafts WHERE user_id = ?1 ORDER BY updated_at DESC, draft_key DESC LIMIT ?3))",
    ).bind(user.id, await oldestKept(env, request, now), most),
  ]);
  return json({ savedAt: now * 1000 });
}

async function remove(request, env, key) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", "drafts:" + user.id);
  await dropDraft(env, user.id, key);
  return json({ ok: true });
}

const METHODS = Object.freeze({ GET: read, PUT: save, DELETE: remove });

export function handleServerDraftRoutes(request, env, url, path, method) {
  if (!path.startsWith(PREFIX)) return null;
  const key = draftKey(path.slice(PREFIX.length));
  return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, key);
}
