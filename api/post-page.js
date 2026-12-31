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

// One opened post or reply, and pages of its replies:
//   GET /api/posts/:id
//   GET /api/posts/:id/replies?before=<reply id>
//   GET /api/posts/:id/replies?after= | around= | at= | by= | word=
//       a window of replies somewhere else in the thread (thread-jumps.js)
//
// Replies come a hundred at a time, oldest first on the page, newest page
// first. Hidden replies and replies by banned members stay out for everyone;
// only the owner sees them, and only on the opened post itself.
import { visibleAttachments } from "./attachments.js";
import { readSession } from "./core/auth.js";
import { db, rows } from "./core/db.js";
import { edgeCachedJson } from "./core/edge-cache.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { isReply, requireViewablePost } from "./core/post-access.js";
import { blockBinds, loadPosts, openReplySql } from "./core/post-cards.js";
import { countPostView, publicPost } from "./core/shapers.js";
import { unpinAfterReading } from "./pin-options.js";
import { pollFor } from "./polls.js";
import { viewerMarksOn } from "./post-marks.js";
import { withPostNotices } from "./post-notices.js";
import { idsBefore, jumpIn, jumpTo } from "./thread-jumps.js";

const REPLIES_PAGE_SIZE = 100;
const JUMP_PAGE_SIZE = 40;

// How deep a post sits: 0 for a post, 1 for a reply.
const levelOf = (post) => (isReply(post) ? 1 : 0);

// The filter for one viewer's replies, over a posts alias.
const readable = (alias, viewer, seeAll) => (seeAll
  ? { sql: "", binds: [] }
  : { sql: ` AND ${openReplySql(alias, viewer)}`, binds: blockBinds(viewer) });

async function replyPage(env, viewer, parent, { before = null, seeAll = false, limit = REPLIES_PAGE_SIZE } = {}) {
  // The owner's page has hidden replies on it, and those aren't in the index.
  const ids = seeAll
    ? (await rows(db(env).prepare(`SELECT id FROM posts WHERE parent_id = ? ORDER BY id DESC LIMIT ${limit + 1}`).bind(Number(parent.id)))).map(({ id }) => Number(id))
    : await idsBefore(env, viewer, parent, before, limit + 1);
  const shown = ids.slice(0, limit);
  const found = await loadPosts(env, viewer, shown.toReversed());
  return {
    replies: found.map((row) => publicPost(row, levelOf(parent) + 1)),
    nextBefore: ids.length > limit ? shown.at(-1) : null,
  };
}

/** Adds how many replies each reply has. */
async function withReplyCounts(env, viewer, replies, seeAll = false) {
  if (!replies.length) return replies;
  const filter = readable("c", viewer, seeAll);
  // The kept numbers (migration 0370) are of public replies, one row for each
  // member. The owner's page counts hidden ones too, one by one.
  const [from, sum] = seeAll ? ["posts c", "COUNT(*)"] : ["(SELECT parent_id, author_id, n, 'public' AS visibility FROM thread_index_under) c", "SUM(c.n)"];
  const counted = await rows(db(env).prepare(
    `SELECT c.parent_id, ${sum} AS replies FROM ${from} WHERE c.parent_id IN (SELECT value FROM json_each(?))${filter.sql} GROUP BY c.parent_id`,
  ).bind(JSON.stringify(replies.map(({ id }) => id)), ...filter.binds));
  const counts = new Map(counted.map((row) => [Number(row.parent_id), Number(row.replies)]));
  return replies.map((reply) => ({ ...reply, subReplyCount: counts.get(reply.id) ?? 0 }));
}

const viewerOf = async (request, env) => (await readSession(request, env))?.user ?? null;

function pageSize(params, standard) {
  const text = params.get("limit");
  if (text === null) return standard;
  if (!/^[1-9][0-9]{0,2}$/.test(text) || Number(text) > REPLIES_PAGE_SIZE) throw new HttpError(400, `the limit must be 1–${REPLIES_PAGE_SIZE}.`);
  return Number(text);
}

async function windowPage(env, viewer, parent, jump, params) {
  const { ids, ...edges } = await jumpTo(env, viewer, parent, jump, params, pageSize(params, JUMP_PAGE_SIZE));
  const found = await loadPosts(env, viewer, ids);
  return { replies: found.map((row) => publicPost(row, levelOf(parent) + 1)), ...edges };
}

async function moreReplies(request, env, url, idText) {
  const params = url.searchParams;
  const jump = jumpIn(params);
  if (jump) await rateLimit(request, env, "thread-jump");
  const viewer = await viewerOf(request, env);
  const parent = await requireViewablePost(env, idText, viewer);
  const before = params.get("before");
  if (before !== null && !/^[1-9][0-9]{0,14}$/.test(before)) throw new HttpError(400, "that reply cursor is invalid.");
  const { replies: found, ...edges } = await (jump
    ? windowPage(env, viewer, parent, jump, params)
    : replyPage(env, viewer, parent, { before: before === null ? null : Number(before), limit: pageSize(params, REPLIES_PAGE_SIZE) }));
  const [pictures, counted] = await Promise.all([
    visibleAttachments(env, viewer, found.map(({ id }) => id)),
    // Nobody can reply to a reply's reply, so those have no count.
    isReply(parent) ? found : withReplyCounts(env, viewer, found),
  ]);
  const replies = counted.map((reply) => ({ ...reply, attachments: pictures.get(reply.id) ?? [] }));
  return json({ replies: await withPostNotices(env, viewer, replies), ...edges });
}

// Everything on the page besides the post itself.
async function pageAround(env, viewer, row, post) {
  const seeAll = viewer?.role === "owner";
  const [page, marks, poll] = await Promise.all([
    replyPage(env, viewer, row, { seeAll }),
    viewerMarksOn(env, viewer, row),
    pollFor(env, row, viewer),
  ]);
  const [pictures, counted] = await Promise.all([
    visibleAttachments(env, viewer, [post.id, ...page.replies.map(({ id }) => id)]),
    withReplyCounts(env, viewer, page.replies, seeAll),
  ]);
  const [{ notice }, ...replies] = await withPostNotices(env, viewer, [post, ...counted]);
  return {
    replies: replies.map((reply) => ({ ...reply, attachments: pictures.get(reply.id) ?? [] })),
    repliesNextBefore: page.nextBefore,
    attachments: pictures.get(post.id) ?? [],
    ...marks,
    ...(poll ? { poll } : {}),
    ...(notice ? { notice } : {}),
  };
}

async function openPost(request, env, idText, ctx) {
  const viewer = await viewerOf(request, env);
  const row = await requireViewablePost(env, idText, viewer);
  const id = Number(row.id);
  // Every open by someone else is a view, and this one shows in its own reply.
  if (viewer?.id !== Number(row.author_id)) countPostView(id);
  unpinAfterReading(request, env, ctx, row, viewer);
  const post = publicPost(row, levelOf(row));
  // Guests share one copy of the rest for a minute. The post itself was just
  // read and checked, so a hidden or deleted one is gone for them at once.
  const around = await (viewer
    ? pageAround(env, viewer, row, post)
    : edgeCachedJson(request, env, `/api/posts/${id}/tail`, () => pageAround(env, null, row, post)));
  return json({ ...post, ...around });
}

export function handlePostPageRoutes(request, env, url, path, method, ctx) {
  const match = method === "GET" ? /^\/api\/posts\/([0-9]+)(\/replies)?$/.exec(path) : null;
  if (!match) return null;
  return match[2] ? moreReplies(request, env, url, match[1]) : openPost(request, env, match[1], ctx);
}
