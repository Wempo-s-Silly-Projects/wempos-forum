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

// What the desk does with members, apart from cases and bans.
//
//   GET    /api/admin/users/search?q=              20 names that contain this, with their ban
//   POST   /api/admin/users/:id/promote | demote   member <-> admin, owner only
//   POST   /api/admin/users/:id/erase              { confirm: "<their name>" }, owner only
//   GET    /api/admin/members/:id/notes            what admins wrote down about a member
//   POST   /api/admin/members/:id/notes            { body }
//   DELETE /api/admin/members/:id/notes/:noteId
//
// Nothing outside these routes shows the notes, and an admin can't read or
// remove those about themselves. Erasing takes everything that deleting your own account
// takes, and the kept copies of their deleted posts too. Why someone was
// erased is not written down anywhere, on purpose.
import { accountDeletionStatements } from "./core/account-deletion.js";
import { requireAdmin, requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson, requiredText } from "./core/http.js";
import { isKidAccount } from "./core/kid-limits.js";
import { ROLE_ADMIN_DB, ROLE_MEMBER_DB, ROLE_OWNER_DB, publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { startStaffWrite } from "./core/writers.js";

const SEARCH_LIMIT = 20;
const NOTES_LIMIT = 50;
const MAX_NOTE = 500;
const MAX_REASON = 500;

const noMember = () => fail(404, "member_not_found");
const findMember = async (env, idText) =>
  await db(env).prepare("SELECT id, username, role FROM users WHERE id = ?").bind(Number(idText)).first() ?? noMember();
const ownerIsSafe = () => new HttpError(403, "Owner accounts cannot be modified here.");

async function search(request, env) {
  await requireStaff(request, env, false);
  const wanted = (new URL(request.url).searchParams.get("q") ?? "").trim().toLowerCase();
  if (!wanted) return json({ members: [] });
  const members = await rows(db(env).prepare(
    "SELECT u.id, u.username, u.role, b.reason, b.expires_at FROM users u LEFT JOIN bans b ON b.id = (SELECT MAX(id) FROM bans WHERE user_id = u.id " +
      "AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)) WHERE instr(u.username_key, ?) > 0 " +
      `ORDER BY u.id LIMIT ${SEARCH_LIMIT}`,
  ).bind(nowSeconds(), wanted));
  return json({
    members: members.map((row) => ({
      id: Number(row.id), username: row.username, role: publicRole(row.role), banned: Boolean(row.reason), banReason: row.reason || null,
      banExpiresAt: row.expires_at === null ? null : Number(row.expires_at),
    })),
  });
}

const setRole = (from, to) => async (request, env, ctx, idText) => {
  await requireAdmin(request, env);
  const { reason } = await readJson(request);
  if (reason !== undefined && (typeof reason !== "string" || reason.length > MAX_REASON)) throw new HttpError(400, "type a valid reason.");
  const member = await findMember(env, idText);
  if (member.role === ROLE_OWNER_DB) throw ownerIsSafe();
  if (to === ROLE_ADMIN_DB && await isKidAccount(db(env), member.id)) throw new HttpError(403, "a kid account can't be an admin.");
  const changed = await db(env).prepare("UPDATE users SET role = ? WHERE id = ? AND role = ?").bind(to, member.id, from).run();
  if (!wroteRow(changed)) throw new HttpError(409, "That member already has this role.");
  return json({ ok: true, role: publicRole(to) });
};

async function erase(request, env, ctx, idText) {
  const { user } = await requireAdmin(request, env);
  const { confirm } = await readJson(request);
  const member = await findMember(env, idText);
  const userId = Number(member.id);
  if (member.role === ROLE_OWNER_DB || userId === user.id) throw ownerIsSafe();
  if (typeof confirm !== "string" || confirm.trim() !== member.username) throw new HttpError(400, "type the member's username exactly to erase the account.");
  const results = await db(env).batch([
    // Last in here is the account itself.
    ...accountDeletionStatements(db(env), userId, { at: nowSeconds(), mark: { reason: "account-delete", byId: user.id } }),
    // Copies from before December 2026 still hold the member's words.
    db(env).prepare("DELETE FROM post_archive WHERE author_id = ?").bind(userId),
  ]);
  if (!wroteRow(results.at(-2))) noMember();
  return json({ erased: true });
}

// ---- notes --------------------------------------------------------------------------

const notYourself = () => new HttpError(403, "only admins can do that.");

const noteShape = (row) => ({
  id: Number(row.id), body: row.body, createdAt: isoTime(row.created_at), author: { id: Number(row.author_id), username: row.username ?? null },
});

async function readNotes(request, env, ctx, idText) {
  const { user } = await requireStaff(request, env, false);
  if (user.id === Number(idText)) throw notYourself();
  const member = await findMember(env, idText);
  const notes = await rows(db(env).prepare(
    `SELECT n.*, u.username FROM member_notes n LEFT JOIN users u ON u.id = n.author_id WHERE n.member_id = ? ORDER BY n.created_at DESC, n.id DESC LIMIT ${NOTES_LIMIT}`,
  ).bind(member.id));
  return json({ member: { id: Number(member.id), username: member.username }, notes: notes.map(noteShape) });
}

async function addNote(request, env, ctx, idText) {
  const user = await startStaffWrite(request, env, "");
  const body = requiredText((await readJson(request)).body, "note", MAX_NOTE);
  const note = await db(env).prepare(
    "INSERT INTO member_notes (member_id, author_id, body, created_at) SELECT id, ?, ?, ? FROM users WHERE id = ? RETURNING *",
  ).bind(user.id, body, nowSeconds(), Number(idText)).first();
  if (!note) noMember();
  return json({ ok: true, note: noteShape({ ...note, username: user.username }) }, 201);
}

async function removeNote(request, env, ctx, idText, noteText) {
  const user = await startStaffWrite(request, env, "");
  if (user.id === Number(idText)) throw notYourself();
  const gone = await db(env).prepare("DELETE FROM member_notes WHERE id = ? AND member_id = ?").bind(Number(noteText), Number(idText)).run();
  if (!wroteRow(gone)) throw new HttpError(404, "couldn't find that note.");
  return json({ ok: true });
}

export const handleMemberAdminRoutes = routesFrom([
  { path: /^\/api\/admin\/users\/search$/, GET: search },
  { path: /^\/api\/admin\/users\/(\d+)\/promote$/, POST: setRole(ROLE_MEMBER_DB, ROLE_ADMIN_DB) },
  { path: /^\/api\/admin\/users\/(\d+)\/demote$/, POST: setRole(ROLE_ADMIN_DB, ROLE_MEMBER_DB) },
  { path: /^\/api\/admin\/users\/(\d+)\/erase$/, POST: erase },
  { path: /^\/api\/admin\/members\/(\d{1,15})\/notes$/, GET: readNotes, POST: addNote, strict: true },
  { path: /^\/api\/admin\/members\/(\d{1,15})\/notes\/(\d{1,15})$/, DELETE: removeNote, strict: true },
]);
