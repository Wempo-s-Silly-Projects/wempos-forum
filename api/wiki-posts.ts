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

// Wiki posts (Discourse-parity A6, module wiki-posts; core in Discourse): a
// post marked as a wiki can be edited by more people than its author.
// Discourse's two settings keep their names here:
//   edit_wiki_post_allowed_groups  who may edit a wiki post (members by
//                                  default, Discourse's trust level 1; or
//                                  staff only);
//   self_wiki_allowed_groups       who may turn their OWN post into a wiki
//                                  (staff by default, since there's no trust
//                                  level 3 here; or members).
// Staff can turn any public post into a wiki or back. Each flag is a
// `wiki.<post id>` row in site_settings holding {author, by, at} (no
// migration), and a row only counts while it names the post's real author.
// Only public posts can be wikis. The edit itself still goes through
// PATCH /api/posts/:id (api/posts-write.ts), which asks canEditWiki().
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";
import { canViewPost, publicChainSql } from "./core/visibility.ts";

export const WIKI_MODULE = "wiki-posts";
export const WIKI_PREFIX = "wiki.";
export const MAX_WIKI_LIST = 50;
const ROUTE = "/api/wiki-posts";
const NO_STORE = { "Cache-Control": "no-store" };

type Viewer = { id: number; role: string };
type PostRow = {
  id: number; author_id: number; parent_id: number | null; visibility: string; board: string | null; created_at: number;
};
type ListRow = { id: number; author_id: number; created_at: number; wiki: number };
export type WikiPostLike = {
  readonly id?: unknown; readonly author_id?: unknown; readonly parent_id?: unknown; readonly visibility?: unknown;
};

const POST_SQL = "SELECT id, author_id, parent_id, visibility, board, created_at FROM posts WHERE id = ? LIMIT 1";

// The flag is live only while its row names the post's actual author.
const LIVE_WIKI_SQL = (alias: string): string =>
  "EXISTS (SELECT 1 FROM site_settings w WHERE w.key = '" + WIKI_PREFIX + "' || " + alias + ".id " +
  "AND json_valid(w.value) AND CAST(json_extract(w.value, '$.author') AS INTEGER) = " + alias + ".author_id)";

export const wikiKey = (postId: number): string => WIKI_PREFIX + postId;

const isStaff = (viewer: Viewer | null): boolean => viewer?.role === "owner" || viewer?.role === "admin";

function positiveId(value: unknown, message: string): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, message);
  return Number(text);
}

async function readViewer(request: Request, env: Env): Promise<Viewer | null> {
  const session = await readSession(request, env).catch(() => null);
  return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
}

async function editGroupAllows(env: Env, request: Request, viewer: Viewer | null): Promise<boolean> {
  if (!viewer) return false;
  if (isStaff(viewer)) return true;
  return (await getSetting(env, "edit_wiki_post_allowed_groups", request)) === "members";
}

async function selfWikiAllowed(env: Env, request: Request, viewer: Viewer): Promise<boolean> {
  if (isStaff(viewer)) return true;
  return (await getSetting(env, "self_wiki_allowed_groups", request)) === "members";
}

// Discourse: a member may only wiki their own post while it can still be edited.
async function editWindowOpen(env: Env, request: Request): Promise<(createdAt: number) => boolean> {
  const minutes = Number(await getSetting(env, "post_edit_time_limit", request));
  const now = nowSeconds();
  return (createdAt) => !(minutes > 0 && now - Number(createdAt) > minutes * 60);
}

// Used by the edit route: may this signed-in person edit this post because it
// is a wiki? Off module, non-public post, a dead flag, a group the setting
// leaves out, or a post they can't see (blocks, banned author, hidden parent)
// all say no. The caller re-checks the flag in its UPDATE (TOCTOU).
export async function canEditWiki(
  env: Env, request: Request, post: WikiPostLike | null | undefined, user: { readonly id?: unknown; readonly role?: unknown },
): Promise<boolean> {
  if (!post || String(post.visibility) !== "public") return false;
  if (!(await isModuleOn(env, WIKI_MODULE, request))) return false;
  const viewer = { id: Number(user.id), role: String(user.role) };
  if (!(await editGroupAllows(env, request, viewer))) return false;
  const live = await forumDb(env).prepare(
    "SELECT 1 AS ok FROM posts p WHERE p.id = ? AND " + LIVE_WIKI_SQL("p") + " AND " + publicChainSql("p") + " LIMIT 1",
  ).bind(Number(post.id)).first();
  if (!live) return false;
  return canViewPost(env, post, viewer);
}

// The UPDATE guard the edit route adds for a wiki edit: the flag must still
// be live and the post still public when the write lands.
export const WIKI_EDIT_GUARD_SQL = "visibility = 'public' AND " + LIVE_WIKI_SQL("posts");

async function readMany(request: Request, env: Env, raw: string): Promise<Response> {
  const ids = [...new Set(raw.split(",").map((part) => positiveId(part.trim(), "send post ids, separated by commas.")))];
  if (ids.length > MAX_WIKI_LIST) throw new HttpError(400, "that's too many posts at once.");
  if (!ids.length) return json({ wiki: [], canEdit: [], canToggle: [] }, 200, NO_STORE);
  const viewer = await readViewer(request, env);
  const blocks = viewerBlockFilterSql(viewer, "p.author_id");
  const binds: unknown[] = [...ids];
  if (blocks && viewer) binds.push(viewer.id, viewer.id);
  const { results = [] } = await forumDb(env).prepare(
    "SELECT p.id, p.author_id, p.created_at, " + LIVE_WIKI_SQL("p") + " AS wiki FROM posts p " +
    "WHERE p.id IN (" + ids.map(() => "?").join(", ") + ") AND " + publicChainSql("p") + blocks,
  ).bind(...binds).all<ListRow>();
  const rows = [...results].sort((a, b) => Number(a.id) - Number(b.id));
  const wiki = rows.filter((row) => Number(row.wiki) === 1).map((row) => Number(row.id));
  if (!viewer) return json({ wiki, canEdit: [], canToggle: [] }, 200, NO_STORE);
  const [canEditAny, selfOk, open] = await Promise.all([
    editGroupAllows(env, request, viewer), selfWikiAllowed(env, request, viewer), editWindowOpen(env, request),
  ]);
  // Authors already have their own edit button, so canEdit lists other people's wikis.
  const canEdit = canEditAny
    ? rows.filter((row) => Number(row.wiki) === 1 && Number(row.author_id) !== viewer.id).map((row) => Number(row.id))
    : [];
  const canToggle = rows.filter((row) => isStaff(viewer) ||
    (selfOk && Number(row.author_id) === viewer.id && open(row.created_at))).map((row) => Number(row.id));
  return json({ wiki, canEdit, canToggle }, 200, NO_STORE);
}

async function setWiki(request: Request, env: Env, url: URL, on: boolean): Promise<Response> {
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  const session = await requireUser(request, env);
  const viewer = { id: Number(session.user.id), role: String(session.user.role) };
  await assertNotBanned(env, viewer.id);
  await rateLimit(request, env, "write", "wiki:" + viewer.id);
  const row = await forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();
  if (!row || row.visibility !== "public" || !(await canViewPost(env, row, viewer))) {
    throw new HttpError(404, "that post doesn't seem to exist anymore.");
  }
  const own = Number(row.author_id) === viewer.id;
  const allowed = isStaff(viewer) ||
    (own && (await selfWikiAllowed(env, request, viewer)) && (await editWindowOpen(env, request))(row.created_at));
  if (!allowed) throw new HttpError(403, "you can't change whether this post is a wiki.");
  if (on) {
    const now = nowSeconds();
    await forumDb(env).prepare(
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(wikiKey(postId), JSON.stringify({ author: Number(row.author_id), by: viewer.id, at: now }), now).run();
  } else {
    await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(wikiKey(postId)).run();
  }
  return json({ ok: true, wiki: on });
}

export async function handleWikiPostRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    return readMany(request, env, url.searchParams.get("posts") ?? "");
  }
  if (method === "PUT") return setWiki(request, env, url, true);
  if (method === "DELETE") return setWiki(request, env, url, false);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
