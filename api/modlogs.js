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

// The desk's logs of the old lobby chat and of private messages.
//
//   GET    /api/admin/chat?before=     every lobby message, newest first
//   DELETE /api/chat/:id               staff
//   GET    /api/admin/dms?before=      private messages of reported conversations
//   DELETE /api/dm-messages/:id        your own, or (staff) one in a reported conversation
//
// Staff see private messages only from a conversation that one of its two
// members reported. For any other, the answer is the same as for a message
// that doesn't exist. Deleting is for good: no copy is kept.
import { assertNotBanned, assertStaffTwoFactor, requireStaff } from "./core/auth.js";
import { db, isoTime, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json } from "./core/http.js";
import { isAdminOrOwner, publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { noteStaffAction } from "./core/staff-log.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startMemberWrite, startStaffWrite } from "./core/writers.js";

const PAGE = 100;
const WAS_REPORTED = "EXISTS (SELECT 1 FROM dm_reports r WHERE r.thread_id = m.thread_id)";

// One page of messages `m` that are older than ?before=, and where the next one starts.
async function page(request, env, { columns = "", from, where }, shape) {
  const before = new URL(request.url).searchParams.get("before");
  if (before && !/^\d{1,15}$/.test(before)) throw new HttpError(400, "that page link is broken. go back and try again.");
  const found = await rows(db(env).prepare(
    `SELECT ${columns} m.id, m.body, m.created_at, m.user_id, u.username, u.role, ${ACTIVE_BAN_SQL("m.user_id")} AS banned FROM ${from} JOIN users u ON u.id = m.user_id ` +
      `WHERE ${where} AND m.id < ? ORDER BY m.id DESC LIMIT ${PAGE + 1}`,
  ).bind(before ? Number(before) : Number.MAX_SAFE_INTEGER));
  const messages = found.slice(0, PAGE);
  return json({
    messages: messages.map((row) => ({
      ...shape(row),
      id: Number(row.id),
      body: row.body,
      createdAt: isoTime(row.created_at),
      author: { id: Number(row.user_id), username: row.username, role: publicRole(row.role) },
      authorBanned: Number(row.banned) === 1,
    })),
    nextBefore: found.length > PAGE ? Number(messages.at(-1).id) : null,
  });
}

async function chatLog(request, env) {
  const { user } = await requireStaff(request, env, false);
  await assertNotBanned(env, user.id);
  return page(request, env, { from: "chat_messages m", where: "1 = 1" }, () => ({}));
}

async function messageLog(request, env) {
  await requireStaff(request, env, false);
  return page(request, env, {
    columns: "m.thread_id, a.username AS name_a, b.username AS name_b,",
    from: "dm_messages m JOIN dm_threads t ON t.id = m.thread_id JOIN users a ON a.id = t.user_a JOIN users b ON b.id = t.user_b",
    where: WAS_REPORTED,
  }, (row) => ({ threadId: Number(row.thread_id), between: [row.name_a, row.name_b] }));
}

async function deleteChat(request, env, ctx, idText) {
  await startStaffWrite(request, env, "");
  const gone = await db(env).prepare("DELETE FROM chat_messages WHERE id = ?").bind(Number(idText)).run();
  if (!wroteRow(gone)) fail(404, "message_not_found");
  return json({ ok: true });
}

async function deleteMessage(request, env, ctx, idText) {
  const user = await startMemberWrite(request, env, "");
  const remove = async (whose, ...binds) =>
    wroteRow(await db(env).prepare(`DELETE FROM dm_messages AS m WHERE m.id = ? AND ${whose}`).bind(Number(idText), ...binds).run());
  if (await remove("m.user_id = ?", user.id)) return json({ ok: true });
  // Somebody else's: a staff tool from here on.
  assertStaffTwoFactor(user);
  if (!isAdminOrOwner(user.role) || !await remove(WAS_REPORTED)) fail(404, "message_not_found");
  noteStaffAction(request, user.id);
  return json({ ok: true });
}

export const handleModLogRoutes = routesFrom([
  { path: /^\/api\/admin\/chat$/, GET: chatLog },
  { path: /^\/api\/admin\/dms$/, GET: messageLog },
  { path: /^\/api\/chat\/(\d{1,15})$/, DELETE: deleteChat, strict: true },
  { path: /^\/api\/dm-messages\/(\d{1,15})$/, DELETE: deleteMessage, strict: true },
]);
