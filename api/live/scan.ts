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

// What the live hub (hub.ts) reads from the database: "what is new since the
// last look?" and "who is online?". Everything here obeys the visibility law
// (api/core/visibility.ts) in SQL, and nothing reads a body: the hub only
// says THAT something is new, and the page asks the normal routes for it.
import type { ForumDb } from "../core/forum-db.ts";
import { ACTIVE_BAN_SQL, publicChainSql } from "../core/visibility.ts";
import { publicRole } from "../core/roles.ts";

export interface Cursors {
  readonly posts: number;
  readonly notifications: number;
  readonly lobby: number;
  readonly dms: number;
  readonly groups: number;
}

export interface NewReply {
  readonly id: number;
  readonly parent: number;
  readonly root: number;
  // Everyone who wrote a post on the way up, for the block check.
  readonly authors: readonly number[];
  readonly visible: boolean;
}

// One chat message's author, and who may hear about it (null = everyone).
export interface ChatSignal {
  readonly kind: "dm" | "lobby";
  readonly author: number;
  readonly to: readonly number[] | null;
}

export interface News {
  readonly cursors: Cursors;
  readonly replies: readonly NewReply[];
  readonly bells: readonly number[];
  readonly chats: readonly ChatSignal[];
}

export interface OnlineMember {
  readonly id: number;
  readonly username: unknown;
  readonly role: string;
}

type Row = Record<string, unknown>;

// More new replies than this between two looks: the rest come with the next one.
const REPLY_LIMIT = 200;
const FAN_OUT_LIMIT = 1_000;

const CURSOR_SQL = "SELECT (SELECT COALESCE(MAX(id), 0) FROM posts) AS posts, " +
  "(SELECT COALESCE(MAX(id), 0) FROM notifications) AS notifications, " +
  "(SELECT COALESCE(MAX(id), 0) FROM chat_messages) AS lobby, " +
  "(SELECT COALESCE(MAX(id), 0) FROM dm_messages) AS dms, " +
  "(SELECT COALESCE(MAX(id), 0) FROM dm_group_messages) AS groups_";

// CROSS JOIN pins the order: the few new rows first, then their ancestors.
const REPLY_SQL = "SELECT p.id, p.author_id, p1.id AS parent_id, p1.author_id AS parent_author, " +
  "p2.id AS root_id, p2.author_id AS root_author, " + publicChainSql("p") + " AS visible " +
  "FROM posts p CROSS JOIN posts p1 ON p1.id = p.parent_id LEFT JOIN posts p2 ON p2.id = p1.parent_id ";
const NEW_REPLIES_SQL = REPLY_SQL + "WHERE p.id > ? ORDER BY p.id LIMIT " + REPLY_LIMIT;
const HELD_REPLIES_SQL = REPLY_SQL + "WHERE p.id IN (SELECT value FROM json_each(?)) ORDER BY p.id";
const BELLS_SQL = "SELECT DISTINCT user_id FROM notifications WHERE id > ? LIMIT " + FAN_OUT_LIMIT;
const LOBBY_SQL = "SELECT DISTINCT c.user_id AS author FROM chat_messages c WHERE c.id > ? AND NOT " +
  ACTIVE_BAN_SQL("c.user_id") + " LIMIT " + REPLY_LIMIT;
const DMS_SQL = "SELECT DISTINCT m.user_id AS author, t.user_a, t.user_b FROM dm_messages m " +
  "JOIN dm_threads t ON t.id = m.thread_id WHERE m.id > ? AND NOT " + ACTIVE_BAN_SQL("m.user_id") +
  " LIMIT " + REPLY_LIMIT;
const GROUPS_SQL = "SELECT DISTINCT m.user_id AS author, gm.user_id AS member FROM dm_group_messages m " +
  "JOIN dm_group_members gm ON gm.group_id = m.group_id WHERE m.id > ? AND NOT " + ACTIVE_BAN_SQL("m.user_id") +
  " LIMIT " + FAN_OUT_LIMIT;
const PENDING_SQL = "SELECT post_id FROM post_approvals WHERE status = 'pending' ORDER BY post_id DESC LIMIT ?";

function cursorsOf(row: Row | undefined): Cursors {
  return {
    posts: Number(row?.posts ?? 0), notifications: Number(row?.notifications ?? 0), lobby: Number(row?.lobby ?? 0),
    dms: Number(row?.dms ?? 0), groups: Number(row?.groups_ ?? 0),
  };
}

function replyOf(row: Row): NewReply {
  const parent = Number(row.parent_id);
  return {
    id: Number(row.id), parent,
    root: row.root_id === null ? parent : Number(row.root_id),
    authors: [row.author_id, row.parent_author, row.root_author].filter((id) => id !== null).map(Number),
    visible: Number(row.visible) === 1,
  };
}

// Where "new" starts for a hub that has just woken up with nobody connected,
// plus the replies already waiting for an admin.
export async function startingPoint(db: ForumDb, heldLimit: number): Promise<{ cursors: Cursors; held: number[] }> {
  const [cursors, pending] = await db.batch<Row>([db.prepare(CURSOR_SQL), db.prepare(PENDING_SQL).bind(heldLimit)]);
  return { cursors: cursorsOf(cursors?.results?.[0]), held: (pending?.results ?? []).map((row) => Number(row.post_id)) };
}

// One batch, so the cursors and the rows come from the same moment.
export async function readNews(db: ForumDb, since: Cursors, held: readonly number[]): Promise<News> {
  const statements = [
    db.prepare(CURSOR_SQL),
    db.prepare(NEW_REPLIES_SQL).bind(since.posts),
    db.prepare(BELLS_SQL).bind(since.notifications),
    db.prepare(LOBBY_SQL).bind(since.lobby),
    db.prepare(DMS_SQL).bind(since.dms),
    db.prepare(GROUPS_SQL).bind(since.groups),
    ...(held.length > 0 ? [db.prepare(HELD_REPLIES_SQL).bind(JSON.stringify(held))] : []),
  ];
  const [now, fresh, bells, lobby, dms, groups, waiting] = (await db.batch<Row>(statements)).map((result) => result.results ?? []);
  const cursors = cursorsOf(now?.[0]);
  const replies = (fresh ?? []).map(replyOf);
  return {
    // A full page means there may be more: carry on from its last reply.
    cursors: replies.length === REPLY_LIMIT ? { ...cursors, posts: replies.at(-1)?.id ?? cursors.posts } : cursors,
    replies: [...(waiting ?? []).map(replyOf), ...replies],
    bells: (bells ?? []).map((row) => Number(row.user_id)),
    chats: [
      ...(lobby ?? []).map((row): ChatSignal => ({ kind: "lobby", author: Number(row.author), to: null })),
      ...(dms ?? []).map((row): ChatSignal => ({ kind: "dm", author: Number(row.author), to: [Number(row.user_a), Number(row.user_b)] })),
      ...(groups ?? []).map((row): ChatSignal => ({ kind: "dm", author: Number(row.author), to: [Number(row.member)] })),
    ],
  };
}

// Block pairs that touch any of these members, looked up from either side.
export type BlockPairs = ReadonlyMap<number, ReadonlySet<number>>;

function pairsOf(rows: readonly Row[]): BlockPairs {
  const pairs = new Map<number, Set<number>>();
  const add = (from: number, to: number): void => {
    const known = pairs.get(from);
    if (known) known.add(to);
    else pairs.set(from, new Set([to]));
  };
  for (const row of rows) {
    add(Number(row.blocker_id), Number(row.blocked_id));
    add(Number(row.blocked_id), Number(row.blocker_id));
  }
  return pairs;
}

export async function blockPairs(db: ForumDb, members: Iterable<number>): Promise<BlockPairs> {
  const ids = JSON.stringify([...new Set(members)]);
  const result = await db.prepare(
    "SELECT blocker_id, blocked_id FROM blocks WHERE blocker_id IN (SELECT value FROM json_each(?1)) " +
    "UNION SELECT blocker_id, blocked_id FROM blocks WHERE blocked_id IN (SELECT value FROM json_each(?1))",
  ).bind(ids).all<Row>();
  return pairsOf(result.results ?? []);
}

// The roster GET /api/presence shows (api/chat.ts), before the per-viewer
// block filter: members with an open live connection, plus members whose
// tabs still poll. Invisible and banned members are never in it.
const ONLINE_SQL = "SELECT u.id, u.username, u.role FROM users u " +
  "WHERE NOT EXISTS (SELECT 1 FROM presence p WHERE p.user_id = u.id AND p.invisible = 1) " +
  "AND NOT " + ACTIVE_BAN_SQL("u.id") + " AND u.id ";

const onlineMember = (row: Row): OnlineMember => ({
  id: Number(row.id), username: row.username, role: publicRole(String(row.role ?? "")),
});

export async function readOnline(db: ForumDb, connected: readonly number[], windowSeconds: number): Promise<OnlineMember[]> {
  const result = await db.prepare(
    ONLINE_SQL + "IN (SELECT value FROM json_each(?1) " +
    "UNION SELECT user_id FROM presence WHERE invisible = 0 AND last_seen >= ?2) ORDER BY u.id",
  ).bind(JSON.stringify(connected), Math.floor(Date.now() / 1000) - windowSeconds).all<Row>();
  return (result.results ?? []).map(onlineMember);
}

// The same rules for one member who just connected.
export async function readJoiner(db: ForumDb, userId: number): Promise<OnlineMember | null> {
  const row = await db.prepare(ONLINE_SQL + "= ?").bind(userId).first<Row>();
  return row ? onlineMember(row) : null;
}
