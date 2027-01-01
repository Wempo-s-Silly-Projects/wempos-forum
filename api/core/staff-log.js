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

// The staff action log: one row for every change an admin or the owner makes
// with staff rights. The sign-in checks (auth.js) note who is asking, and the
// router writes the row once the request has worked, so a new staff route is
// logged without doing anything for it. Kept: who, when and which route.
// Never what they typed.
import { db, nowSeconds, rows, isoTime } from "./db.js";
import { publicRole } from "./roles.js";

const DAY = 24 * 60 * 60;
const KEPT_DAYS = 365;
const PAGE = 100;
const MAX_PATH = 300;

const acting = new WeakMap();

/** This request changes something with staff rights. */
export function noteStaffAction(request, userId) {
  acting.set(request, Number(userId));
}

/** This request is a small part of something that has its own line already. */
export const forgetStaffAction = (request) => { acting.delete(request); };

// The route, plus the post's number where a route takes it as ?post=. Nothing
// else from the query is kept: it can hold what somebody typed.
function whatWasTouched(address) {
  const { pathname, searchParams } = new URL(address);
  const post = searchParams.get("post") ?? "";
  return pathname.slice(0, MAX_PATH - 30) + (/^\d{1,15}$/.test(post) ? `?post=${post}` : "");
}

/** Writes the row for a noted request that worked. The change is done by now, so trouble here is only logged. */
export async function recordStaffAction(request, env, response) {
  const actorId = acting.get(request);
  if (!actorId || !response?.ok) return;
  try {
    await db(env).prepare("INSERT INTO staff_actions (actor_id, method, path, created_at) SELECT id, ?, ?, ? FROM users WHERE id = ?")
      .bind(request.method.toUpperCase(), whatWasTouched(request.url), nowSeconds(), actorId).run();
  } catch (error) {
    console.error("staff action not logged:", error instanceof Error ? error.message : "unknown");
  }
}

/** One page, newest first. `before` is the last id of the page above it. */
export async function readStaffActions(env, before) {
  const found = await rows(db(env).prepare(
    "SELECT s.id, s.actor_id, s.method, s.path, s.created_at, u.username, u.role FROM staff_actions s LEFT JOIN users u ON u.id = s.actor_id " +
      `WHERE s.id < ? ORDER BY s.id DESC LIMIT ${PAGE + 1}`,
  ).bind(before));
  const page = found.slice(0, PAGE);
  return {
    actions: page.map((row) => ({
      id: Number(row.id), method: row.method, path: row.path, at: isoTime(row.created_at),
      actor: row.actor_id === null ? null : { id: Number(row.actor_id), username: row.username, role: publicRole(row.role) },
    })),
    nextBefore: found.length > PAGE ? Number(page.at(-1).id) : null,
  };
}

export const pruneStaffActions = (env) =>
  db(env).prepare("DELETE FROM staff_actions WHERE created_at < ?").bind(nowSeconds() - KEPT_DAYS * DAY).run();
