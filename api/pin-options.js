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

// Pinning with options, and putting a pin away for yourself. What is stored
// and why: api/core/pins.js. Both are 404 while the module is off.
//   PUT  /api/admin/threads/:id/pin-options   { until, global }   staff
//   POST /api/threads/:id/pin-clear                               members
import { assertNotBanned, requireStaff, requireUser } from "./core/auth.js";
import { inBackground } from "./core/background.js";
import { db, nowSeconds } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { PIN_OPTIONS_MODULE, forgetPinStatements, pinOptionStatements, putPinAway } from "./core/pins.js";
import { isReply } from "./core/post-access.js";
import { getSetting } from "./core/settings.js";
import { postById } from "./core/shapers.js";
import { canViewPost } from "./core/visibility.js";

const MAX_PIN_SECONDS = 5 * 365 * 24 * 60 * 60;

const isPinned = (post) => post.pinned_at !== null && post.pinned_at !== undefined;

// null: pinned until someone unpins it.
function endDate(value, now) {
  if (value === null || value === undefined || value === "") return null;
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds) || seconds <= now || seconds > now + MAX_PIN_SECONDS) {
    throw new HttpError(400, "that end date doesn't work. pick a day in the future (up to five years out).");
  }
  return seconds;
}

function threadId(text) {
  const id = Number(text);
  if (!Number.isSafeInteger(id) || id < 1) fail(404, "thread_not_found");
  return id;
}

async function pinWithOptions(request, env, postId) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `pin-options:${user.id}`);
  const body = await readJson(request);
  const now = nowSeconds();
  const options = { until: endDate(body.until, now), global: body.global !== false };
  const post = await db(env).prepare("SELECT id, parent_id FROM posts WHERE id = ? LIMIT 1").bind(postId).first();
  if (!post) fail(404, "thread_not_found");
  if (isReply(post)) throw new HttpError(400, "only a post can be pinned, not a reply.");
  // One batch, so a pin never stands with only half of its options. The new
  // pinned_at also brings it back for members who put the old pin away.
  const [pinned] = await db(env).batch([
    db(env).prepare("UPDATE posts SET pinned_at = ? WHERE id = ? AND parent_id IS NULL").bind(now, postId),
    ...forgetPinStatements(env, postId),
    ...pinOptionStatements(env, postId, options, now),
  ]);
  requireRowChanged(pinned);
  return json({ ok: true, postId, pinned: true, ...options });
}

async function unpinForMe(request, env, postId) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", `pin-clear:${user.id}`);
  const post = await postById(env, postId, user.id);
  if (!post || !(await canViewPost(env, post, user))) fail(404, "thread_not_found");
  if (isReply(post) || !isPinned(post)) throw new HttpError(409, "this post isn't pinned.");
  await putPinAway(env, postId, user.id, post.pinned_at, nowSeconds());
  return json({ ok: true, postId, pinned: false });
}

const ROUTES = Object.freeze([
  { path: /^\/api\/admin\/threads\/(\d+)\/pin-options$/, method: "PUT", run: pinWithOptions },
  { path: /^\/api\/threads\/(\d+)\/pin-clear$/, method: "POST", run: unpinForMe },
]);

export function handlePinOptionsRoutes(request, env, url, path, method) {
  for (const route of ROUTES) {
    const match = route.path.exec(path);
    if (!match) continue;
    if (method !== route.method) fail(405, "method_not_supported");
    return route.run(request, env, threadId(match[1]));
  }
  return null;
}

/** Opening a pinned post puts its pin away for that member, where staff turned that on. */
export function unpinAfterReading(request, env, ctx, post, viewer) {
  if (!viewer || isReply(post) || !isPinned(post)) return null;
  return inBackground(ctx, "unpinning a read post", async () => {
    if (!(await isModuleOn(env, PIN_OPTIONS_MODULE, request))) return;
    if (!(await getSetting(env, "automatically_unpin_topics", request))) return;
    await putPinAway(env, Number(post.id), viewer.id, post.pinned_at, nowSeconds());
  });
}
