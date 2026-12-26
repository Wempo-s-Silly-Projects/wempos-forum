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

// Policy posts (Discourse-parity C7; Discourse's discourse-policy plugin),
// rebuilt for this forum (no Discourse code). An admin turns a root post
// into a policy; every member who can see the post gets an "I accept"
// button. Bumping the version asks everyone to accept again. Staff see who
// accepted; members only see the count and their own state (Discourse leaked
// member lists in GHSA-jc5r-rm2j-mh4x). Every route checks the viewer can
// see the post (CVE-2026-26207) and only staff can make, bump or stop a
// policy (CVE-2026-29072). No groups, no revoke, no reminders.
// Off by default (the "discourse-policy" module).
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { canViewPost } from "./core/visibility.ts";

export const POLICY_MODULE = "discourse-policy";
export const MAX_POLICY_MEMBERS = 100;
const ROUTE = "/api/policy";
const NO_STORE = { "Cache-Control": "no-store" };

type PostRow = { id: number; author_id: number; parent_id: number | null; visibility: string };
type Viewer = { id: number; role: string };
type PolicyRow = { version: number };
export type PolicyState = {
  policy: { version: number; acceptedCount: number; accepted: boolean; members?: { username: string; acceptedAt: number }[] } | null;
  canManage: boolean;
  canAccept: boolean;
};

const POST_SQL = "SELECT id, author_id, parent_id, visibility FROM posts WHERE id = ? LIMIT 1";

export function positivePostId(value: unknown): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, "send the post's id.");
  return Number(text);
}

async function readViewer(request: Request, env: Env): Promise<Viewer | null> {
  const session = await readSession(request, env).catch(() => null);
  return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
}

// The post, if this viewer may see it and it's a root post; null otherwise.
async function visibleRoot(env: Env, postId: number, viewer: Viewer | null): Promise<PostRow | null> {
  const row = await forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();
  if (!row || row.parent_id !== null || !(await canViewPost(env, row, viewer))) return null;
  return row;
}

async function readPolicy(env: Env, postId: number): Promise<PolicyRow | null> {
  return forumDb(env).prepare("SELECT version FROM post_policies WHERE post_id = ? LIMIT 1").bind(postId).first<PolicyRow>();
}

export async function policyState(env: Env, postId: number, viewer: Viewer | null): Promise<PolicyState> {
  const canManage = Boolean(viewer) && isAdminOrOwner(viewer?.role);
  const canAccept = Boolean(viewer);
  const policy = await readPolicy(env, postId);
  if (!policy) return { policy: null, canManage, canAccept };
  const version = Number(policy.version);
  const counted = await forumDb(env).prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(user_id = ?), 0) AS mine FROM policy_acceptances WHERE post_id = ? AND version = ?",
  ).bind(viewer?.id ?? 0, postId, version).first<{ n: number; mine: number }>();
  const state: NonNullable<PolicyState["policy"]> = {
    version, acceptedCount: Number(counted?.n ?? 0), accepted: Number(counted?.mine ?? 0) > 0,
  };
  if (canManage) {
    const { results = [] } = await forumDb(env).prepare(
      "SELECT u.username, a.accepted_at FROM policy_acceptances a JOIN users u ON u.id = a.user_id " +
      "WHERE a.post_id = ? AND a.version = ? ORDER BY a.accepted_at DESC, a.user_id DESC LIMIT ?",
    ).bind(postId, version, MAX_POLICY_MEMBERS).all<{ username: string; accepted_at: number }>();
    state.members = results.map((row) => ({ username: row.username, acceptedAt: Number(row.accepted_at) }));
  }
  return { policy: state, canManage, canAccept };
}

async function readOne(request: Request, env: Env, url: URL): Promise<Response> {
  const postId = positivePostId(url.searchParams.get("post"));
  const viewer = await readViewer(request, env);
  if (!(await visibleRoot(env, postId, viewer))) return json({ policy: null, canManage: false, canAccept: false }, 200, NO_STORE);
  return json(await policyState(env, postId, viewer), 200, NO_STORE);
}

// A signed-in, unbanned viewer who can see the root post, rate-limited.
async function actor(request: Request, env: Env, postId: number): Promise<Viewer> {
  const session = await requireUser(request, env);
  const viewer = { id: Number(session.user.id), role: String(session.user.role) };
  await assertNotBanned(env, viewer.id);
  await rateLimit(request, env, "write", "policy:" + viewer.id);
  if (!(await visibleRoot(env, postId, viewer))) throw new HttpError(404, "that post doesn't seem to exist anymore.");
  return viewer;
}

function requireStaff(viewer: Viewer): void {
  if (!isAdminOrOwner(viewer.role)) throw new HttpError(403, "only admins can change a policy.");
}

async function postIdFromBody(request: Request): Promise<number> {
  const body = await readJson(request);
  return positivePostId(body?.post);
}

async function accept(request: Request, env: Env): Promise<Response> {
  const postId = await postIdFromBody(request);
  const viewer = await actor(request, env, postId);
  const policy = await readPolicy(env, postId);
  if (!policy) throw new HttpError(404, "this post isn't a policy (anymore).");
  await forumDb(env).prepare(
    "INSERT INTO policy_acceptances (post_id, user_id, version, accepted_at) VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(post_id, user_id) DO UPDATE SET version = excluded.version, accepted_at = excluded.accepted_at",
  ).bind(postId, viewer.id, Number(policy.version), nowSeconds()).run();
  return json(await policyState(env, postId, viewer));
}

async function create(request: Request, env: Env): Promise<Response> {
  const postId = await postIdFromBody(request);
  const viewer = await actor(request, env, postId);
  requireStaff(viewer);
  const now = nowSeconds();
  await forumDb(env).prepare(
    "INSERT INTO post_policies (post_id, version, created_by, created_at, updated_at) VALUES (?, 1, ?, ?, ?) " +
    "ON CONFLICT(post_id) DO NOTHING",
  ).bind(postId, viewer.id, now, now).run();
  return json(await policyState(env, postId, viewer));
}

async function bump(request: Request, env: Env): Promise<Response> {
  const postId = await postIdFromBody(request);
  const viewer = await actor(request, env, postId);
  requireStaff(viewer);
  const result = await forumDb(env).prepare(
    "UPDATE post_policies SET version = version + 1, updated_at = ? WHERE post_id = ?",
  ).bind(nowSeconds(), postId).run();
  if (!result.meta?.changes) throw new HttpError(404, "this post isn't a policy (anymore).");
  return json(await policyState(env, postId, viewer));
}

async function stop(request: Request, env: Env, url: URL): Promise<Response> {
  const postId = positivePostId(url.searchParams.get("post"));
  const viewer = await actor(request, env, postId);
  requireStaff(viewer);
  await forumDb(env).prepare("DELETE FROM post_policies WHERE post_id = ?").bind(postId).run();
  return json({ policy: null, canManage: true, canAccept: true });
}

export async function handlePolicyRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path === ROUTE + "/accept") {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return accept(request, env);
  }
  if (path === ROUTE + "/bump") {
    if (method !== "POST") throw new HttpError(405, ERROR_CODES.method_not_supported);
    return bump(request, env);
  }
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    return readOne(request, env, url);
  }
  if (method === "PUT") return create(request, env);
  if (method === "DELETE") return stop(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
