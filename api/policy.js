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

// Policy posts (module discourse-policy): staff turn a post into something
// members say "i accept" to. A new version asks everybody again.
//
//   GET    /api/policy?post=1     { policy, canManage, canAccept }
//   PUT    /api/policy            { post }  make it a policy (staff)
//   DELETE /api/policy?post=1     stop (staff)
//   POST   /api/policy/bump       { post }  next version (staff)
//   POST   /api/policy/accept     { post }
//
// Only staff see who accepted; members see how many did, and themselves.
import { actAsStaff, readSession } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isReply, sentPostId, viewablePost } from "./core/post-access.js";
import { isStaffViewer } from "./core/roles.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startMemberWrite } from "./core/writers.js";

const MAX_NAMES = 100;

const policyVersion = async (env, postId) =>
  (await db(env).prepare("SELECT version FROM post_policies WHERE post_id = ?").bind(postId).first())?.version ?? null;

const whoAccepted = (env, postId, version) => rows(db(env).prepare(
  "SELECT u.username, a.accepted_at FROM policy_acceptances a JOIN users u ON u.id = a.user_id " +
    "WHERE a.post_id = ? AND a.version = ? ORDER BY a.accepted_at DESC, a.user_id DESC LIMIT ?",
).bind(postId, version, MAX_NAMES));

async function policyState(env, postId, viewer) {
  const canManage = isStaffViewer(viewer);
  const canAccept = viewer !== null;
  const version = await policyVersion(env, postId);
  if (version === null) return json({ policy: null, canManage, canAccept });
  // A banned member's yes leaves the count everyone sees, never the staff one;
  // the ban filter trims only that public count, never the viewer's own `mine`.
  const totalExpr = canManage ? "COUNT(*)" : `COALESCE(SUM(NOT ${ACTIVE_BAN_SQL("a.user_id")}), 0)`;
  const { total, mine } = await db(env).prepare(
    `SELECT ${totalExpr} AS total, COALESCE(SUM(a.user_id = ?), 0) AS mine FROM policy_acceptances a ` +
      "WHERE a.post_id = ? AND a.version = ?",
  ).bind(viewer?.id ?? 0, postId, version).first();
  const names = canManage ? await whoAccepted(env, postId, version) : null;
  return json({
    policy: {
      version: Number(version),
      acceptedCount: Number(total),
      accepted: Number(mine) > 0,
      ...(names && { members: names.map(({ username, accepted_at: at }) => ({ username, acceptedAt: Number(at) })) }),
    },
    canManage,
    canAccept,
  });
}

async function read(request, env, url) {
  await rateLimit(request, env, "read");
  const postId = sentPostId(url.searchParams.get("post"));
  const viewer = (await readSession(request, env))?.user ?? null;
  const post = await viewablePost(env, postId, viewer);
  return !post || isReply(post) ? json({ policy: null, canManage: false, canAccept: false }) : policyState(env, postId, viewer);
}

async function startOn(request, env, postId) {
  const user = await startMemberWrite(request, env, "policy:");
  const post = await viewablePost(env, postId, user);
  if (!post || isReply(post)) fail(404, "thread_not_found");
  return user;
}

async function startManaging(request, env, postId) {
  const user = await startOn(request, env, postId);
  if (!isStaffViewer(user)) throw new HttpError(403, "only admins can change a policy.");
  actAsStaff(request, user);
  return user;
}

const bodyPostId = async (request) => sentPostId((await readJson(request)).post);
const notAPolicy = () => new HttpError(404, "this post isn't a policy (anymore).");

async function accept(request, env) {
  const postId = await bodyPostId(request);
  const user = await startOn(request, env, postId);
  // Accepts the version there is while writing. The page doesn't say which one
  // it showed, so a new version a moment ago counts as accepted too.
  const saved = await db(env).prepare(
    "INSERT INTO policy_acceptances (post_id, user_id, version, accepted_at) SELECT post_id, ?, version, ? FROM post_policies WHERE post_id = ? " +
      "ON CONFLICT(post_id, user_id) DO UPDATE SET version = excluded.version, accepted_at = excluded.accepted_at",
  ).bind(user.id, nowSeconds(), postId).run();
  if (!wroteRow(saved)) throw notAPolicy();
  return policyState(env, postId, user);
}

async function start(request, env) {
  const postId = await bodyPostId(request);
  const user = await startManaging(request, env, postId);
  const now = nowSeconds();
  await db(env).prepare(
    "INSERT INTO post_policies (post_id, version, created_by, created_at, updated_at) VALUES (?, 1, ?, ?, ?) ON CONFLICT(post_id) DO NOTHING",
  ).bind(postId, user.id, now, now).run();
  return policyState(env, postId, user);
}

async function bump(request, env) {
  const postId = await bodyPostId(request);
  const user = await startManaging(request, env, postId);
  const bumped = await db(env).prepare("UPDATE post_policies SET version = version + 1, updated_at = ? WHERE post_id = ?")
    .bind(nowSeconds(), postId).run();
  if (!wroteRow(bumped)) throw notAPolicy();
  return policyState(env, postId, user);
}

async function stop(request, env, url) {
  const postId = sentPostId(url.searchParams.get("post"));
  await startManaging(request, env, postId);
  await db(env).prepare("DELETE FROM post_policies WHERE post_id = ?").bind(postId).run();
  return json({ policy: null, canManage: true, canAccept: true });
}

const ROUTES = Object.freeze({
  "/api/policy": { GET: read, PUT: start, DELETE: stop },
  "/api/policy/accept": { POST: accept },
  "/api/policy/bump": { POST: bump },
});

export function handlePolicyRoutes(request, env, url, path, method) {
  if (!Object.hasOwn(ROUTES, path)) return null;
  return (ROUTES[path][method] ?? fail(405, "method_not_supported"))(request, env, url);
}
