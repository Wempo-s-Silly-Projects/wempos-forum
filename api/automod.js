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

// AutoMod: what a moderation program the owner runs elsewhere may read and do.
// Off (a 404 everywhere) unless AUTOMOD_ENABLED is "true" and AUTOMOD_KEY is
// set. "Authorization: Bearer <that key>" is the only way in.
//   GET  /api/automod/queue?after=<cursor>&limit=<n>  what members wrote since
//   POST /api/automod/action { type, id, action, reason, … }
//        hide (a post or reply), warn, ban (a day at most; a longer one waits
//        for staff) or report. Never on admins or the owner, and a repeat
//        changes nothing. All but a report open a case, which can be appealed.
//   GET  /api/admin/automod  for staff: the last things it did
import { requireStaff } from "./core/auth.js";
import { automodEnabled } from "./core/automod-gate.js";
import { automodReport } from "./core/automod-report.js";
import { MAX_BAN_HOURS, REASONS, SEVERITIES, validInfractions } from "./core/case-rules.js";
import { openCase } from "./core/case-store.js";
import { equalConstantTime, sha256Hex } from "./core/crypto.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson, requiredText } from "./core/http.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB, publicRole } from "./core/roles.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { updateSearchIndex } from "./search-index.js";

const STAFF_ROLES = Object.freeze([ROLE_OWNER_DB, ROLE_ADMIN_DB]);
const NOT_STAFF_SQL = `u.role NOT IN ('${STAFF_ROLES.join("', '")}')`;
const QUEUE_PAGE = 50;
const DM_CONTEXT = 30;
const MAX_REASON = 480;
const MAX_DETAILS = 500;
const LONGEST_BAN_HOURS = 24;
const LOG_ROWS = 100;

const bad = (message) => new HttpError(400, message);
const notFound = () => new HttpError(404, "couldn't find that.");

async function requireKey(request, env) {
  const given = /^Bearer ([\x21-\x7e]{1,512})$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  // Hashes are compared, so the time it takes says nothing about the key, its length included.
  if (given && equalConstantTime(await sha256Hex(given), await sha256Hex(env.AUTOMOD_KEY.trim()))) return;
  throw new HttpError(401, "AutoMod authorization failed.");
}

// ---- the queue: what members wrote ----------------------------------------------------
//
// Five sources, each read in the order of its own ids. The cursor holds how
// far every one of them got: p<post>.l<lobby>.w<wall>.u<profile edit>.d<report>.

const from = (table, by) => `FROM ${table} m JOIN users u ON u.id = m.${by} WHERE m.id > ?`;

const SOURCES = Object.freeze([
  {
    key: "p", table: "posts", columns: "m.parent_id, m.board, m.visibility, m.body", sql: `${from("posts", "author_id")} AND ${NOT_STAFF_SQL}`,
    shape: ({ id, parent_id: parentId, board, visibility, body }) => ({
      type: parentId === null ? "post" : "reply", id: Number(id), parentId: parentId === null ? null : Number(parentId),
      board: board || "general", hidden: visibility !== "public", body,
    }),
  },
  {
    key: "l", table: "chat_messages", columns: "m.body", sql: `${from("chat_messages", "user_id")} AND ${NOT_STAFF_SQL}`,
    shape: ({ id, body }) => ({ type: "lobby", id: Number(id), body }),
  },
  {
    key: "w", table: "wall_posts", columns: "m.owner_id, m.body", sql: `${from("wall_posts", "author_id")} AND ${NOT_STAFF_SQL}`,
    shape: ({ id, owner_id: ownerId, body }) => ({ type: "wall", id: Number(id), wallOwnerId: Number(ownerId), body }),
  },
  {
    key: "u", table: "automod_profile_edits", columns: "u.bio, u.flair, u.banner_text",
    sql: `${from("automod_profile_edits", "user_id")} AND ${NOT_STAFF_SQL}`,
    shape: ({ author_id: userId, bio, flair, banner_text: banner }) => ({
      type: "profile", id: Number(userId), body: [bio, flair, banner].filter((text) => text?.trim()).join("\n"),
    }),
  },
  {
    // Private messages come along only once somebody in the conversation reported it.
    key: "d", table: "dm_reports", columns: "m.thread_id, m.reason", sql: from("dm_reports", "reporter_id"),
    shape: ({ id, thread_id: threadId, reason }) => ({ type: "dm", id: Number(id), threadId: Number(threadId), reason, messages: [] }),
  },
]);

const CURSOR = new RegExp(`^${SOURCES.map(({ key }) => `${key}([0-9]{1,15})`).join("\\.")}$`);
const NEWEST_SQL = `SELECT ${SOURCES.map(({ key, table }) => `(SELECT COALESCE(MAX(id), 0) FROM ${table}) AS ${key}`).join(", ")}`;

const cursorText = (places) => SOURCES.map(({ key }, index) => key + places[index]).join(".");
const authorOf = (row) => ({ id: Number(row.author_id), username: row.username, role: publicRole(row.role) });

function queuePage(params) {
  const limit = params.get("limit");
  if (limit !== null && (!/^[0-9]{1,4}$/.test(limit) || Number(limit) < 1)) throw bad("that limit is invalid.");
  const after = params.get("after");
  const match = after ? CURSOR.exec(after) : null;
  if (after && !match) throw bad("that queue cursor is invalid.");
  return { limit: Math.min(Number(limit ?? QUEUE_PAGE), QUEUE_PAGE), places: match && match.slice(1).map(Number) };
}

/** The oldest `limit` rows of all sources together. Each source keeps its own order, so its place in the cursor never skips one. */
function oldestFirst(lists, limit) {
  const waiting = lists.map((list) => [...list]);
  const taken = [];
  while (taken.length < limit) {
    const next = waiting.reduce((best, list, index) =>
      (list.length && (best < 0 || list[0].created_at < waiting[best][0].created_at) ? index : best), -1);
    if (next < 0) break;
    taken.push({ source: next, row: waiting[next].shift() });
  }
  return taken;
}

async function reportedMessages(database, threadIds) {
  if (!threadIds.length) return [];
  return rows(database.prepare(
    "SELECT * FROM (SELECT m.id, m.thread_id, m.body, m.created_at, u.id AS author_id, u.username, u.role, " +
      "ROW_NUMBER() OVER (PARTITION BY m.thread_id ORDER BY m.id DESC) AS nth FROM dm_messages m JOIN users u ON u.id = m.user_id " +
      `WHERE m.thread_id IN (${threadIds.map(() => "?").join(", ")})) WHERE nth <= ${DM_CONTEXT} ORDER BY thread_id, id`,
  ).bind(...threadIds));
}

async function queue(request, env, url) {
  await rateLimit(request, env, "read", "automod");
  const database = db(env);
  const { limit, places } = queuePage(url.searchParams);
  if (!places) {
    const newest = await database.prepare(NEWEST_SQL).first();
    return json({ items: [], cursor: cursorText(SOURCES.map(({ key }) => Number(newest[key]))) });
  }
  const results = await database.batch(SOURCES.map(({ columns, sql }, index) => database.prepare(
    `SELECT m.id, m.created_at, ${columns}, u.id AS author_id, u.username, u.role ${sql} ORDER BY m.id LIMIT ?`,
  ).bind(places[index], limit)));
  const taken = oldestFirst(results.map(({ results: list }) => list ?? []), limit);
  const items = taken.map(({ source, row }) => ({ ...SOURCES[source].shape(row), author: authorOf(row), createdAt: isoTime(row.created_at) }));
  const messages = await reportedMessages(database, [...new Set(items.filter(({ type }) => type === "dm").map(({ threadId }) => threadId))]);
  return json({
    items: items.map((item) => (item.type !== "dm" ? item : {
      ...item,
      messages: messages.filter((row) => Number(row.thread_id) === item.threadId)
        .map((row) => ({ id: Number(row.id), body: row.body, author: authorOf(row), createdAt: isoTime(row.created_at) })),
    })),
    cursor: cursorText(places.map((place, index) => Number(taken.findLast(({ source }) => source === index)?.row.id ?? place))),
  });
}

// ---- acting on something ---------------------------------------------------------------

const BY_AUTHOR = (table, column) => `SELECT m.${column} AS user_id, u.role FROM ${table} m JOIN users u ON u.id = m.${column} WHERE m.id = ?`;

const TARGET_SQL = Object.freeze({
  post: BY_AUTHOR("posts", "author_id"),
  lobby: BY_AUTHOR("chat_messages", "user_id"),
  wall: BY_AUTHOR("wall_posts", "author_id"),
  profile: BY_AUTHOR("users", "id"),
  dm: `${BY_AUTHOR("dm_messages", "user_id")} AND EXISTS (SELECT 1 FROM dm_reports r WHERE r.thread_id = m.thread_id)`,
});

/** What is asked: { type, contentKind, id, action, reason } plus the raw rest. */
function readAction(raw) {
  const type = raw?.type === "reply" ? "post" : raw?.type;
  if (typeof type !== "string" || !Object.hasOwn(TARGET_SQL, type)) throw bad("choose a valid target type.");
  const { action, id } = raw;
  if (typeof action !== "string" || !Object.hasOwn(ACTIONS, action)) throw bad("choose hide, ban, warn or report.");
  if (!Number.isSafeInteger(id) || id < 1) throw bad("that target id is invalid.");
  return { raw, type, contentKind: raw.type, id, action, reason: requiredText(raw.reason, "reason", MAX_REASON) };
}

/** The one infraction of its case. What the program leaves out is filled in: "other", and how bad it is from the length of the ban. */
function infractionFor(env, { raw, contentKind, id, action, reason }, hours) {
  const category = REASONS.includes(raw.category) ? raw.category : "other";
  const guessed = hours === null ? "light" : hours <= LONGEST_BAN_HOURS ? "moderate" : "severe";
  return validInfractions(env, [{
    reason: category,
    severity: SEVERITIES.includes(raw.severity) ? raw.severity : guessed,
    details: category === "other" ? reason.slice(0, MAX_DETAILS) : null,
    ...(action === "hide" ? { contentKind, contentId: id } : {}),
  }]);
}

const caseFor = (env, asked, how, wantedHours = null) => openCase(env, {
  userId: asked.userId, actor: { kind: "automod", id: null }, infractions: infractionFor(env, asked, wantedHours),
  moderatorNote: applyWordFilter(asked.reason, filterWords(env)), ...how,
});

/** Someone got there first (it's hidden, they're banned): fine. Anything else isn't. */
const unlessDone = (work) => work.catch((error) => {
  if (error instanceof HttpError && error.status === 409) return null;
  throw error;
});

const logAction = (database, { action, type, id, userId, reason }, { publicId = null, banHours = null } = {}) => database.prepare(
  "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, ban_id, ban_hours, created_at) " +
    "VALUES ('AutoMod', ?, ?, ?, ?, ?, (SELECT ban_id FROM mod_cases WHERE public_id = ?), ?, ?)",
).bind(action, type, id, userId, reason, publicId, banHours, nowSeconds()).run();

// Staff may have put back what AutoMod hid. Then it stays back, unless they overturned the case itself.
const CAN_HIDE_SQL = "SELECT 1 FROM posts p WHERE p.id = ? AND p.visibility = 'public' AND NOT EXISTS (" +
  "SELECT 1 FROM mod_infractions i JOIN mod_cases c ON c.id = i.case_id WHERE c.source = 'automod' AND c.status <> 'overturned' " +
  "AND i.content_kind IN ('post', 'reply') AND i.content_id = p.id)";

async function hide(env, asked, reindex) {
  if (asked.type !== "post") throw bad("only posts and replies can be hidden.");
  const opened = await db(env).prepare(CAN_HIDE_SQL).bind(asked.id).first() && await unlessDone(caseFor(env, asked, { outcome: "removal" }));
  if (!opened) return { already: true };
  reindex(opened.hiddenPosts);
  await logAction(db(env), asked);
  return { caseId: opened.publicId };
}

async function ban(env, asked) {
  const { ban_hours: wanted, suggested_hours: suggestion } = asked.raw;
  if (!Number.isFinite(wanted) || wanted < 1) throw bad("ban hours have to be a positive number.");
  const requested = Math.floor(wanted);
  const banHours = Math.min(requested, LONGEST_BAN_HOURS);
  const suggested = Math.min(Number.isInteger(suggestion) ? Math.max(suggestion, requested) : requested, MAX_BAN_HOURS);
  const pendingReview = suggested > LONGEST_BAN_HOURS;
  const longer = pendingReview ? { suggestedHours: suggested } : {};
  const status = pendingReview ? "pending_review" : "active";
  const opened = await unlessDone(caseFor(env, asked, { outcome: "ban", hours: banHours, status, ...longer }, suggested));
  if (!opened) return { already: true, banHours };
  await logAction(db(env), asked, { publicId: opened.publicId, banHours });
  return { banHours, caseId: opened.publicId, pendingReview, ...longer };
}

const OPEN_WARNING_SQL = "SELECT 1 FROM mod_cases WHERE user_id = ? AND source = 'automod' AND outcome = 'warning' AND status = 'active' AND acknowledged_at IS NULL LIMIT 1";

async function warn(env, asked) {
  // They haven't read the last one yet.
  if (await db(env).prepare(OPEN_WARNING_SQL).bind(asked.userId).first()) return { already: true };
  return { caseId: (await caseFor(env, asked, { outcome: "warning" })).publicId };
}

async function report(env, { type, id, userId, reason }) {
  const filed = await automodReport(db(env), { type, targetId: id, authorId: userId, reason, now: nowSeconds() }).run();
  return wroteRow(filed) ? {} : { already: true };
}

const ACTIONS = Object.freeze({ hide, ban, warn, report });

async function act(request, env, ctx) {
  await rateLimit(request, env, "write", "automod");
  const asked = readAction(await readJson(request));
  const target = await db(env).prepare(TARGET_SQL[asked.type]).bind(asked.id).first();
  if (!target) throw new HttpError(404, "couldn't find that target.");
  if (STAFF_ROLES.includes(target.role)) throw new HttpError(403, "AutoMod never acts on admins or the owner.");
  const done = await ACTIONS[asked.action](env, { ...asked, userId: Number(target.user_id) },
    (postIds) => updateSearchIndex(env, request, ctx, postIds));
  return json({ ok: true, action: asked.action, type: asked.type, id: asked.id, ...done });
}

// ---- for staff ---------------------------------------------------------------------------

const LOG_SQL = "SELECT a.*, u.username, " +
  "(a.target_type = 'post' AND EXISTS (SELECT 1 FROM posts p WHERE p.id = a.target_id AND p.visibility = 'hidden')) AS still_hidden, " +
  "EXISTS (SELECT 1 FROM bans b WHERE b.id = a.ban_id AND b.revoked_at IS NULL " +
  "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))) AS ban_active " +
  `FROM automod_actions a LEFT JOIN users u ON u.id = a.target_user_id ORDER BY a.id DESC LIMIT ${LOG_ROWS}`;

async function staffLog(request, env) {
  await requireStaff(request, env, false);
  return json({
    actions: (await rows(db(env).prepare(LOG_SQL))).map((row) => ({
      id: Number(row.id),
      actor: row.actor,
      action: row.action,
      type: row.target_type,
      targetId: Number(row.target_id),
      target: row.target_user_id === null ? null : { id: Number(row.target_user_id), username: row.username },
      reason: row.reason,
      banHours: row.ban_hours === null ? null : Number(row.ban_hours),
      stillHidden: Number(row.still_hidden) === 1,
      banActive: Number(row.ban_active) === 1,
      createdAt: isoTime(row.created_at),
    })),
  });
}

export async function handleAutoModRoutes(request, env, url, path, method, ctx) {
  if (path === "/api/admin/automod" && method === "GET") return staffLog(request, env);
  if (path !== "/api/automod" && !path.startsWith("/api/automod/")) return null;
  if (!automodEnabled(env)) throw notFound();
  await requireKey(request, env);
  if (path === "/api/automod/queue" && method === "GET") return queue(request, env, url);
  if (path === "/api/automod/action" && method === "POST") return act(request, env, ctx);
  throw notFound();
}
