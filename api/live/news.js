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

// What the live hub (hub.js) asks the database: what is new since the last
// look, who blocks whom, and who is online. The visibility rules
// (api/core/visibility.js) are part of the SQL, and no query reads a body:
// the hub only says THAT something is new, and pages ask the normal routes.
import { rows } from "../core/db.js";
import { publicRole } from "../core/roles.js";
import { ACTIVE_BAN_SQL, publicChainSql } from "../core/visibility.js";

// More new replies than this between two looks: the rest come with the next.
const REPLY_LIMIT = 200;
const FAN_OUT_LIMIT = 1_000;

// The highest id of each table, in the order CURSOR_NAMES lists them.
const CURSOR_TABLES = {
  posts: "posts", notifications: "notifications",
};
const CURSOR_SQL = "SELECT " + Object.entries(CURSOR_TABLES)
  .map(([name, table]) => `(SELECT COALESCE(MAX(id), 0) FROM ${table}) AS "${name}"`).join(", ");

// CROSS JOIN pins the order: the few new replies first, then what they answer.
const REPLY_SQL = `SELECT p.id, p.author_id, above.id AS parent, above.author_id AS parent_author,
    top.id AS root, top.author_id AS root_author, ${publicChainSql("p")} AS visible
  FROM posts p CROSS JOIN posts above ON above.id = p.parent_id LEFT JOIN posts top ON top.id = above.parent_id`;

const NEWS_SQL = {
  replies: `${REPLY_SQL} WHERE p.id > ? ORDER BY p.id LIMIT ${REPLY_LIMIT}`,
  bells: `SELECT DISTINCT user_id FROM notifications WHERE id > ? LIMIT ${FAN_OUT_LIMIT}`,
};

const readCursors = (row) => Object.fromEntries(Object.keys(CURSOR_TABLES).map((name) => [name, Number(row?.[name] ?? 0)]));

function shapeReply(row) {
  return {
    id: Number(row.id),
    parent: Number(row.parent),
    root: Number(row.root ?? row.parent),
    // Everyone who wrote a post on the way up, for the block check.
    authors: [row.author_id, row.parent_author, row.root_author].filter((id) => id !== null).map(Number),
    visible: Number(row.visible) === 1,
  };
}

// Where "new" starts for a hub that just woke up, plus the replies already
// waiting for an admin (they count as new once they're approved).
export async function startingPoint(database, heldLimit) {
  const [cursors, pending] = await database.batch([
    database.prepare(CURSOR_SQL),
    database.prepare("SELECT post_id FROM post_approvals WHERE status = 'pending' ORDER BY post_id DESC LIMIT ?").bind(heldLimit),
  ]);
  return {
    cursors: readCursors(cursors.results?.[0]),
    held: (pending.results ?? []).map((row) => Number(row.post_id)),
  };
}

// One batch, so the cursors and the rows come from the same moment. `held` are
// replies nobody could see last time; they're read again until someone can.
export async function readNews(database, since, held) {
  const statements = [
    database.prepare(CURSOR_SQL),
    database.prepare(NEWS_SQL.replies).bind(since.posts),
    database.prepare(NEWS_SQL.bells).bind(since.notifications),
  ];
  if (held.length > 0) {
    statements.push(database.prepare(`${REPLY_SQL} WHERE p.id IN (SELECT value FROM json_each(?)) ORDER BY p.id`).bind(JSON.stringify(held)));
  }
  const [now, fresh, bells, waiting = []] = (await database.batch(statements)).map(({ results }) => results ?? []);
  const cursors = readCursors(now[0]);
  // A full page means there may be more: carry on from its last reply.
  if (fresh.length === REPLY_LIMIT) cursors.posts = Number(fresh.at(-1).id);
  return {
    cursors,
    replies: [...waiting, ...fresh].map(shapeReply),
    bells: bells.map((row) => Number(row.user_id)),
  };
}

// Every block that touches one of these members, as id -> the ids they're
// apart from. A block counts both ways.
export async function blocksAround(database, members) {
  const found = await rows(database.prepare(
    `SELECT blocker_id, blocked_id FROM blocks WHERE blocker_id IN (SELECT value FROM json_each(?1))
     UNION SELECT blocker_id, blocked_id FROM blocks WHERE blocked_id IN (SELECT value FROM json_each(?1))`,
  ).bind(JSON.stringify([...new Set(members)])));
  const apart = new Map();
  for (const row of found) {
    const pair = [Number(row.blocker_id), Number(row.blocked_id)];
    for (const [from, to] of [pair, pair.toReversed()]) apart.set(from, new Set([...(apart.get(from) ?? []), to]));
  }
  return apart;
}

// Members who are invisible or banned are never online to anyone.
const ONLINE_SQL = `SELECT u.id, u.username, u.role FROM users u
  WHERE NOT EXISTS (SELECT 1 FROM presence p WHERE p.user_id = u.id AND p.invisible = 1)
    AND NOT ${ACTIVE_BAN_SQL("u.id")} AND u.id `;

const shapeMember = (row) => ({ id: Number(row.id), username: row.username, role: publicRole(row.role) });

// Members with an open live connection, plus the ones whose tabs still poll.
export async function readOnline(database, connected, seenSince) {
  const found = await rows(database.prepare(
    `SELECT u.id, u.username, u.role FROM presence here JOIN users u ON u.id = here.user_id
      WHERE here.invisible = 0 AND here.last_seen >= ?2 AND NOT ${ACTIVE_BAN_SQL("u.id")}
     UNION ${ONLINE_SQL} IN (SELECT value FROM json_each(?1)) ORDER BY 1`,
  ).bind(JSON.stringify(connected), seenSince));
  return found.map(shapeMember);
}

// The same rules for one member who just connected.
export async function readOnlineMember(database, userId) {
  const row = await database.prepare(`${ONLINE_SQL} = ?`).bind(userId).first();
  return row ? shapeMember(row) : null;
}
