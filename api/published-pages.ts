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

// Published pages (Discourse-parity A27; Discourse's enable_page_publishing),
// rebuilt for this forum (no Discourse code). Staff give a public post its
// own clean address, /pub/<slug>: the post as a plain reading page, without
// the forum around it. Off by default (the "page-publishing" module).
// State is two site_settings rows per page, no table:
//   published_page.<post id>  -> JSON { slug, by, at }
//   published_slug.<slug>     -> the post id
//
//   GET    /api/published-pages/<slug>        -> { page: { slug, postId, title, body, author, createdAt, publishedAt } }
//   GET    /api/published-pages?post=<id>     -> { slug, canPublish }
//   PUT    /api/published-pages?post=<id> {slug}  (staff)
//   DELETE /api/published-pages?post=<id>         (staff)
//
// Discourse lesson (CVE-2026-144512: a published page stayed readable after
// its topic was turned into a private message): nothing is cached or copied.
// Every read loads the live post and runs canViewPost for the reader, so a
// post that's hidden, deleted, made a reply, or by a banned author stops
// showing at once, and a blocked pair sees "not found". Published pages also
// follow login_required like every other page (Discourse's
// show_published_pages_login_required stays off: not in v1).
import { forumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, readSession, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { canViewPost } from "./core/visibility.ts";
import { titleOf } from "./discovery.ts";

export const PAGE_PUBLISHING_MODULE = "page-publishing";
export const PAGE_PREFIX = "published_page.";
export const SLUG_PREFIX = "published_slug.";
export const SLUG_MIN = 3;
export const SLUG_MAX = 100;
const ROUTE = "/api/published-pages";
const NO_STORE = { "Cache-Control": "no-store" };
const NOT_FOUND = "couldn't find that page.";
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

type Viewer = { id: number; role: string } | null;
type PostRow = {
  id: number; author_id: number; parent_id: number | null; visibility: string;
  body: string; created_at: number; username: string | null;
};
type StoredPage = { slug: string; by: number; at: number };

const POST_SQL =
  "SELECT p.id, p.author_id, p.parent_id, p.visibility, p.body, p.created_at, u.username " +
  "FROM posts p LEFT JOIN users u ON u.id = p.author_id WHERE p.id = ? LIMIT 1";

const isStaff = (viewer: Viewer): boolean => viewer?.role === "owner" || viewer?.role === "admin";
export const pageKey = (postId: number): string => PAGE_PREFIX + postId;
export const slugKey = (slug: string): string => SLUG_PREFIX + slug;
const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

function positiveId(value: unknown, message: string): number {
  const text = String(value ?? "");
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, message);
  return Number(text);
}

// parseSlug(raw) -> the slug, or null: lowercase letters, digits and single
// hyphens between them, 3-100 characters.
export function parseSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const slug = raw.trim();
  return slug.length >= SLUG_MIN && slug.length <= SLUG_MAX && SLUG_PATTERN.test(slug) ? slug : null;
}

export function decodePage(value: unknown): StoredPage | null {
  try {
    const data = JSON.parse(String(value)) as { slug?: unknown; by?: unknown; at?: unknown } | null;
    const slug = parseSlug(data?.slug);
    const by = Number(data?.by);
    const at = Number(data?.at);
    return slug && Number.isSafeInteger(by) && by > 0 && Number.isSafeInteger(at) && at > 0 ? { slug, by, at } : null;
  } catch {
    return null;
  }
}

async function viewerOf(request: Request, env: Env): Promise<Viewer> {
  // A broken session read is a guest view, never an error.
  const session = await readSession(request, env).then((value) => value, () => null);
  return session?.user ? { id: Number(session.user.id), role: String(session.user.role) } : null;
}

async function settingValue(env: Env, key: string): Promise<string | null> {
  const row = await forumDb(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1").bind(key).first<{ value: string }>();
  return row ? String(row.value) : null;
}

const loadPost = (env: Env, postId: number): Promise<PostRow | null> =>
  forumDb(env).prepare(POST_SQL).bind(postId).first<PostRow>();

// The live page for a post: its stored slug, if the slug row still points back.
async function livePage(env: Env, postId: number): Promise<StoredPage | null> {
  const page = decodePage(await settingValue(env, pageKey(postId)));
  if (!page) return null;
  return Number(await settingValue(env, slugKey(page.slug))) === postId ? page : null;
}

// A post can have a page while it's a root post that a guest could read.
const publishable = async (env: Env, row: PostRow | null): Promise<boolean> =>
  Boolean(row) && row?.parent_id === null && (await canViewPost(env, row, null));

async function readBySlug(request: Request, env: Env, rawSlug: string): Promise<Response> {
  let decoded: string;
  try { decoded = decodeURIComponent(rawSlug); } catch { throw new HttpError(404, NOT_FOUND); }
  const slug = parseSlug(decoded);
  if (!slug) throw new HttpError(404, NOT_FOUND);
  const postId = Number(await settingValue(env, slugKey(slug)));
  if (!Number.isSafeInteger(postId) || postId <= 0) throw new HttpError(404, NOT_FOUND);
  const page = await livePage(env, postId);
  const row = await loadPost(env, postId);
  const viewer = await viewerOf(request, env);
  // Live checks on every read: still this slug, still a root post, and
  // readable by a guest AND by this reader (blocks).
  if (!page || page.slug !== slug || !row || !(await publishable(env, row)) || !(await canViewPost(env, row, viewer))) {
    throw new HttpError(404, NOT_FOUND);
  }
  return json({
    page: {
      slug, postId, title: String(titleOf(row)), body: String(row.body ?? ""),
      author: { username: row.username ? String(row.username) : null },
      createdAt: iso(Number(row.created_at)), publishedAt: iso(page.at),
    },
  }, 200, NO_STORE);
}

async function readForPost(request: Request, env: Env, url: URL): Promise<Response> {
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  const viewer = await viewerOf(request, env);
  const row = await loadPost(env, postId);
  if (!row || !(await canViewPost(env, row, viewer))) return json({ slug: null, canPublish: false }, 200, NO_STORE);
  const isPublic = await publishable(env, row);
  const page = isPublic ? await livePage(env, postId) : null;
  return json({ slug: page?.slug ?? null, canPublish: isStaff(viewer) && isPublic }, 200, NO_STORE);
}

async function staffTarget(request: Request, env: Env, url: URL): Promise<{ viewer: { id: number; role: string }; postId: number }> {
  const session = await requireUser(request, env);
  const viewer = { id: Number(session.user.id), role: String(session.user.role) };
  if (!isStaff(viewer)) throw new HttpError(403, "only admins can publish pages.");
  await assertNotBanned(env, viewer.id);
  const postId = positiveId(url.searchParams.get("post"), "send the post's id.");
  await rateLimit(request, env, "write", "pubpage:" + viewer.id);
  return { viewer, postId };
}

async function publish(request: Request, env: Env, url: URL): Promise<Response> {
  const { viewer, postId } = await staffTarget(request, env, url);
  const slug = parseSlug((await readJson(request)).slug);
  if (!slug) throw new HttpError(400, "use 3 to 100 lowercase letters, numbers and dashes for the address.");
  if (!(await publishable(env, await loadPost(env, postId)))) {
    throw new HttpError(409, "only public posts (not replies) can get a page.");
  }
  const holder = Number(await settingValue(env, slugKey(slug)));
  if (Number.isSafeInteger(holder) && holder > 0 && holder !== postId && (await livePage(env, holder))?.slug === slug) {
    throw new HttpError(409, "that address is taken. try another one?");
  }
  const now = nowSeconds();
  const previous = await livePage(env, postId);
  const upsert = "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";
  const statements: ForumStatement[] = [];
  if (previous && previous.slug !== slug) {
    statements.push(forumDb(env).prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").bind(slugKey(previous.slug), String(postId)));
  }
  statements.push(
    forumDb(env).prepare(upsert).bind(pageKey(postId), JSON.stringify({ slug, by: viewer.id, at: previous?.at ?? now }), now),
    forumDb(env).prepare(upsert).bind(slugKey(slug), String(postId), now),
  );
  await forumDb(env).batch(statements);
  return json({ ok: true, slug }, 200, NO_STORE);
}

async function unpublish(request: Request, env: Env, url: URL): Promise<Response> {
  const { postId } = await staffTarget(request, env, url);
  const page = decodePage(await settingValue(env, pageKey(postId)));
  const statements = [forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(pageKey(postId))];
  if (page) {
    statements.push(forumDb(env).prepare("DELETE FROM site_settings WHERE key = ? AND value = ?").bind(slugKey(page.slug), String(postId)));
  }
  await forumDb(env).batch(statements);
  return json({ ok: true, slug: null }, 200, NO_STORE);
}

// The module gate (paths in api/core/modules.ts) 404s every route here while
// the module is off, before this handler runs.
export async function handlePublishedPageRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path.startsWith(ROUTE + "/")) {
    if (method !== "GET") throw new HttpError(405, ERROR_CODES.method_not_supported);
    await rateLimit(request, env, "read");
    return readBySlug(request, env, path.slice(ROUTE.length + 1));
  }
  if (path !== ROUTE) return null;
  if (method === "GET") {
    await rateLimit(request, env, "read");
    return readForPost(request, env, url);
  }
  if (method === "PUT") return publish(request, env, url);
  if (method === "DELETE") return unpublish(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
