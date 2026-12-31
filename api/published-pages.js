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

// Published pages (module page-publishing): staff give a public post a clean
// address of its own, /pub/<slug>.
//
//   GET    /api/published-pages/<slug>          { page }
//   GET    /api/published-pages?post=<id>       { slug, canPublish }
//   PUT    /api/published-pages?post=<id>       { slug }
//   DELETE /api/published-pages?post=<id>
//
// Two site_settings rows make a page: "published_page.<post id>" = { slug, by,
// at } and "published_slug.<slug>" = the post's id. It counts only while the
// two agree. The post is read live every time, so a page goes away the moment
// its post does, and comes back with it.
import { requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, parsedRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { sentPostId } from "./core/post-access.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { postTitle } from "./core/spoilers.js";
import { publicChainSql, viewableBySql } from "./core/visibility.js";
import { startWith } from "./core/writers.js";
import { pageAt } from "../public/js/shared/routes.js";

const PATH = "/api/published-pages";
const PAGE_PREFIX = "published_page.";
const SLUG_PREFIX = "published_slug.";

const isSlug = (text) => typeof text === "string" && pageAt("/pub/" + text).name === "published-page";
const pageMissing = () => new HttpError(404, "couldn't find that page.");
const startWrite = startWith((request, env) => requireStaff(request, env, true, "only admins can publish pages."));

const partSql = (alias, part) => `CASE WHEN json_valid(${alias}.value) THEN json_extract(${alias}.value, '$.${part}') END`;
const slugInSql = (alias) => partSql(alias, "slug");

/** A post's page as { slug, at }, or null. */
async function pageOf(env, postId) {
  const row = await db(env).prepare(
    `SELECT pg.value FROM site_settings pg JOIN site_settings sl ON sl.key = '${SLUG_PREFIX}' || ${slugInSql("pg")} AND sl.value = ?2 WHERE pg.key = ?1`,
  ).bind(PAGE_PREFIX + postId, String(postId)).first();
  const { slug, at } = parsedRow(row?.value);
  return isSlug(slug) && Number(at) > 0 ? { slug, at: Number(at) } : null;
}

/** The post if this viewer can see it. `open`: anyone can, and it isn't a reply. */
function readPost(env, postId, viewer) {
  const viewable = viewableBySql("p", viewer);
  return db(env).prepare(
    `SELECT p.id, p.body, p.created_at, u.username, p.parent_id IS NULL AND ${publicChainSql("p")} AS open ` +
      `FROM posts p LEFT JOIN users u ON u.id = p.author_id WHERE p.id = ? AND ${viewable.sql}`,
  ).bind(postId, ...viewable.binds).first();
}

const isOpen = (post) => Number(post?.open) === 1;

/** The open post published under this slug, or null: one question, so a page nobody may see right now takes no longer than one that never was. */
function readPublished(env, slug, viewer) {
  const viewable = viewableBySql("p", viewer);
  return db(env).prepare(
    `SELECT p.id, p.body, p.created_at, u.username, ${partSql("pg", "at")} AS published_at ` +
      `FROM site_settings sl JOIN site_settings pg ON pg.key = '${PAGE_PREFIX}' || sl.value JOIN posts p ON p.id = CAST(sl.value AS INTEGER) ` +
      `LEFT JOIN users u ON u.id = p.author_id WHERE sl.key = ? AND ${slugInSql("pg")} = ? AND ${partSql("pg", "at")} > 0 ` +
      `AND p.parent_id IS NULL AND ${publicChainSql("p")} AND ${viewable.sql}`,
  ).bind(SLUG_PREFIX + slug, slug, ...viewable.binds).first();
}

async function readPage(request, env, encodedSlug) {
  let slug = "";
  try {
    slug = decodeURIComponent(encodedSlug).trim();
  } catch {
    // Not a slug either way.
  }
  if (!isSlug(slug)) throw pageMissing();
  const post = await readPublished(env, slug, await viewerOrGuest(request, env));
  if (!post) throw pageMissing();
  return json({
    page: {
      slug, postId: Number(post.id), title: postTitle(post), body: post.body, author: { username: post.username || null },
      createdAt: isoTime(post.created_at), publishedAt: isoTime(Number(post.published_at)),
    },
  });
}

async function readForPost(request, env, url) {
  await rateLimit(request, env, "read");
  const postId = sentPostId(url.searchParams.get("post"));
  const viewer = await viewerOrGuest(request, env);
  const open = isOpen(await readPost(env, postId, viewer));
  const page = open ? await pageOf(env, postId) : null;
  return json({ slug: page?.slug ?? null, canPublish: open && isStaffViewer(viewer) });
}

/**
 * Takes the slug first, unless another post's page has it; the rest happens
 * only if that worked. A post that had another address gives it up.
 */
async function savePage(env, postId, slug, staffId) {
  const now = nowSeconds();
  const at = (await pageOf(env, postId))?.at ?? now;
  const key = SLUG_PREFIX + slug;
  const pageKey = PAGE_PREFIX + postId;
  const mine = "EXISTS (SELECT 1 FROM site_settings WHERE key = ? AND value = ?)";
  const [taken] = await db(env).batch([
    db(env).prepare(
      "INSERT INTO site_settings (key, value, updated_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM site_settings sl " +
        `JOIN site_settings pg ON pg.key = '${PAGE_PREFIX}' || sl.value WHERE sl.key = ?1 AND sl.value <> ?2 AND ${slugInSql("pg")} = ?4) ` +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at RETURNING key",
    ).bind(key, String(postId), now, slug),
    db(env).prepare(
      `DELETE FROM site_settings WHERE key = (SELECT '${SLUG_PREFIX}' || ${slugInSql("pg")} FROM site_settings pg WHERE pg.key = ?) ` +
        `AND key <> ? AND value = ? AND ${mine}`,
    ).bind(pageKey, key, String(postId), key, String(postId)),
    db(env).prepare(
      `INSERT INTO site_settings (key, value, updated_at) SELECT ?, ?, ? WHERE ${mine} ` +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    ).bind(pageKey, JSON.stringify({ slug, by: staffId, at }), now, key, String(postId)),
  ]);
  if (!taken.results?.length) throw new HttpError(409, "that address is taken. try another one?");
}

async function publish(request, env, url) {
  const user = await startWrite(request, env, "pubpage:");
  const postId = sentPostId(url.searchParams.get("post"));
  const sent = (await readJson(request)).slug;
  const slug = typeof sent === "string" ? sent.trim() : "";
  if (!isSlug(slug)) throw new HttpError(400, "use 3 to 100 lowercase letters, numbers and dashes for the address.");
  if (!isOpen(await readPost(env, postId, null))) throw new HttpError(409, "only public posts (not replies) can get a page.");
  await savePage(env, postId, slug, user.id);
  return json({ ok: true, slug });
}

async function unpublish(request, env, url) {
  await startWrite(request, env, "pubpage:");
  const postId = sentPostId(url.searchParams.get("post"));
  await db(env).batch([
    db(env).prepare(
      `DELETE FROM site_settings WHERE key = (SELECT '${SLUG_PREFIX}' || ${slugInSql("pg")} FROM site_settings pg WHERE pg.key = ?) AND value = ?`,
    ).bind(PAGE_PREFIX + postId, String(postId)),
    db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PAGE_PREFIX + postId),
  ]);
  return json({ ok: true, slug: null });
}

const METHODS = Object.freeze({ GET: readForPost, PUT: publish, DELETE: unpublish });

export async function handlePublishedPageRoutes(request, env, url, path, method) {
  if (path === PATH) return (METHODS[method] ?? fail(405, "method_not_supported"))(request, env, url);
  if (!path.startsWith(PATH + "/")) return null;
  if (method !== "GET") fail(405, "method_not_supported");
  await rateLimit(request, env, "read");
  return readPage(request, env, path.slice(PATH.length + 1));
}
