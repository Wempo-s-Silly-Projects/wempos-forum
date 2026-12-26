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

// Private groups of up to ten members. Whoever made one adds and removes the
// others and may rename it.
//   POST   /api/dm/groups {name, usernames}
//   GET    /api/dm/groups/:id               the newest messages; ?after=<message id> for older ones
//   POST   /api/dm/groups/:id {body}        send
//   PATCH  /api/dm/groups/:id {name}
//   POST   /api/dm/groups/:id/read
//   POST   /api/dm/groups/:id/leave
//   POST   /api/dm/groups/:id/members {username}
//   DELETE /api/dm/groups/:id/members/:userId
//
// Somebody who isn't in a group gets the 404 of a group that isn't there.
import { aiAfterWrite } from "./ai/after-write.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { requireSignedInRead, requireUser } from "./core/auth.js";
import {
  READABLE_SQL, assertCanMessage, groupMembers, groupMessageStatements, olderThan, preview, readMessageText, requireGroup, sendMessage,
  shapeMember, shapeMessage, unreadMessages,
} from "./core/conversations.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson } from "./core/http.js";
import { assertKidCanDm, assertKidDmPair, assertKidGroupDm, assertKidText } from "./core/kid-limits.js";
import { routesFrom } from "./core/routes.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";

const MAX_MEMBERS = 10;
const ALREADY_IN_MESSAGE = "that member's already in this group.";
const MAX_NAME_CHARS = 60;
const GROUPS_PER_PAGE = 50;
const MESSAGES_PER_PAGE = 50;
// "<when something last happened>.<group id>" of a page's last group.
const CURSOR = /^([0-9]{1,12})\.([0-9]{1,15})$/;

// ---- reading ---------------------------------------------------------------------

/** Where the next page of groups starts, or null for the first one. */
export function readGroupCursor(value) {
  if (!value) return null;
  const [, at, id] = CURSOR.exec(value) ?? [];
  if (!id) throw new HttpError(400, "that list cursor is invalid.");
  return { at: Number(at), id: Number(id) };
}

/** { groups, groupsCursor }: one page of a member's groups, the busiest first. `unread` is what unreadMessages found. */
export async function groupPage(env, viewerId, unread = null, cursor = null) {
  const found = await rows(db(env).prepare(
    `SELECT * FROM (
       SELECT g.id, g.name, m.body, m.created_at AS message_at, COALESCE(m.created_at, g.created_at) AS active_at
       FROM (SELECT gm.group_id, (SELECT m.id FROM dm_group_messages m WHERE m.group_id = gm.group_id AND ${READABLE_SQL}
           ORDER BY m.id DESC LIMIT 1) AS newest FROM dm_group_members gm WHERE gm.user_id = ?1) mine
       JOIN dm_groups g ON g.id = mine.group_id LEFT JOIN dm_group_messages m ON m.id = mine.newest
     ) page WHERE ?2 IS NULL OR active_at < ?2 OR (active_at = ?2 AND id < ?3) ORDER BY active_at DESC, id DESC LIMIT ${GROUPS_PER_PAGE + 1}`,
  ).bind(viewerId, cursor?.at ?? null, cursor?.id ?? null));
  const page = found.slice(0, GROUPS_PER_PAGE);
  if (!page.length) return { groups: [], groupsCursor: null };
  const counts = (unread ?? await unreadMessages(env, viewerId)).groups;
  const members = await groupMembers(env, page.map((row) => Number(row.id)));
  const last = page.at(-1);
  return {
    groups: page.map((row) => ({
      id: Number(row.id),
      name: row.name,
      members: members.get(Number(row.id)),
      unread: counts.get(Number(row.id)) ?? 0,
      lastMessageAt: isoTime(row.message_at),
      lastMessagePreview: preview(row.body),
    })),
    groupsCursor: found.length > page.length ? `${Number(last.active_at)}.${Number(last.id)}` : null,
  };
}

async function read(request, env, ctx, id) {
  const { user } = await requireSignedInRead(request, env);
  const group = await requireGroup(env, id, user.id);
  const messages = await rows(db(env).prepare(
    `SELECT m.id, m.body, m.user_id, m.created_at, u.username AS author_username FROM dm_group_messages m JOIN users u ON u.id = m.user_id
     WHERE m.group_id = ?2 AND ${READABLE_SQL} AND (?3 IS NULL OR m.id < ?3) ORDER BY m.id DESC LIMIT ${MESSAGES_PER_PAGE}`,
  ).bind(user.id, group.id, olderThan(request)));
  return json({
    ...group,
    canManage: group.creatorId === user.id,
    members: (await groupMembers(env, [group.id])).get(group.id),
    unread: (await unreadMessages(env, user.id)).groups.get(group.id) ?? 0,
    messages: messages.map((row) => shapeMessage(row, user.id)),
  });
}

// ---- writing in one --------------------------------------------------------------

async function send(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const group = await requireGroup(env, id, user.id);
  await assertCanMessage(request, env, user);
  await assertKidGroupDm(env, user.id, group.id);
  const text = await readMessageText(request, env, user);
  await assertKidText(env, user.id, text);
  const now = nowSeconds();
  const sent = await sendMessage(env, user, text, now, groupMessageStatements(db(env), group, user.id, text, now));
  aiAfterWrite(env, request, ctx, { kind: "group_dm", id: sent.message.id, body: text });
  return json(sent, 201);
}

async function markRead(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const group = await requireGroup(env, id, user.id);
  await db(env).prepare("UPDATE dm_group_members SET unread = 0 WHERE group_id = ? AND user_id = ?").bind(group.id, user.id).run();
  return json({ ok: true });
}

// ---- who is in it ----------------------------------------------------------------

/** The members with these names, in that order, or a refusal for the first one who can't be asked in. */
async function findInvitees(env, names, inviterId) {
  const keys = names.map((name) => (typeof name === "string" ? name.trim().toLowerCase() : ""));
  const found = await rows(db(env).prepare(
    `SELECT u.id, u.username, u.username_key, u.role, ${ACTIVE_BAN_SQL("u.id")} AS banned FROM users u
     WHERE u.username_key IN (SELECT value FROM json_each(?))`,
  ).bind(JSON.stringify(keys)));
  const byKey = new Map(found.map((row) => [row.username_key, row]));
  const invitees = keys.map((key) => {
    const row = byKey.get(key);
    if (!row) throw new HttpError(400, "that member doesn't exist.");
    if (Number(row.id) === inviterId) throw new HttpError(400, "you're already in this group.");
    if (Number(row.banned)) throw new HttpError(400, "that member can't join a group right now.");
    return shapeMember(row);
  });
  return [...new Map(invitees.map((member) => [member.id, member])).values()];
}

/** Is there a block between anybody in the one list and anybody in the other? */
async function hasBlockBetween(env, ids, otherIds) {
  return Boolean(await db(env).prepare(
    `SELECT 1 FROM blocks WHERE (blocker_id IN (SELECT value FROM json_each(?1)) AND blocked_id IN (SELECT value FROM json_each(?2)))
       OR (blocked_id IN (SELECT value FROM json_each(?1)) AND blocker_id IN (SELECT value FROM json_each(?2))) LIMIT 1`,
  ).bind(JSON.stringify(ids), JSON.stringify(otherIds)).first());
}

function readName(env, value) {
  const name = applyWordFilter(String(value ?? "").trim(), filterWords(env));
  if (name.length > MAX_NAME_CHARS) throw new HttpError(400, `group names can be up to ${MAX_NAME_CHARS} characters.`);
  return name;
}

async function create(request, env) {
  const { user } = await requireUser(request, env);
  await assertCanMessage(request, env, user);
  const body = await readJson(request);
  const name = readName(env, body.name);
  await assertKidText(env, user.id, name);
  const names = Array.isArray(body.usernames) ? body.usernames : [];
  const assertSize = (count, most) => {
    if (count < 1 || count > most) throw new HttpError(400, `add between 1 and ${MAX_MEMBERS - 1} members.`);
  };
  // The same name twice is fine, up to a point.
  assertSize(names.length, MAX_MEMBERS * 2);
  const invitees = await findInvitees(env, names, user.id);
  assertSize(invitees.length, MAX_MEMBERS - 1);
  const memberIds = [user.id, ...invitees.map((member) => member.id)];
  await assertKidDmPair(env, user.id, memberIds);
  if (await hasBlockBetween(env, memberIds, memberIds)) throw new HttpError(403, "those members can't all be in one group.");
  const now = nowSeconds();
  const database = db(env);
  const [made] = await database.batch([
    database.prepare("INSERT INTO dm_groups (creator_id, name, created_at) VALUES (?, ?, ?) RETURNING id").bind(user.id, name, now),
    // Ids only go up, so in this batch the maker's newest group is this one.
    database.prepare(
      "INSERT INTO dm_group_members (group_id, user_id, joined_at) SELECT (SELECT MAX(id) FROM dm_groups WHERE creator_id = ?), u.id, ? " +
        "FROM users u WHERE u.id IN (SELECT value FROM json_each(?))",
    ).bind(user.id, now, JSON.stringify(memberIds)),
  ]);
  return json({ id: Number(made.results[0].id), name, members: [shapeMember(user), ...invitees] }, 201);
}

/** The group, for whoever made it. */
async function startManaging(request, env, id, refusal = "Only the group's creator can change its members.") {
  const { user } = await requireUser(request, env);
  const group = await requireGroup(env, id, user.id);
  if (group.creatorId !== user.id) throw new HttpError(403, refusal);
  await assertCanMessage(request, env, user);
  return { user, group };
}

async function rename(request, env, ctx, id) {
  const { user, group } = await startManaging(request, env, id, "Only the group's creator can rename it.");
  const body = await readJson(request);
  if (typeof body.name !== "string") throw new HttpError(400, "give the group a name.");
  const name = readName(env, body.name);
  await assertKidCanDm(env, user.id);
  await assertKidText(env, user.id, name);
  const renamed = await db(env).prepare(
    "UPDATE dm_groups SET name = ?1 WHERE id = ?2 AND creator_id = ?3 AND EXISTS (SELECT 1 FROM dm_group_members WHERE group_id = ?2 AND user_id = ?3)",
  ).bind(name, group.id, user.id).run();
  if (!wroteRow(renamed)) fail(404, "conversation_missing");
  return json({ ok: true, name });
}

async function addMember(request, env, ctx, id) {
  const { user, group } = await startManaging(request, env, id);
  const [invitee] = await findInvitees(env, [(await readJson(request)).username], user.id);
  await assertKidDmPair(env, user.id, [invitee.id]);
  await assertKidGroupDm(env, invitee.id, group.id);
  const memberIds = (await rows(db(env).prepare("SELECT user_id FROM dm_group_members WHERE group_id = ?").bind(group.id)))
    .map((row) => Number(row.user_id));
  if (memberIds.includes(invitee.id)) throw new HttpError(400, ALREADY_IN_MESSAGE);
  if (await hasBlockBetween(env, [invitee.id], memberIds)) throw new HttpError(403, "that member can't join this group.");
  // Two adds at once can't overfill it, and one can't bring back a group its maker just left.
  const added = await db(env).prepare(
    `INSERT OR IGNORE INTO dm_group_members (group_id, user_id, joined_at) SELECT ?1, ?2, ?3
     WHERE EXISTS (SELECT 1 FROM dm_group_members WHERE group_id = ?1 AND user_id = ?4)
       AND (SELECT COUNT(*) FROM dm_group_members WHERE group_id = ?1) < ${MAX_MEMBERS}`,
  ).bind(group.id, invitee.id, nowSeconds(), user.id).run();
  if (!wroteRow(added)) {
    await requireGroup(env, group.id, user.id);
    const isIn = await db(env).prepare("SELECT 1 FROM dm_group_members WHERE group_id = ? AND user_id = ?").bind(group.id, invitee.id).first();
    if (isIn) throw new HttpError(400, ALREADY_IN_MESSAGE);
    throw new HttpError(400, `groups can have up to ${MAX_MEMBERS} members.`);
  }
  return json({ ok: true, member: invitee });
}

async function removeMember(request, env, ctx, id, memberId) {
  const { user, group } = await startManaging(request, env, id);
  if (Number(memberId) === user.id) throw new HttpError(400, "use Leave to leave the group.");
  const removed = await db(env).prepare("DELETE FROM dm_group_members WHERE group_id = ? AND user_id = ?").bind(group.id, Number(memberId)).run();
  if (!wroteRow(removed)) throw new HttpError(404, "that member isn't in this group.");
  return json({ ok: true });
}

async function leave(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  const group = await requireGroup(env, id, user.id);
  const database = db(env);
  await database.batch([
    database.prepare("DELETE FROM dm_group_members WHERE group_id = ? AND user_id = ?").bind(group.id, user.id),
    // The last one out takes the group along, messages and pictures too.
    database.prepare("DELETE FROM dm_groups WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM dm_group_members WHERE group_id = ?1)").bind(group.id),
  ]);
  return json({ ok: true });
}

export const handleDmGroupRoutes = routesFrom([
  { path: /^\/api\/dm\/groups$/, POST: create },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})$/, GET: read, POST: send, PATCH: rename },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})\/read$/, POST: markRead },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})\/leave$/, POST: leave },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})\/members$/, POST: addMember },
  { path: /^\/api\/dm\/groups\/([0-9]{1,15})\/members\/([0-9]{1,15})$/, DELETE: removeMember },
]);
