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

// v4.0 plan 2 composer (Task 7 shaping), final sweep applied: every route
// has split into boards.mjs, posts-feed.mjs, posts-write.mjs, replies.mjs,
// search.mjs; the suggestion-status route lives here; this module imports the handlers and
// composes the pinned POST_ROUTE_HANDLERS chain. (bookmarks.mjs and
// search.mjs import banFilterSql and profiles.mjs imports listRootPosts
// from posts-feed.mjs directly; the FK strings live on posts-write.mjs
// with their test.)
import { forumDb } from "./core/forum-db.ts";
import { GENERAL_BOARD_DEFAULT, SUGGESTIONS_BOARD } from "./boards.ts";
import { assertCanPublish, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { postById } from "./core/shapers.ts";
// v4.0 plan 2, Task 3: feed/detail reads moved to api/posts-feed.ts.
import {
  handlePostDetailRoute,
  handlePostFeedRoute,
} from "./posts-feed.ts";
// v4.0 plan 2, Task 6: search moved to its module; the suggestion-status
// route lives at the bottom of this file.
import { handleSearchRoute } from "./search.ts";
// v4.0 plan 2, Task 5: the write routes + idempotency family + staged
// attachment persistence moved to api/posts-write.ts (its surface is pinned
// by tests/posts-write-module.test.ts; the composer re-exports several
// until the final sweep re-points importers).
import {
  handlePostCreateRoute,
  handlePostDeleteRoute,
  handlePostEditHistoryRoute,
  handlePostEditRoute,
  handleReactionDeleteRoute,
  handleReactionRoute,
} from "./posts-write.ts";
// v4.0 plan 2, Task 4: the reply routes moved to api/replies.ts.
import {
  handleRepliesReadRoute,
  handleReplyCreateRoute,
} from "./replies.ts";
// The dispatch order IS the API contract (first handler claiming a route
// wins), so the chain lives here as an exported constant — tests/post-route-
// order.test.ts pins the exact sequence, and the plan-2 split composer must
// assemble these same twelve from the split modules in this same order.
const POST_ROUTE_HANDLERS = [handlePostFeedRoute, handleRepliesReadRoute, handlePostDetailRoute, handleReplyCreateRoute, handlePostCreateRoute, handlePostEditRoute, handlePostEditHistoryRoute, handlePostDeleteRoute, handleReactionRoute, handleReactionDeleteRoute, handleSuggestionStatusRoute, handleSearchRoute];

async function handlePostRoutes(request: Request, env: Env, url: URL, path: string, method: string, ctx: ExecutionContext) {
  const handlers = POST_ROUTE_HANDLERS;
  for (const handler of handlers) {
    const response = await handler(request, env, url, path, method, ctx);
    if (response) return response;
  }
  return null;
}

// The posts surface's public faces, in one place:
//   handlePostRoutes — the dispatcher worker.ts mounts
//   POST_ROUTE_HANDLERS — the pinned chain (tests/post-route-order.test.ts)
export {
  POST_ROUTE_HANDLERS,
  handlePostRoutes,
};

// v4.0 plan 2, Task 6: the staff suggestion-status route. Moved verbatim
// from api/posts.ts. (SUGGESTION_SCORE_SQL — the Suggestions feed's ORDER BY
// — stays in boards.mjs per the Task-2 ledger resolution; this module needs
// only the board constants.)

// Suggestion status (v3.1): staff mark a suggestion thread resolved or
// declined, or reopen it. Suggestions-board ROOTS only — replies never carry
// a status. Reopening is idempotent (an already-open thread stays open);
// setting a status must apply (a vanished post 404s above).
export async function handleSuggestionStatusRoute(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  const db = forumDb(env);
  const match = path.match(/^\/api\/posts\/([0-9]+)\/suggestion-status$/);
  if (!match) return null;
  if (method !== "POST") throw new HttpError(405, "that method isn't supported.");
  const session = await requireStaff(request, env);
  await assertCanPublish(env, session.user.id);
  await rateLimit(request, env, "write");
  const postId = Number(match[1]);
  if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
  const post = await postById(env, postId, session.user.id);
  if (!post || post.parent_id !== null) throw new HttpError(404, "couldn't find that post.");
  if ((post.board || GENERAL_BOARD_DEFAULT) !== SUGGESTIONS_BOARD) {
    throw new HttpError(400, "only suggestions can be marked resolved or declined.");
  }
  const body = await readJson(request);
  if (body.status === undefined) throw new HttpError(400, "pick a suggestion status.");
  if (body.status === "open") {
    await db.prepare(
      "UPDATE posts SET suggestion_status = NULL, suggestion_decided_by = NULL, suggestion_decided_at = NULL WHERE id = ?",
    ).bind(postId).run();
    return json({ ok: true, suggestionStatus: null });
  }
  if (body.status !== "resolved" && body.status !== "declined") {
    throw new HttpError(400, "pick resolved, declined or open.");
  }
  const result = await db.prepare(
    "UPDATE posts SET suggestion_status = ?, suggestion_decided_by = ?, suggestion_decided_at = ? WHERE id = ?",
  ).bind(body.status, session.user.id, nowSeconds(), postId).run();
  requireMutationApplied(result);
  return json({ ok: true, suggestionStatus: body.status });
}
