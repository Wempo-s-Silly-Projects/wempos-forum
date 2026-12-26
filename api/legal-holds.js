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

// Legal holds: a post or an account that has to be kept, for a NCMEC report or
// a preservation request (docs/ncmec-procedure.md). Owner only.
//
//   GET    /api/admin/legal-holds       the newest 200
//   POST   /api/admin/legal-holds       { kind: "post", target: number } or { kind: "user", target: username }
//   DELETE /api/admin/legal-holds/:id
//
// The database itself refuses to delete anything that's held (triggers in
// migration 0129), whichever route tries it.
import { requireAdmin } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const LIST_LIMIT = 200;

async function list(request, env) {
  await requireAdmin(request, env, false);
  const holds = await rows(db(env).prepare(
    "SELECT h.id, h.target_kind, h.target_id, h.created_at, maker.username AS made_by, held.username FROM legal_holds h " +
      "LEFT JOIN users maker ON maker.id = h.created_by LEFT JOIN users held ON held.id = " +
      "CASE h.target_kind WHEN 'user' THEN h.target_id ELSE (SELECT author_id FROM posts WHERE id = h.target_id) END " +
      `ORDER BY h.created_at DESC LIMIT ${LIST_LIMIT}`,
  ));
  return json({
    holds: holds.map((row) => ({
      id: Number(row.id), kind: row.target_kind, targetId: Number(row.target_id),
      username: row.username, madeBy: row.made_by, createdAt: isoTime(row.created_at),
    })),
  });
}

async function findPost(env, target) {
  const id = Number(target);
  const post = Number.isSafeInteger(id) && id > 0 ? await db(env).prepare("SELECT id FROM posts WHERE id = ?").bind(id).first() : null;
  return post ? id : fail(404, "post_not_found");
}

async function findMember(env, target) {
  const name = typeof target === "string" ? target.trim().replace(/^@/, "").toLowerCase() : "";
  const user = name ? await db(env).prepare("SELECT id FROM users WHERE username_key = ?").bind(name).first() : null;
  return user ? Number(user.id) : fail(404, "member_not_found");
}

async function hold(request, env) {
  const { user } = await requireAdmin(request, env);
  const { kind, target } = await readJson(request);
  if (kind !== "post" && kind !== "user") throw new HttpError(400, "pick a post or an account to hold.");
  const targetId = await (kind === "post" ? findPost : findMember)(env, target);
  await db(env).prepare("INSERT OR IGNORE INTO legal_holds (target_kind, target_id, created_by, created_at) VALUES (?, ?, ?, ?)")
    .bind(kind, targetId, Number(user.id), nowSeconds()).run();
  return json({ held: true, kind, targetId }, 201);
}

async function release(request, env, ctx, idText) {
  await requireAdmin(request, env);
  const released = await db(env).prepare("DELETE FROM legal_holds WHERE id = ?").bind(Number(idText)).run();
  if (!wroteRow(released)) throw new HttpError(404, "couldn't find that hold.");
  return json({ released: true });
}

export const handleLegalHoldRoutes = routesFrom([
  { path: /^\/api\/admin\/legal-holds$/, strict: true, GET: list, POST: hold },
  { path: /^\/api\/admin\/legal-holds\/(\d+)$/, strict: true, DELETE: release },
]);
