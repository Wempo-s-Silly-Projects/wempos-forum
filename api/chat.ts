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

// Chat widget API (chat-widget-backend lane): the 1:1 DM surface on the
// existing dm_threads/dm_messages tables (migration 0032 + the 0038 unread
// counters) and the presence heartbeat/roster on the same migration's
// v3.1 presence table — ZERO new migrations. Presence is "online or not": a 300s window
// over last_seen, invisible members heartbeating but never listed, and no
// last_seen timestamp ever leaving the roster. DMs follow the wall's rules:
// word-filtered at intake, ban-hidden at read time, block-pair gated both
// directions, and the unread counters are the canonical thread row's own —
// a send bumps the OTHER side, a read zeroes the viewer's own.
import { wroteRow } from "./core/write-result.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertCanPublish, assertNoUnackedWarning, assertNotBanned, readSession, requireSignedInRead, requireStaff, requireUser } from "./core/auth.ts";
import { blockPairExists, viewerBlockFilterSql } from "./core/blocks.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";
import { nowSeconds } from "./core/crypto.ts";
import { liveMemberIds, pokeLiveHub } from "./live/live.ts";
import { executionContextFor } from "./search-index.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { normalizeBodyText } from "./core/text.ts";
import { bodyCapFor, jsonBytesFor, publicRole } from "./core/roles.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { mentionFanOutStatements } from "./mentions.ts";
import { chatMentionLabel, unreadCount } from "./notifications.ts";
import { assertKidDmPair, assertKidText, assertNotKidAccount } from "./core/kid-limits.ts";
import { listViewerGroups, parseGroupCursor, readDmMessageBody, viewerGroupUnread } from "./dm-groups.ts";
import { DM_THREAD_LIST_LIMIT } from "../constants.ts";
import { dmReactionsForPage } from "./dm-reactions.ts";
import { scheduleAiMentionReplies } from "./ai/mention-replies.ts";
import { scheduleDmPush } from "./push.ts";
import { scheduleWemposClaudeAutoModReview } from "./automod.ts";
import { scheduleClefSort } from "./ai/clef-sorter.ts";

// Lobby stream (old-ui-return lane): the retired public "Let's chat" surface
// that rode migration 0032's chat_messages table comes back with the old UI —
// the shapes below are the pre-7b4d844 handler's verbatim (poll keys, gate
// order, fan-out-on-best-effort, staff delete), re-keyed onto today's auth
// idioms with no new tables.
const LOBBY_PRESENCE_WINDOW_SECONDS = 180;
const LOBBY_CHAT_PAGE_LIMIT = 50;
const LOBBY_CHAT_MAX_CHARS = 500;
const LOBBY_ONLINE_ROSTER_LIMIT = 60;

// Read-time active-ban filter for lobby chat rows: the old file's predicate,
// keyed on chat_messages.user_id (posts' banFilterSql keys on author_id).
const LOBBY_CHAT_BAN_FILTER_SQL =
  "NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = c.user_id " +
  "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > " +
  "CAST(strftime('%s','now') AS INTEGER)))";

const LOBBY_CHAT_SELECT =
  "SELECT c.id, c.body, c.created_at, c.user_id AS author_id, " +
  "u.username AS author_username, u.role AS author_role " +
  "FROM chat_messages c JOIN users u ON u.id = c.user_id ";

type Row = Readonly<Record<string, unknown>>;
type Viewer = { readonly id?: unknown; readonly role?: unknown } | null | undefined;
// Who a lobby line is written as: a member session, the bot, or an MCP agent.
// role: the PUBLIC role when the author is a signed-in session (staff get the
// staff cap); bots and MCP agents pass none and keep the member cap.
type LobbyAuthor = { readonly id: unknown; readonly username: unknown; readonly role?: unknown };

function publicChatMessage(row: Row) {
  return {
    id: Number(row.id),
    body: row.body,
    createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    author: {
      id: Number(row.author_id),
      username: row.author_username,
      // Mapped public role ('owner'/'admin'), null for members.
      role: row.author_role ? publicRole(String(row.author_role ?? "")) : null,
    },
  };
}

// Shared lobby cores (lobby-mcp-tools lane): the poll's message read and
// online count, and the send's post-gate half, used verbatim by the routes
// below and by the MCP lobby_read / lobby_post tools (api/mcp.ts). Callers
// own the auth, ban, and rate-limit gates.

// Messages after the cursor (oldest-first, up to limit), or the newest
// `limit` when after is null — re-ordered oldest-first for append rendering.
// Wave 40: a signed-in non-staff viewer never reads a block-paired member's
// lines (either direction); guests and staff read every unbanned line.
async function lobbyMessageRows(db: ForumDb, after: number | null, limit: number, viewer: Viewer = null): Promise<Row[]> {
  const blocks = viewerBlockFilterSql(viewer, "c.user_id");
  const blockBinds = blocks ? [viewer?.id, viewer?.id] : [];
  const rows = after === null
    ? (await db.prepare(
      LOBBY_CHAT_SELECT + "WHERE " + LOBBY_CHAT_BAN_FILTER_SQL + blocks + " ORDER BY c.id DESC LIMIT ?",
    ).bind(...blockBinds, limit).all()).results || []
    : (await db.prepare(
      LOBBY_CHAT_SELECT + "WHERE c.id > ? AND " + LOBBY_CHAT_BAN_FILTER_SQL + blocks +
      " ORDER BY c.id ASC LIMIT ?",
    ).bind(after, ...blockBinds, limit).all()).results || [];
  return after === null ? rows.slice().reverse() : rows;
}

// Online = a heartbeat inside the window, or an open live connection (those
// tabs send no heartbeat, api/live/). Binds the window start, then liveBind.
const onlineSql = (table: string, compare: ">" | ">=", live: readonly number[]): string =>
  live.length === 0 ? `${table}.last_seen ${compare} ?`
    : `(${table}.last_seen ${compare} ? OR ${table}.user_id IN (SELECT value FROM json_each(?)))`;
const liveBind = (live: readonly number[]): string[] => (live.length === 0 ? [] : [JSON.stringify(live)]);

// The visible online count: presence window, invisible excluded, banned excluded.
async function lobbyOnlineCount(db: ForumDb, live: readonly number[] = []) {
  const onlineRow = await db.prepare(
    "SELECT COUNT(*) AS online FROM presence WHERE invisible = 0 AND " + onlineSql("presence", ">", live) + " " +
    "AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = presence.user_id AND b.revoked_at IS NULL " +
    "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER)))",
  ).bind(nowSeconds() - LOBBY_PRESENCE_WINDOW_SECONDS, ...liveBind(live)).first();
  return Number(onlineRow?.online || 0);
}

// The send after its gates: 500-char cap, word filter, insert, re-select the
// stored row, then best-effort @mention fan-out. Returns the stored row.
async function insertLobbyMessage(env: Env, user: LobbyAuthor, rawBody: unknown) {
  const message = applyWordFilter(
    String(normalizeBodyText(rawBody) ?? "").trim().slice(0, bodyCapFor(user.role, LOBBY_CHAT_MAX_CHARS)),
    filterWords(env),
  );
  if (!message) throw new HttpError(400, "write a message first!");
  const result = await forumDb(env).prepare(
    "INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, ?, ?)",
  ).bind(user.id, message, nowSeconds()).run();
  const row = await forumDb(env).prepare(
    LOBBY_CHAT_SELECT + "WHERE c.id = ? LIMIT 1",
  ).bind(Number(result.meta?.last_row_id)).first();
  try {
    const mentionStatements = await mentionFanOutStatements(forumDb(env), message, {
      actorId: user.id, now: nowSeconds(),
      actorUsername: user.username,
      label: chatMentionLabel(String(user.username)),
      kind: "chat_mention",
    });
    if (mentionStatements.length > 0) await forumDb(env).batch(mentionStatements);
  } catch {
    // Mentions never fail the send.
  }
  return row;
}

const DM_MAX_BODY_CHARS = 1000;
const DM_MESSAGE_PAGE_LIMIT = 50;
const DM_PREVIEW_MAX_CHARS = 80;
const PRESENCE_WINDOW = 300;

// INSERT OR IGNORE rides the UNIQUE(user_a, user_b) pair: the open-or-return
// replay inserts ZERO rows and the by-pair lookup re-serves the same thread.
const DM_THREAD_OPEN_SQL =
  "INSERT OR IGNORE INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)";
const DM_THREAD_FIND_SQL =
  "SELECT id, user_a, user_b FROM dm_threads WHERE user_a = ? AND user_b = ? ORDER BY id LIMIT 1";

// Read-time active-ban filter for dm rows: the wall's predicate, keyed on the
// message AUTHOR (m.user_id) — read-time only, so an unban restores the
// message without any write.
const DM_BAN_FILTER_SQL =
  "NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = m.user_id " +
  "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > " +
  "CAST(strftime('%s','now') AS INTEGER)))";

// Wave 40: a block pair (either direction) hides the paired member's
// messages at read time too, as group reads already do. Binds the viewer
// id twice.
const DM_BLOCK_FILTER_SQL =
  "NOT EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = ? AND bk.blocked_id = m.user_id) " +
  "OR (bk.blocked_id = ? AND bk.blocker_id = m.user_id))";
const DM_VISIBLE_MESSAGE_SQL = DM_BAN_FILTER_SQL + " AND " + DM_BLOCK_FILTER_SQL;

// Visible unread per 1:1 thread (the visibility law on the counters, as
// group DMs do it): the stored counter says how many of the newest messages
// by anyone but the viewer are unread, which includes an invited assistant's
// replies; only those the viewer may see count. Threads with a zero counter
// are skipped. Binds the viewer id six times.
const DM_VISIBLE_UNREAD_SQL =
  "SELECT r.thread_id, SUM(r.visible) AS unread FROM (" +
  "SELECT m.thread_id, (" + DM_VISIBLE_MESSAGE_SQL + ") AS visible, " +
  "ROW_NUMBER() OVER (PARTITION BY m.thread_id ORDER BY m.id DESC) AS rn " +
  "FROM dm_messages m WHERE m.user_id <> ? AND m.thread_id IN (SELECT id FROM dm_threads WHERE " +
  "(user_a = ? AND unread_a > 0) OR (user_b = ? AND unread_b > 0))) r " +
  "JOIN dm_threads t ON t.id = r.thread_id " +
  "WHERE r.rn <= (CASE WHEN t.user_a = ? THEN t.unread_a ELSE t.unread_b END) " +
  "GROUP BY r.thread_id";

async function visibleDmUnreadMap(db: ForumDb, viewerId: unknown): Promise<Map<number, number>> {
  const rows = (await db.prepare(DM_VISIBLE_UNREAD_SQL).bind(...Array(6).fill(viewerId)).all()).results || [];
  return new Map(rows.map((row: Row): [number, number] => [Number(row.thread_id), Number(row.unread)]));
}

// Bind order: thread id, viewer, viewer.
const DM_MESSAGES_SELECT_SQL =
  "SELECT m.id, m.body, m.user_id, m.created_at, u.username AS author_username " +
  "FROM dm_messages m JOIN users u ON u.id = m.user_id " +
  "WHERE m.thread_id = ? AND " + DM_VISIBLE_MESSAGE_SQL;
const DM_OLDER_PAGES_SQL = " AND m.id < ? ";
const DM_MESSAGES_TAIL_SQL =
  " ORDER BY m.id DESC LIMIT " + DM_MESSAGE_PAGE_LIMIT;

// The heartbeat: last_seen moves every ping; the invisible flag follows the
// body only when the body carries one — the flag arm writes the body's value,
// the flag-less arm moves only last_seen and leaves the stored setting alone
// (a fresh member's insert lands on the column's 0 default).
const PRESENCE_UPSERT_SQL =
  "INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, ?) " +
  "ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen, " +
  "invisible = excluded.invisible";
const PRESENCE_KEEP_SQL =
  // default_hide_presence (D8) only picks a brand-new row's flag.
  "INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, " +
  "EXISTS (SELECT 1 FROM site_settings WHERE key = 'setting.default_hide_presence' AND value = 'true')) " +
  "ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen";
const presenceSelectSql = (live: readonly number[]): string =>
  "SELECT u.id, u.username, u.role FROM presence p JOIN users u ON u.id = p.user_id " +
  "WHERE p.invisible = 0 AND " + onlineSql("p", ">=", live) + " " +
  // Wave 39: actively-banned members drop at read time, like the lobby count
  // (expired/revoked bans don't count; an unban restores with no write).
  "AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = p.user_id AND b.revoked_at IS NULL " +
  "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))) ";
const PRESENCE_ORDER_SQL = "ORDER BY u.id";

function isoTime(seconds: unknown): string {
  return new Date(Number(seconds) * 1000).toISOString();
}

function threadParticipant(row: Row, viewerId: unknown): boolean {
  return Number(row.user_a) === Number(viewerId) || Number(row.user_b) === Number(viewerId);
}

function otherMember(row: Row, viewerId: unknown) {
  return Number(row.user_a) === Number(viewerId)
    ? { id: Number(row.user_b), username: row.b_username, role: publicRole(String(row.b_role ?? "")) }
    : { id: Number(row.user_a), username: row.a_username, role: publicRole(String(row.a_role ?? "")) };
}

function dmMessageShape(row: Row, viewerId: unknown) {
  return {
    id: Number(row.id),
    body: row.body,
    authorId: Number(row.user_id),
    authorUsername: row.author_username,
    mine: Number(row.user_id) === Number(viewerId),
    createdAt: isoTime(row.created_at),
  };
}

// The roster read GET /api/presence answers, shared with the folded
// heartbeat below. Guests read; the window and the invisible flag live
// entirely in the statement, and the payload carries roles but never a
// last_seen timestamp. Wave 5.10: a signed-in non-staff viewer never sees a
// block-paired member online (both directions; guests and staff bind nothing
// extra).
async function readPresenceRoster(env: Env, viewer: Parameters<typeof viewerBlockFilterSql>[0]) {
  const blocks = viewerBlockFilterSql(viewer, "p.user_id");
  const now = nowSeconds();
  const live = await liveMemberIds(env);
  const rows = (await forumDb(env).prepare(presenceSelectSql(live) + blocks.trim() + " " + PRESENCE_ORDER_SQL)
    .bind(now - PRESENCE_WINDOW, ...liveBind(live), ...(blocks ? [viewer?.id, viewer?.id] : [])).all()).results || [];
  return {
    now,
    online: rows.map((row) => ({
      id: Number(row.id), username: row.username, role: publicRole(String(row.role ?? "")),
    })),
  };
}

// POST /api/presence — the heartbeat. Signed-in only: a guest has no
// presence to keep alive. Request budget (docs/request-budget.md): with
// { roster: true } the answer also carries the roster, read BEFORE the
// heartbeat writes — exactly what the old client's GET (sent just before
// this POST) saw — so a signed-in tab makes one request a minute, not two.
// Any other roster value is ignored and the answer stays { ok, invisible }.
async function handlePresenceWriteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/presence" || method !== "POST") return null;
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  let invisible = null;
  if (body.invisible !== undefined) {
    invisible = body.invisible === true || body.invisible === 1 ? 1 :
      body.invisible === false || body.invisible === 0 ? 0 : null;
    if (invisible === null) throw new HttpError(400, "that presence flag is not valid.");
  }
  const roster = body.roster === true ? await readPresenceRoster(env, session.user) : null;
  const reply = (ack: { ok: true; invisible: number }) => json(roster ? { ...ack, ...roster } : ack);
  // Wave 40 F2: an actively-banned member keeps no presence row (every read
  // already hides them); the ping answers without writing.
  const banned = await forumDb(env).prepare(
    "SELECT 1 AS banned WHERE " + ACTIVE_BAN_SQL("?"),
  ).bind(session.user.id).first();
  if (banned) return reply({ ok: true, invisible: invisible ?? 0 });
  if (invisible !== null) {
    await forumDb(env).prepare(PRESENCE_UPSERT_SQL)
      .bind(session.user.id, nowSeconds(), invisible).run();
    // Live tabs and new visitors see the choice at once.
    const poke = pokeLiveHub(env, true, Number(session.user.id));
    if (poke) executionContextFor(request)?.waitUntil?.(poke);
    return reply({ ok: true, invisible });
  }
  await forumDb(env).prepare(PRESENCE_KEEP_SQL)
    .bind(session.user.id, nowSeconds()).run();
  const row = await forumDb(env).prepare(
    "SELECT invisible FROM presence WHERE user_id = ? LIMIT 1",
  ).bind(session.user.id).first();
  if (!row) throw new Error("the presence row could not be read back");
  return reply({ ok: true, invisible: Number(row.invisible) });
}

// GET /api/presence — the roster (readPresenceRoster above).
async function handlePresenceReadRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/presence" || method !== "GET") return null;
  const session = await readSession(request, env);
  const viewer = session && session.user ? session.user : null;
  return json(await readPresenceRoster(env, viewer));
}

// The viewer's whole DM unread total (every 1:1 thread and every group, not
// just the listed pages), under the visibility law: a message whose author
// is actively banned or block-paired with the viewer (the other member or an
// invited assistant) counts zero. The lobby read and the thread list both carry it
// as dmUnread, so the widget badge never depends on which pages are loaded.
async function viewerDmUnread(db: ForumDb, viewerId: unknown): Promise<number> {
  let total = 0;
  for (const unread of (await visibleDmUnreadMap(db, viewerId)).values()) total += unread;
  return total + await viewerGroupUnread(db, viewerId);
}

// GET /api/dm/threads — the signed-in member's thread list, newest activity
// first (a thread with no messages sorts last), capped at the newest
// DM_THREAD_LIST_LIMIT. The preview (and its time and the sort) read the
// newest dm_messages row the viewer may see (wave 40: banned or block-paired
// authors skipped, as the thread read does). ?before=<group cursor>
// asks for the next page of groups only (threads come back empty).
async function handleThreadListRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/dm/threads" || method !== "GET") return null;
  const session = await requireSignedInRead(request, env);
  const viewerId = session.user.id;
  const cursor = parseGroupCursor(url.searchParams.get("before"));
  if (cursor) {
    const page = await listViewerGroups(env, viewerId, cursor);
    return json({ groups: page.groups, groupsCursor: page.cursor, threads: [] });
  }
  const rows = (await forumDb(env).prepare(
    "SELECT t.id, t.user_a, t.user_b, t.unread_a, t.unread_b, " +
    "u.username AS other_username, u.role AS other_role, " +
    "(SELECT m.body FROM dm_messages m WHERE m.thread_id = t.id AND " + DM_VISIBLE_MESSAGE_SQL +
    " ORDER BY m.id DESC LIMIT 1) AS last_body, " +
    "(SELECT m.created_at FROM dm_messages m WHERE m.thread_id = t.id AND " + DM_VISIBLE_MESSAGE_SQL +
    " ORDER BY m.id DESC LIMIT 1) AS last_at " +
    "FROM dm_threads t JOIN users u ON u.id = " +
    "(CASE WHEN t.user_a = ? THEN t.user_b ELSE t.user_a END) " +
    "WHERE t.user_a = ? OR t.user_b = ? " +
    "ORDER BY (SELECT m.id FROM dm_messages m WHERE m.thread_id = t.id AND " + DM_VISIBLE_MESSAGE_SQL +
    " ORDER BY m.id DESC LIMIT 1) DESC LIMIT " + DM_THREAD_LIST_LIMIT,
  ).bind(...Array(9).fill(viewerId)).all()).results || [];
  // v4.7: the viewer's group DMs ride the same response (additive key), so
  // the widget's one probe paints both kinds of conversation.
  const page = await listViewerGroups(env, viewerId);
  const unreadByThread = await visibleDmUnreadMap(forumDb(env), viewerId);
  return json({
    dmUnread: await viewerDmUnread(forumDb(env), viewerId),
    groups: page.groups,
    groupsCursor: page.cursor,
    threads: rows.map((row) => {
      const preview = String(row.last_body ?? "").trim();
      const viewerIsUserA = Number(row.user_a) === Number(viewerId);
      return {
        id: Number(row.id),
        other: viewerIsUserA
          ? { id: Number(row.user_b), username: row.other_username, role: publicRole(String(row.other_role ?? "")) }
          : { id: Number(row.user_a), username: row.other_username, role: publicRole(String(row.other_role ?? "")) },
        unread: unreadByThread.get(Number(row.id)) ?? 0,
        lastMessageAt: row.last_at ? isoTime(row.last_at) : null,
        lastMessagePreview: preview.length > DM_PREVIEW_MAX_CHARS
          ? preview.slice(0, DM_PREVIEW_MAX_CHARS) : preview,
      };
    }),
  });
}

// GET /api/dm/threads/:id — one thread with its newest 50 messages (newest
// first); ?after=<id> walks OLDER pages for scrollback. Messages by an
// actively-banned author vanish at read time.
async function handleThreadReadRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/dm\/threads\/([0-9]{1,15})$/);
  if (!match || method !== "GET") return null;
  const session = await requireSignedInRead(request, env);
  const viewerId = session.user.id;
  const threadId = Number(match[1]);
  const row = await loadThreadRow(env, threadId);
  if (!threadParticipant(row, viewerId)) {
    throw new HttpError(403, "that conversation isn't available.");
  }
  const after = Number(url.searchParams.get("after") || 0);
  const older = Number.isInteger(after) && after > 0;
  const statement = DM_MESSAGES_SELECT_SQL + (older ? DM_OLDER_PAGES_SQL : "") +
    DM_MESSAGES_TAIL_SQL;
  const bound = older
    ? forumDb(env).prepare(statement).bind(threadId, viewerId, viewerId, after)
    : forumDb(env).prepare(statement).bind(threadId, viewerId, viewerId);
  const rows = (await bound.all()).results || [];
  // Wave 40: the other member is actively banned or block-paired, so all
  // their messages (and reactions) are hidden. Unread uses the same visible
  // count as the thread list.
  const otherId = otherMember(row, viewerId).id;
  const otherHidden = await forumDb(env).prepare(
    "SELECT 1 AS hidden WHERE " + ACTIVE_BAN_SQL("?") + " OR EXISTS (SELECT 1 FROM blocks bk WHERE " +
    "(bk.blocker_id = ? AND bk.blocked_id = ?) OR (bk.blocked_id = ? AND bk.blocker_id = ?))",
  ).bind(otherId, viewerId, otherId, viewerId, otherId).first();
  // v5.44: the page's reactions in one grouped query (participants only —
  // the participant gate above already refused everyone else).
  const reactions = await dmReactionsForPage(forumDb(env), {
    threadId, viewerId, messageIds: rows.map((message) => Number(message.id)), otherHidden: Boolean(otherHidden),
  });
  return json({
    id: Number(row.id),
    other: otherMember(row, viewerId),
    unread: (await visibleDmUnreadMap(forumDb(env), viewerId)).get(threadId) ?? 0,
    messages: rows.map((message) => ({ ...dmMessageShape(message, viewerId), reactions: reactions.get(Number(message.id)) })),
  });
}

function loadThreadRow(env: Env, threadId: unknown): Promise<Row> {
  return forumDb(env).prepare(
    "SELECT t.id, t.user_a, t.user_b, t.unread_a, t.unread_b, " +
    "ua.username AS a_username, ua.role AS a_role, " +
    "ub.username AS b_username, ub.role AS b_role " +
    "FROM dm_threads t JOIN users ua ON ua.id = t.user_a " +
    "JOIN users ub ON ub.id = t.user_b WHERE t.id = ? LIMIT 1",
  ).bind(threadId).first().then((row: Row | null) => {
    if (!row) throw new HttpError(404, "that conversation doesn't exist.");
    return row;
  });
}

// POST /api/dm/threads/:id — the send. Gates mirror the wall's intake order:
// auth, ban, rate, existence, participant, block pair, word filter, then the
// insert and exactly one unread bump on the opposite side.
async function handleThreadSendRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/dm\/threads\/([0-9]{1,15})$/);
  if (!match || method !== "POST") return null;
  const session = await requireUser(request, env);
  const viewerId = session.user.id;
  const threadId = Number(match[1]);
  const row = await loadThreadRow(env, threadId);
  if (!threadParticipant(row, viewerId)) {
    throw new HttpError(403, "that conversation isn't available.");
  }
  await assertCanPublish(env, viewerId);
  await rateLimit(request, env, "write");
  if (await blockPairExists(env, viewerId,
    Number(row.user_a) === Number(viewerId) ? Number(row.user_b) : Number(row.user_a))) {
    throw new HttpError(403, "that conversation isn't available.");
  }
  await assertKidDmPair(env, viewerId, [Number(row.user_a), Number(row.user_b)]);
  const message = readDmMessageBody(env, (await readJson(request, jsonBytesFor(session.user.role))).body,
    bodyCapFor(session.user.role, DM_MAX_BODY_CHARS));
  await assertKidText(env, viewerId, message);
  const result = await forumDb(env).prepare(
    "INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (?, ?, ?, ?)",
  ).bind(threadId, viewerId, message, nowSeconds()).run();
  const bumpColumn = Number(row.user_a) === Number(viewerId) ? "unread_b" : "unread_a";
  await forumDb(env).prepare(
    "UPDATE dm_threads SET " + bumpColumn + " = " + bumpColumn +
    " + 1 WHERE id = ?",
  ).bind(threadId).run();
  void scheduleAiMentionReplies(env, request, { kind: "dm", id: Number(result.meta?.last_row_id), body: message });
  void scheduleDmPush(env, request, { senderId: Number(viewerId), senderUsername: session.user.username, threadId, body: message });
  return json({
    message: {
      id: Number(result.meta?.last_row_id),
      body: message,
      authorId: viewerId,
      authorUsername: session.user.username,
      mine: true,
      createdAt: isoTime(nowSeconds()),
    },
  }, 201);
}

// POST /api/dm/threads/:id/read — zero the viewer's own counter; the WHERE
// keeps the update a no-op for the other side's counter by construction.
async function handleThreadReadMarkRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/dm\/threads\/([0-9]{1,15})\/read$/);
  if (!match || method !== "POST") return null;
  const session = await requireUser(request, env);
  const viewerId = session.user.id;
  const threadId = Number(match[1]);
  const row = await loadThreadRow(env, threadId);
  if (!threadParticipant(row, viewerId)) {
    throw new HttpError(403, "that conversation isn't available.");
  }
  const column = Number(row.user_a) === Number(viewerId) ? "unread_a" : "unread_b";
  await forumDb(env).prepare(
    "UPDATE dm_threads SET " + column + " = 0 WHERE id = ?",
  ).bind(threadId).run();
  return json({ ok: true });
}

// POST /api/dm/threads — open-or-return on the canonical (MIN(id), MAX(id))
// pair. INSERT OR IGNORE against the UNIQUE pair, then the by-pair lookup
// answers either arm.
async function handleThreadOpenRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/dm/threads" || method !== "POST") return null;
  const session = await requireUser(request, env);
  const viewerId = session.user.id;
  // Same ban refusal as the send route: a banned account must not land in
  // anyone's thread list by opening an (empty) conversation.
  await assertNotBanned(env, viewerId);
  await assertNoUnackedWarning(env, viewerId);
  await rateLimit(request, env, "write");
  const body = await readJson(request);
  // Accept EITHER {userId} OR {username}: the username resolves through the
  // users table's normalized key (trim + lowercase, the session.mjs idiom),
  // never raw text.
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  let target;
  if (username) {
    target = await forumDb(env).prepare(
      "SELECT id, username, role FROM users WHERE username_key = ? LIMIT 1",
    ).bind(username).first();
    if (!target) throw new HttpError(400, "that member doesn't exist.");
  } else {
    target = null;
  }
  const targetId = target ? Number(target.id) : Number(body.userId);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    throw new HttpError(400, "that member doesn't exist.");
  }
  if (targetId === viewerId) {
    throw new HttpError(400, "you can't message yourself, silly.");
  }
  if (!target) {
    target = await forumDb(env).prepare(
      "SELECT id, username, role FROM users WHERE id = ? LIMIT 1",
    ).bind(targetId).first();
    if (!target) throw new HttpError(400, "that member doesn't exist.");
  }
  if (await blockPairExists(env, viewerId, targetId)) {
    throw new HttpError(403, "that conversation isn't available.");
  }
  await assertKidDmPair(env, viewerId, [targetId]);
  const userA = Math.min(viewerId, targetId);
  const userB = Math.max(viewerId, targetId);
  await forumDb(env).prepare(DM_THREAD_OPEN_SQL)
    .bind(userA, userB, nowSeconds()).run();
  const row = await forumDb(env).prepare(DM_THREAD_FIND_SQL)
    .bind(userA, userB).first();
  if (!row) throw new Error("the conversation row could not be read back");
  return json({
    id: Number(row.id),
    other: { id: Number(target.id), username: target.username, role: publicRole(String(target.role ?? "")) },
  });
}

// The lobby poll: messages after the cursor (newest 50 when absent) plus the
// online count and roster, so one request keeps both halves of the panel
// fresh. Public — guests read the lobby; sending requires a session. The
// signed-in extras (dm/bell unread totals) ride the SAME response, so the
// global poll keeps both badges fresh with no extra requests. Guests get
// zeros. Verbatim the retired handler's shape.
async function handleLobbyChatReadRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/chat" || method !== "GET") return null;
  const db = forumDb(env);
  const afterRaw = url.searchParams.get("after");
  let after = null;
  if (afterRaw !== null && afterRaw !== "") {
    if (!/^[0-9]{1,15}$/.test(afterRaw)) throw new HttpError(400, "that chat cursor is invalid.");
    after = Number(afterRaw);
  }
  const session = await readSession(request, env).catch(() => null);
  const messages = await lobbyMessageRows(db, after, LOBBY_CHAT_PAGE_LIMIT, session?.user || null);
  const live = await liveMemberIds(env);
  const online = await lobbyOnlineCount(db, live);
  // Who's online: the same window, naming the visible (non-lurking) members
  // so the lobby can list them. Invisible members stay off the list, exactly
  // matching the count; the count itself is uncapped, the roster is not.
  // Wave 5.10: block-paired members drop from the roster both ways (the
  // anonymous count stays a plain total).
  const rosterBlocks = viewerBlockFilterSql(session?.user || null, "u.id");
  const onlineMemberRows = (await db.prepare(
    "SELECT p.user_id AS id, u.username, u.role " +
    "FROM presence p JOIN users u ON u.id = p.user_id " +
    "WHERE p.invisible = 0 AND " + onlineSql("p", ">", live) + " " +
    "AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = u.id AND b.revoked_at IS NULL " +
    "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER)))" + rosterBlocks +
    " ORDER BY u.username LIMIT " + LOBBY_ONLINE_ROSTER_LIMIT,
  ).bind(nowSeconds() - LOBBY_PRESENCE_WINDOW_SECONDS, ...liveBind(live),
    ...(rosterBlocks ? [session?.user?.id, session?.user?.id] : [])).all()).results || [];
  let dmUnread = 0;
  let bellUnread = 0;
  if (session && session.user) {
    dmUnread = await viewerDmUnread(db, session.user.id);
    // Wave 40: the same visible-row count as the bell and GET /api/session.
    bellUnread = await unreadCount(env, session.user.id, session.user.role);
  }
  return json({
    messages: messages.map(publicChatMessage),
    // lastId drives the next poll's cursor; 0 when the stream is empty.
    lastId: messages.length ? Number(messages[messages.length - 1]?.id) : (after || 0),
    online,
    onlineMembers: onlineMemberRows.map((row) => ({
      id: Number(row.id),
      username: row.username,
      role: row.role ? publicRole(String(row.role ?? "")) : null,
    })),
    dmUnread,
    bellUnread,
  });
}

// The lobby send. Gate order is the retired handler's: auth, ban, rate, then
// the 500-char word-filtered body, the insert, and the @mention pings through
// the same fan-out as posts (label-only rows, best-effort — mentions are a
// convenience, never a chat precondition).
async function handleLobbyChatCreateRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/chat" || method !== "POST") return null;
  const session = await requireUser(request, env);
  await assertCanPublish(env, session.user.id);
  // Live chat with strangers stays off for kid accounts.
  await assertNotKidAccount(env, session.user.id);
  await rateLimit(request, env, "write");
  const body = await readJson(request, jsonBytesFor(session.user.role));
  const row = await insertLobbyMessage(env, session.user, body.body);
  if (!row) throw new Error("lobby message row missing after insert");
  // Both in-house assistants answer only when explicitly mentioned.
  if (row) void scheduleAiMentionReplies(env, request, { kind: "chat", id: Number(row.id), body: row.body });
  if (row) void scheduleWemposClaudeAutoModReview(env, request, { kind: "chat", id: Number(row.id) });
  if (row) void scheduleClefSort(env, request, { kind: "chat", id: Number(row.id) });
  return json({ message: publicChatMessage(row) }, 201);
}

// Staff cleanup: any lobby message, any author. Deletion is immediate and
// permanent (the lobby is ephemeral — no archive copy, unlike posts).
async function handleLobbyChatDeleteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/chat\/([0-9]{1,15})$/);
  if (!match) return null;
  if (method !== "DELETE") throw new HttpError(405, "that method isn't supported.");
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write");
  const deleted = await forumDb(env).prepare("DELETE FROM chat_messages WHERE id = ?")
    .bind(Number(match[1])).run();
  if (!wroteRow(deleted)) throw new HttpError(404, "couldn't find that message.");
  return json({ ok: true });
}

export async function handleChatRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const handlers = [
    handlePresenceWriteRoute,
    handlePresenceReadRoute,
    handleThreadListRoute,
    handleThreadReadRoute,
    handleThreadSendRoute,
    handleThreadReadMarkRoute,
    handleThreadOpenRoute,
    handleLobbyChatReadRoute,
    handleLobbyChatCreateRoute,
    handleLobbyChatDeleteRoute,
  ];
  for (const handler of handlers) {
    const response = await handler(request, env, url, path, method);
    if (response) return response;
  }
  return null;
}

export { LOBBY_CHAT_MAX_CHARS, insertLobbyMessage, lobbyMessageRows, lobbyOnlineCount };
export { dmMessageShape, isoTime, DM_VISIBLE_MESSAGE_SQL };
export { DM_MAX_BODY_CHARS, PRESENCE_WINDOW, PRESENCE_UPSERT_SQL, PRESENCE_KEEP_SQL, DM_THREAD_OPEN_SQL, DM_THREAD_FIND_SQL };
