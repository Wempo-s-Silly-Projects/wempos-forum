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

// Blocking another member. A block hides the two from each other, whoever
// made it (core/blocks.js), and only the one who made it can take it back.
//
//   POST   /api/users/:id/block
//   DELETE /api/users/:id/block
//   GET    /api/me/blocks         both ways, oldest first; `ownDirection` marks the ones you made
import { requireSignedInRead } from "./core/auth.js";
import { blockPairExists } from "./core/blocks.js";
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { fail, json } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { userById } from "./core/shapers.js";
import { startMemberWrite } from "./core/writers.js";
import { unfollowPairStatement } from "./follows.js";

async function start(request, env, idText) {
  const user = await startMemberWrite(request, env, "");
  const otherId = Number(idText);
  if (!(await userById(env, otherId))) fail(404, "member_not_found");
  if (otherId === user.id) fail(400, "block_self");
  return { userId: user.id, otherId };
}

async function block(request, env, ctx, idText) {
  const { userId, otherId } = await start(request, env, idText);
  await db(env).batch([
    db(env).prepare("INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").bind(userId, otherId, nowSeconds()),
    unfollowPairStatement(db(env), userId, otherId),
  ]);
  return json({ blocked: true });
}

async function unblock(request, env, ctx, idText) {
  const { userId, otherId } = await start(request, env, idText);
  await db(env).prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(userId, otherId).run();
  // Still true when they block you too.
  return json({ blocked: await blockPairExists(env, userId, otherId) });
}

async function list(request, env) {
  const { user } = await requireSignedInRead(request, env);
  const blocks = await rows(db(env).prepare(
    "SELECT u.id, u.username, b.created_at, b.blocker_id = ?1 AS own FROM blocks b JOIN users u ON u.id = CASE WHEN b.blocker_id = ?1 THEN b.blocked_id ELSE b.blocker_id END " +
      "WHERE b.blocker_id = ?1 OR b.blocked_id = ?1 ORDER BY b.created_at, u.id",
  ).bind(user.id));
  return json({
    blocks: blocks.map((row) => ({ id: Number(row.id), username: row.username, createdAt: isoTime(row.created_at), ownDirection: Number(row.own) === 1 })),
  });
}

export const handleBlockRoutes = routesFrom([
  { path: /^\/api\/users\/(\d{1,15})\/block$/, POST: block, DELETE: unblock },
  { path: /^\/api\/me\/blocks$/, GET: list },
]);
