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

// Polls: one per post, made by the post's author. Everyone sees the results.
//
//   POST   /api/posts/:id/poll   { question, options, closesIn? }  the author
//   PUT    /api/posts/:id/poll   { optionId }   vote, or move your vote
//   DELETE /api/posts/:id/poll   take your vote back
//   PATCH  /api/posts/:id/poll   { closed } or { closesIn }   author or staff
//
// A closing time is stored as a moment and compared on every read and vote, so
// nothing has to run when it passes.
import { actAsStaff, assertCanPublish, assertNotBanned, requireUser } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson, requiredText } from "./core/http.js";
import { assertKidText } from "./core/kid-limits.js";
import { isReply, requireViewablePost } from "./core/post-access.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";

const MAX_QUESTION_CHARS = 200;
const MAX_OPTION_CHARS = 80;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;
const HAS_POLL = "this post already has a poll.";
const HOUR = 3600;
const MIN_OPEN_SECONDS = HOUR;
const MAX_OPEN_SECONDS = 30 * 24 * HOUR;

const isStaff = (user) => user?.role === "owner" || user?.role === "admin";
const toIso = (seconds) => (seconds === null ? null : new Date(seconds * 1000).toISOString());
const secondsOrNull = (value) => (value === null || value === undefined ? null : Number(value));

const pollOn = (env, postId) => db(env).prepare(
  "SELECT p.id, p.question, p.closed_at, d.closes_at FROM polls p LEFT JOIN poll_deadlines d ON d.post_id = p.post_id WHERE p.post_id = ? LIMIT 1",
).bind(postId).first();

const isClosed = (poll) =>
  secondsOrNull(poll.closed_at) !== null || (secondsOrNull(poll.closes_at) ?? Infinity) <= nowSeconds();

// Votes carry this in their own statement, so a poll that closes while the
// vote is on its way wins. Binds the poll's id, then now.
const STILL_OPEN_SQL = "EXISTS (SELECT 1 FROM polls p WHERE p.id = ? AND p.closed_at IS NULL AND " +
  "NOT EXISTS (SELECT 1 FROM poll_deadlines d WHERE d.post_id = p.post_id AND d.closes_at <= ?))";

/** The poll on an opened post as the page shows it, or null. */
export async function pollFor(env, post, viewer) {
  if (isReply(post)) return null;
  const poll = await pollOn(env, Number(post.id));
  if (!poll) return null;
  const found = await rows(db(env).prepare(
    `SELECT o.id, o.label, (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id AND NOT ${ACTIVE_BAN_SQL("v.user_id")}) AS votes, ` +
      "EXISTS (SELECT 1 FROM poll_votes v WHERE v.poll_id = o.poll_id AND v.user_id = ? AND v.option_id = o.id) AS mine " +
      "FROM poll_options o WHERE o.poll_id = ? ORDER BY o.position",
  ).bind(viewer?.id ?? -1, Number(poll.id)));
  const options = found.map(({ id, label, votes }) => ({ id: Number(id), label, count: Number(votes) }));
  const own = found.find(({ mine }) => Number(mine) === 1);
  return {
    question: poll.question,
    options,
    totalVotes: options.reduce((sum, { count }) => sum + count, 0),
    viewerOption: own ? Number(own.id) : null,
    closed: isClosed(poll),
    closesAt: toIso(secondsOrNull(poll.closes_at)),
    canManage: Boolean(viewer) && (Number(viewer.id) === Number(post.author_id) || isStaff(viewer)),
  };
}

/** Seconds from now, or null for "no closing time". */
function openFor(value) {
  if (value === undefined || value === null) return null;
  if (!Number.isSafeInteger(value) || value < MIN_OPEN_SECONDS || value > MAX_OPEN_SECONDS) {
    throw new HttpError(400, "pick a closing time between 1 hour and 30 days from now.");
  }
  return value;
}

function saveClosingTime(env, postId, closesAt) {
  const database = db(env);
  if (closesAt === null) return database.prepare("DELETE FROM poll_deadlines WHERE post_id = ?").bind(postId);
  return database.prepare(
    "INSERT INTO poll_deadlines (post_id, closes_at) VALUES (?, ?) ON CONFLICT(post_id) DO UPDATE SET closes_at = excluded.closes_at",
  ).bind(postId, closesAt);
}

// ---- making one -------------------------------------------------------------

function pollFromBody(env, body) {
  if (!Array.isArray(body.options)) throw new HttpError(400, "enter the poll options as a list.");
  if (body.options.length < MIN_OPTIONS || body.options.length > MAX_OPTIONS) {
    throw new HttpError(400, `add ${MIN_OPTIONS} to ${MAX_OPTIONS} poll options.`);
  }
  const clean = (value, name, maximum) => applyWordFilter(requiredText(value, name, maximum), filterWords(env));
  const question = clean(body.question, "question", MAX_QUESTION_CHARS);
  const labels = body.options.map((option) => clean(option, "poll option", MAX_OPTION_CHARS));
  if (new Set(labels.map((label) => label.toLowerCase())).size < labels.length) {
    throw new HttpError(400, "that would repeat a poll option.");
  }
  return { question, labels, openSeconds: openFor(body.closesIn) };
}

async function createPoll(request, env, idText) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  await rateLimit(request, env, "post-write", String(user.id));
  const post = await requireViewablePost(env, idText, user);
  if (isReply(post)) throw new HttpError(400, "only a post can have a poll, not a reply.");
  if (Number(post.author_id) !== user.id) throw new HttpError(403, "only the author can add a poll to this post.");
  const postId = Number(post.id);
  if (await pollOn(env, postId)) throw new HttpError(409, HAS_POLL);
  const body = await readJson(request);
  await assertKidText(env, user.id, body.question, ...(Array.isArray(body.options) ? body.options : []));
  const { question, labels, openSeconds } = pollFromBody(env, body);
  const database = db(env);
  const saving = database.batch([
    database.prepare("INSERT INTO polls (post_id, question, created_at) VALUES (?, ?, ?)").bind(postId, question, nowSeconds()),
    ...labels.map((label, index) => database.prepare(
      "INSERT INTO poll_options (poll_id, label, position) SELECT id, ?, ? FROM polls WHERE post_id = ?",
    ).bind(label, index + 1, postId)),
    ...(openSeconds === null ? [] : [saveClosingTime(env, postId, nowSeconds() + openSeconds)]),
  ]);
  try {
    await saving;
  } catch (error) {
    // A double click: the other request made the poll first.
    if (/UNIQUE constraint failed: polls\.post_id/.test(String(error?.message))) throw new HttpError(409, HAS_POLL);
    throw error;
  }
  return json({ ok: true }, 201);
}

// ---- voting and closing -----------------------------------------------------

async function requirePoll(request, env, idText) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  const post = await requireViewablePost(env, idText, user);
  const poll = await pollOn(env, Number(post.id));
  if (!poll) throw new HttpError(404, "that post doesn't have a poll.");
  return { user, post, poll, pollId: Number(poll.id) };
}

const assertOpen = (poll) => {
  if (isClosed(poll)) fail(409, "poll_closed");
};

async function vote(request, env, idText) {
  const { user, poll, pollId } = await requirePoll(request, env, idText);
  assertOpen(poll);
  const optionId = Number((await readJson(request)).optionId);
  // An option of some other poll is refused, or votes would cross over.
  const option = Number.isSafeInteger(optionId) && optionId > 0 &&
    await db(env).prepare("SELECT id FROM poll_options WHERE id = ? AND poll_id = ?").bind(optionId, pollId).first();
  if (!option) fail(400, "poll_choose_option");
  const now = nowSeconds();
  const saved = await db(env).prepare(
    `INSERT INTO poll_votes (poll_id, user_id, option_id, voted_at) SELECT ?, ?, ?, ? WHERE ${STILL_OPEN_SQL} ` +
      "ON CONFLICT(poll_id, user_id) DO UPDATE SET option_id = excluded.option_id, voted_at = excluded.voted_at",
  ).bind(pollId, user.id, optionId, now, pollId, now).run();
  if (!wroteRow(saved)) fail(409, "poll_closed");
  return json({ ok: true });
}

async function takeVoteBack(request, env, idText) {
  const { user, post, poll, pollId } = await requirePoll(request, env, idText);
  assertOpen(poll);
  const gone = await db(env).prepare(`DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ? AND ${STILL_OPEN_SQL}`)
    .bind(pollId, user.id, pollId, nowSeconds()).run();
  // Nothing removed: either there was no vote, or the poll just closed.
  if (!wroteRow(gone)) assertOpen((await pollOn(env, Number(post.id))) ?? { closed_at: 0 });
  return json({ ok: true });
}

async function closePoll(request, env, idText) {
  const { user, post, poll, pollId } = await requirePoll(request, env, idText);
  if (Number(post.author_id) !== user.id && !isStaff(user)) throw new HttpError(403, "only the author can close this poll.");
  if (Number(post.author_id) !== user.id) actAsStaff(request, user);
  const body = await readJson(request);
  if (Object.hasOwn(body, "closesIn")) {
    const openSeconds = openFor(body.closesIn);
    assertOpen(poll);
    const closesAt = openSeconds === null ? null : nowSeconds() + openSeconds;
    await saveClosingTime(env, Number(post.id), closesAt).run();
    return json({ ok: true, closesAt: toIso(closesAt) });
  }
  if (typeof body.closed !== "boolean") throw new HttpError(400, "say whether voting is closed.");
  await db(env).prepare("UPDATE polls SET closed_at = ? WHERE id = ?").bind(body.closed ? nowSeconds() : null, pollId).run();
  return json({ ok: true, closed: body.closed });
}

const POLL_ACTIONS = Object.freeze({ POST: createPoll, PUT: vote, DELETE: takeVoteBack, PATCH: closePoll });

export function handlePollRoutes(request, env, url, path, method) {
  const match = /^\/api\/posts\/([0-9]+)\/poll$/.exec(path);
  return match && Object.hasOwn(POLL_ACTIONS, method) ? POLL_ACTIONS[method](request, env, match[1]) : null;
}
