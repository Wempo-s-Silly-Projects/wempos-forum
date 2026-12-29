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

// Polls (C3): creation on a thread root (the ROOT's author only), the one
// changeable vote per member per poll, and the detail payload's poll shape —
// question, options with counts (ALWAYS visible), total, and the viewer's own
// option. Polls are display-only: nothing here ever touches feed sorting.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertCanPublish, assertNotBanned, requireUser, type SessionUser } from "./core/auth.ts";
import { assertKidText } from "./core/kid-limits.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requiredText } from "./core/http.ts";
import { postById } from "./core/shapers.ts";
import { ACTIVE_BAN_SQL, canViewPost } from "./core/visibility.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";

// Poll closing time (v5.38.0 F3, migration 0066). A poll may carry one
// deadline in poll_deadlines (post_id → closes_at). It is set as a duration
// from now (`closesIn`, 1 hour … 30 days) so client clocks never matter.
// Nothing runs at the deadline: every read and every vote compares closes_at
// with "now" bound at request time, and a passed deadline is treated exactly
// like a manually closed poll (api/polls.ts).

export const POLL_DEADLINE_MIN_SECONDS = 3600;
export const POLL_DEADLINE_MAX_SECONDS = 30 * 24 * 3600;

// Guard fragment for a statement that already names `polls`: true while the
// poll has no deadline or it is still ahead. Binds "now" once.
export const POLL_DEADLINE_AHEAD_SQL =
  "NOT EXISTS (SELECT 1 FROM poll_deadlines d WHERE d.post_id = polls.post_id AND d.closes_at <= ?)";

// undefined = not given; null = clear; else the validated seconds. 400 otherwise.
export function parseClosesIn(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < POLL_DEADLINE_MIN_SECONDS || value > POLL_DEADLINE_MAX_SECONDS) {
    throw new HttpError(400, "pick a closing time between 1 hour and 30 days from now.");
  }
  return value;
}

// The poll's deadline in unix seconds, or null.
export async function readPollDeadline(db: ForumDb, postId: unknown): Promise<number | null> {
  const row = await db.prepare("SELECT closes_at FROM poll_deadlines WHERE post_id = ? LIMIT 1")
    .bind(Number(postId)).first();
  return row ? Number(row.closes_at) : null;
}

export const deadlinePassed = (closesAt: number | null, nowSec: number): boolean => closesAt !== null && closesAt <= nowSec;

export function deadlineWriteStatement(db: ForumDb, postId: unknown, closesAt: number | null): ForumStatement {
  if (closesAt === null) return db.prepare("DELETE FROM poll_deadlines WHERE post_id = ?").bind(Number(postId));
  return db.prepare(
    "INSERT INTO poll_deadlines (post_id, closes_at) VALUES (?, ?) " +
    "ON CONFLICT(post_id) DO UPDATE SET closes_at = excluded.closes_at",
  ).bind(Number(postId), closesAt);
}

const MAX_POLL_QUESTION_CHARS = 200;
const MAX_POLL_OPTION_CHARS = 80;
const MAX_POLL_OPTIONS = 4;
const MIN_POLL_OPTIONS = 2;

// The detail payload's reads. One query per need, all keyed by the ROOT id:
// the poll row (existence + close state), one options-with-counts page, and
// the viewer's own vote (only when a member is asking).
const POLL_BY_POST_SQL = "SELECT id, question, closed_at FROM polls WHERE post_id = ? LIMIT 1";
const POLL_OPTION_COUNTS_SQL =
  "SELECT o.id, o.label, o.position, " +
    // Wave 40: a vote by an actively-banned member never counts (read time).
    "(SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id AND NOT " +
    ACTIVE_BAN_SQL("v.user_id") + ") AS vote_count " +
  "FROM polls p JOIN poll_options o ON o.poll_id = p.id " +
  "WHERE p.post_id = ? ORDER BY o.position ASC";
const VIEWER_OPTION_SQL =
  "SELECT option_id FROM poll_votes WHERE poll_id = ? AND user_id = ?";

// Tests pin the poll-read SELECT text (the question column is load-bearing:
// the payload renders it verbatim — see tests/polls.test.ts's honest-mapping
// fixture, which mocks ONLY the projected columns).
export {
  POLL_BY_POST_SQL,
  POLL_OPTION_COUNTS_SQL,
  VIEWER_OPTION_SQL,
};

// The payload shape (null when the thread has no poll): results are always
// visible, guests included; viewerOption is null for guests and non-voters.
// A REPLY never carries a poll — polls ride the root only.
// Wave 5.13: `closed` rides for everyone; `canManage` (close/reopen voting)
// is true only when the caller says the viewer is the root author or staff.
export async function pollPayload(db: ForumDb, postId: number, viewerId: unknown, canManage: unknown = false) {
  const poll = await db.prepare(POLL_BY_POST_SQL).bind(postId).first();
  if (!poll) return null;
  const options = await db.prepare(POLL_OPTION_COUNTS_SQL).bind(postId).all();
  const rows = (options.results || []).map((row: Readonly<Record<string, unknown>>) => ({
    id: Number(row.id),
    label: row.label,
    count: Number(row.vote_count || 0),
  }));
  // v5.38.0: a passed closing time reads as closed (computed now, no cron).
  const closesAt = await readPollDeadline(db, postId);
  let viewerOption = null;
  if (viewerId !== null && viewerId !== undefined) {
    const own = await db.prepare(VIEWER_OPTION_SQL).bind(Number(poll.id), viewerId).first();
    if (own) viewerOption = Number(own.option_id);
  }
  return {
    question: poll.question,
    options: rows,
    totalVotes: rows.reduce((sum, option) => sum + option.count, 0),
    viewerOption,
    closed: (poll.closed_at !== null && poll.closed_at !== undefined) || deadlinePassed(closesAt, nowSeconds()),
    closesAt: closesAt === null ? null : new Date(closesAt * 1000).toISOString(),
    canManage: Boolean(canManage),
  };
}

// Wave 5.13: the shared gate for the poll writes below — signed-in, not
// banned, rate-limited, thread viewable (404 otherwise) and carrying a poll.
async function pollForWrite(request: Request, env: Env, path: string) {
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", String(session.user.id));
  const postId = Number(path.match(/^\/api\/posts\/([0-9]+)\/poll$/)?.[1] ?? "");
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
  const post = await postById(env, postId, session.user.id);
  if (!post || !(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
  const poll = await forumDb(env).prepare(POLL_BY_POST_SQL).bind(postId).first();
  if (!poll) throw new HttpError(404, "that post doesn't have a poll.");
  return { session, post, poll };
}

// Wave 5.16 S1: vote writes carry this guard so the open/closed check and the
// write are one statement, not a read-then-write. v5.38.0: it also refuses a
// passed closing time; binds the poll id, then "now".
const POLL_OPEN_SQL = "EXISTS (SELECT 1 FROM polls WHERE id = ? AND closed_at IS NULL AND " +
  POLL_DEADLINE_AHEAD_SQL + ")";

async function assertPollStillOpen(db: ForumDb, pollId: unknown) {
  const open = await db.prepare("SELECT 1 AS open FROM polls WHERE id = ? AND closed_at IS NULL AND " +
    POLL_DEADLINE_AHEAD_SQL + " LIMIT 1").bind(Number(pollId), nowSeconds()).first();
  if (!open) throw new HttpError(409, "this poll is closed.");
}

// v5.38.0: closed by hand OR past its closing time — one answer for every path.
async function assertPollOpen(db: ForumDb, poll: Readonly<Record<string, unknown>>, postId: unknown) {
  if ((poll.closed_at !== null && poll.closed_at !== undefined) ||
      deadlinePassed(await readPollDeadline(db, postId), nowSeconds())) {
    throw new HttpError(409, "this poll is closed.");
  }
}

const isStaffRole = (user: SessionUser): boolean => user.role === "owner" || user.role === "admin";

// F1: close or reopen voting — the thread root's author or staff (public role).
async function handlePollCloseRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (method !== "PATCH" || !/^\/api\/posts\/[0-9]+\/poll$/.test(path)) return null;
  const { session, post, poll } = await pollForWrite(request, env, path);
  if (Number(post.author_id) !== session.user.id && !isStaffRole(session.user)) {
    throw new HttpError(403, "only the author can close this poll.");
  }
  const body = await readJson(request);
  // v5.38.0 F3: a body carrying closesIn sets (seconds from now) or clears
  // (null) the closing time — open polls only; the closed flag is untouched.
  if (body && Object.hasOwn(body, "closesIn")) {
    const closesIn = parseClosesIn(body.closesIn);
    await assertPollOpen(forumDb(env), poll, post.id);
    const closesAt = closesIn == null ? null : nowSeconds() + closesIn;
    await deadlineWriteStatement(forumDb(env), post.id, closesAt).run();
    return json({ ok: true, closesAt: closesAt === null ? null : new Date(closesAt * 1000).toISOString() });
  }
  if (typeof body.closed !== "boolean") throw new HttpError(400, "say whether voting is closed.");
  await forumDb(env).prepare("UPDATE polls SET closed_at = ? WHERE id = ?")
    .bind(body.closed ? nowSeconds() : null, Number(poll.id)).run();
  return json({ ok: true, closed: body.closed });
}

// F2: take back my vote — removes only the caller's own row, open polls only.
async function handlePollUnvoteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (method !== "DELETE" || !/^\/api\/posts\/[0-9]+\/poll$/.test(path)) return null;
  const { session, post, poll } = await pollForWrite(request, env, path);
  await assertPollOpen(forumDb(env), poll, post.id);
  // Wave 5.16 S1: the delete re-checks that voting is open, so a close that
  // lands after the read above still wins; zero rows on a now-closed poll = 409.
  const result = await forumDb(env).prepare(
    "DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ? AND " + POLL_OPEN_SQL,
  ).bind(Number(poll.id), session.user.id, Number(poll.id), nowSeconds()).run();
  if (!(Number(result.meta?.changes) > 0)) await assertPollStillOpen(forumDb(env), poll.id);
  return json({ ok: true });
}

async function handlePollCreateRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const match = path.match(/^\/api\/posts\/([0-9]+)\/poll$/);
  if (match && method === "POST") {
    const session = await requireUser(request, env);
    await assertCanPublish(env, session.user.id);
    await rateLimit(request, env, "write", String(session.user.id));
    await rateLimit(request, env, "post-write", String(session.user.id));
    const postId = Number(match[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const post = await postById(env, postId, session.user.id);
    if (!post || !(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
    // Root-only: a poll lives on the thread root, like boards and pins.
    if (post.parent_id !== null && post.parent_id !== undefined) {
      throw new HttpError(400, "only a post can have a poll, not a reply.");
    }
    if (Number(post.author_id) !== session.user.id) {
      throw new HttpError(403, "only the author can add a poll to this post.");
    }
    const existing = await db.prepare(POLL_BY_POST_SQL).bind(postId).first();
    if (existing) throw new HttpError(409, "this post already has a poll.");
    const body = await readJson(request);
    await assertKidText(env, session.user.id, body.question, ...(Array.isArray(body.options) ? body.options : []));
    if (!Array.isArray(body.options)) {
      throw new HttpError(400, "enter the poll options as a list.");
    }
    if (body.options.length < MIN_POLL_OPTIONS || body.options.length > MAX_POLL_OPTIONS) {
      throw new HttpError(400, "add 2 to " + MAX_POLL_OPTIONS + " poll options.");
    }
    const question = applyWordFilter(
      requiredText(body.question, "question", MAX_POLL_QUESTION_CHARS),
      filterWords(env),
    );
    const labels = [];
    const seen = new Set();
    for (const raw of body.options) {
      const label = applyWordFilter(
        requiredText(raw, "poll option", MAX_POLL_OPTION_CHARS),
        filterWords(env),
      );
      const key = label.toLowerCase();
      if (seen.has(key)) {
        throw new HttpError(400, "that would repeat a poll option.");
      }
      seen.add(key);
      labels.push(label);
    }
    // v5.38.0 F3: an optional closing time, validated before anything is written.
    const closesIn = parseClosesIn(body.closesIn) ?? null;
    // One atomic batch: the poll row, then each option resolving its poll id
    // by subquery (D1 batches run sequentially, but option ids need the poll
    // id NOW — the subselect keeps the whole creation in one round trip).
    await db.batch([
      db.prepare(
        "INSERT INTO polls (post_id, question, created_at) VALUES (?, ?, ?)",
      ).bind(postId, question, nowSeconds()),
      ...labels.map((label, index) => db.prepare(
        "INSERT INTO poll_options (poll_id, label, position) " +
          "SELECT (SELECT id FROM polls WHERE post_id = ?), ?, ?",
      ).bind(postId, label, index + 1)),
      ...(closesIn === null ? [] : [deadlineWriteStatement(db, postId, nowSeconds() + closesIn)]),
    ]);
    return json({ ok: true }, 201);
  }
  return null;
}

async function handlePollVoteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const match = path.match(/^\/api\/posts\/([0-9]+)\/poll$/);
  if (match && method === "PUT") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "write", String(session.user.id));
    const postId = Number(match[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const post = await postById(env, postId, session.user.id);
    if (!post || !(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
    const poll = await db.prepare(POLL_BY_POST_SQL).bind(postId).first();
    if (!poll) throw new HttpError(404, "that post doesn't have a poll.");
    await assertPollOpen(db, poll, postId);
    const body = await readJson(request);
    const optionId = Number(body.optionId);
    if (!Number.isSafeInteger(optionId) || optionId < 1) {
      throw new HttpError(400, "pick one of the poll options first!");
    }
    // The chosen option must belong to THIS poll — a poll_options id from any
    // other poll is refused (400) instead of silently cross-counting votes.
    const option = await db.prepare(
      "SELECT id FROM poll_options WHERE id = ? AND poll_id = ? LIMIT 1",
    ).bind(optionId, Number(poll.id)).first();
    if (!option) throw new HttpError(400, "pick one of the poll options first!");
    // CHANGEABLE vote: the upsert moves the member's vote until the poll closes.
    // Wave 5.16 S1: the write re-checks that voting is open (a close racing
    // this request wins); no row written means the poll closed meanwhile.
    const result = await db.prepare(
      "INSERT INTO poll_votes (poll_id, user_id, option_id, voted_at) SELECT ?, ?, ?, ? WHERE " + POLL_OPEN_SQL + " " +
        "ON CONFLICT(poll_id, user_id) DO UPDATE SET option_id = excluded.option_id, voted_at = excluded.voted_at",
    ).bind(Number(poll.id), session.user.id, optionId, nowSeconds(), Number(poll.id), nowSeconds()).run();
    if (!(Number(result.meta?.changes) > 0)) throw new HttpError(409, "this poll is closed.");
    return json({ ok: true });
  }
  return null;
}

export async function handlePollRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const created = await handlePollCreateRoute(request, env, url, path, method);
  if (created) return created;
  const voted = await handlePollVoteRoute(request, env, url, path, method);
  if (voted) return voted;
  const closed = await handlePollCloseRoute(request, env, url, path, method);
  if (closed) return closed;
  const unvoted = await handlePollUnvoteRoute(request, env, url, path, method);
  if (unvoted) return unvoted;
  return null;
}
