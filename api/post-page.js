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
//
// Replies come a hundred at a time, oldest first on the page, newest page
// first. Hidden replies and replies by banned members stay out for everyone;
// only the owner sees them, and only on the opened post itself.
import { visibleAttachments } from "./attachments.js";
import { readSession } from "./core/auth.js";
import { db, rows } from "./core/db.js";
import { edgeCachedJson } from "./core/edge-cache.js";
import { HttpError, json } from "./core/http.js";
import { isReply, requireViewablePost } from "./core/post-access.js";
import { blockBinds, openReplySql } from "./core/post-cards.js";
import { POST_SELECT, countPostView, publicPost } from "./core/shapers.js";
import { missingPictures } from "./packed/pictures.js";
import { packedReplies } from "./packed/read.js";
import { unpinAfterReading } from "./pin-options.js";
import { pollFor } from "./polls.js";
import { viewerMarksOn } from "./post-marks.js";
import { withPostNotices } from "./post-notices.js";
import { isMarkedReady } from "./ready/mark.js";

const REPLIES_PAGE_SIZE = 100;

// How deep a post sits: 0 for a post, 1 for a reply.
const levelOf = (post) => (isReply(post) ? 1 : 0);

// The filter for one viewer's replies, over a posts alias.
const readable = (alias, viewer, seeAll) => (seeAll
  ? { sql: "", binds: [] }
  : { sql: ` AND ${openReplySql(alias, viewer)}`, binds: blockBinds(viewer) });

async function replyPage(env, viewer, parent, { before = null, seeAll = false } = {}) {
  const filter = readable("p", viewer, seeAll);
  const limit = REPLIES_PAGE_SIZE + 1;
  const [live, packed] = await Promise.all([
    rows(db(env).prepare(
      `${POST_SELECT}WHERE p.parent_id = ?${before === null ? "" : " AND p.id < ?"}${filter.sql} ORDER BY p.id DESC LIMIT ${limit}`,
    ).bind(viewer?.id ?? -1, Number(parent.id), ...(before === null ? [] : [before]), ...filter.binds)),
    packedReplies(env, viewer, Number(parent.id), { before, limit, seeAll }),
  ]);
  const found = [...live, ...packed.rows].filter(({ id }) => packed.next === null || Number(id) >= packed.next)
    .sort((a, b) => Number(b.id) - Number(a.id));
  const shown = found.slice(0, REPLIES_PAGE_SIZE);
  return {
    rows: shown,
    replies: shown.map((row) => publicPost(row, levelOf(parent) + 1)).reverse(),
    packedCounts: packed.counts,
    nextBefore: found.length > REPLIES_PAGE_SIZE ? Number(shown.at(-1).id) : packed.next,
  };
}

/** Adds how many replies each reply has. */
async function withReplyCounts(env, viewer, { replies, packedCounts }, seeAll = false) {
  if (!replies.length) return replies;
  const filter = readable("c", viewer, seeAll);
  const counted = await rows(db(env).prepare(
    `SELECT c.parent_id, COUNT(*) AS replies FROM posts c WHERE c.parent_id IN (SELECT value FROM json_each(?))${filter.sql} GROUP BY c.parent_id`,
  ).bind(JSON.stringify(replies.map(({ id }) => id)), ...filter.binds));
  const counts = new Map(counted.map((row) => [Number(row.parent_id), Number(row.replies)]));
  return replies.map((reply) => ({ ...reply, subReplyCount: (counts.get(reply.id) ?? 0) + (packedCounts.get(reply.id) ?? 0) }));
}

// `missingPictures` is only there for a post out of an old forum that lacks some.
const picturesFor = (id, pictures, missing) => ({ attachments: pictures.get(id) ?? [], ...(missing.has(id) ? { missingPictures: missing.get(id) } : {}) });

const viewerOf = async (request, env) => (await readSession(request, env))?.user ?? null;

async function moreReplies(request, env, url, idText) {
  const viewer = await viewerOf(request, env);
  const parent = await requireViewablePost(env, idText, viewer);
  const before = url.searchParams.get("before");
  if (before !== null && !/^[1-9][0-9]{0,14}$/.test(before)) throw new HttpError(400, "that reply cursor is invalid.");
  const page = await replyPage(env, viewer, parent, { before: before === null ? null : Number(before) });
  const [pictures, missing, counted] = await Promise.all([
    visibleAttachments(env, viewer, page.replies.map(({ id }) => id)),
    missingPictures(env, page.rows),
    // Nobody can reply to a reply's reply, so those have no count.
    isReply(parent) ? page.replies : withReplyCounts(env, viewer, page),
  ]);
  const replies = counted.map((reply) => ({ ...reply, ...picturesFor(reply.id, pictures, missing) }));
  return json({ replies: await withPostNotices(env, viewer, replies), nextBefore: page.nextBefore });
}

// Everything on the page besides the post itself.
async function pageAround(env, viewer, row, post) {
  const seeAll = viewer?.role === "owner";
  const [page, marks, poll] = await Promise.all([
    replyPage(env, viewer, row, { seeAll }),
    viewerMarksOn(env, viewer, row),
    pollFor(env, row, viewer),
  ]);
  const [pictures, missing, counted] = await Promise.all([
    visibleAttachments(env, viewer, [post.id, ...page.replies.map(({ id }) => id)]),
    missingPictures(env, [row, ...page.rows]),
    withReplyCounts(env, viewer, page, seeAll),
  ]);
  const [{ notice }, ...replies] = await withPostNotices(env, viewer, [post, ...counted]);
  return {
    replies: replies.map((reply) => ({ ...reply, ...picturesFor(reply.id, pictures, missing) })),
    repliesNextBefore: page.nextBefore,
    ...picturesFor(post.id, pictures, missing),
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
  if (viewer?.id !== Number(row.author_id) && !isMarkedReady(request)) countPostView(id);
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
