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

// Tags on posts. Staff make the tags; a post's author or staff pick up to
// three of them.
//
//   GET    /api/tags                    { tags }
//   POST   /api/admin/tags              { slug, label }
//   DELETE /api/admin/tags/:id          its posts lose it too
//   GET    /api/posts/:id/tags          { tags }
//   PUT    /api/posts/:id/tags          { tagIds }
//   GET    /api/tags/:slug/posts        { tag, threads, nextBefore }   ?before=
import { actAsStaff, assertCanPublish, requireStaff, requireUser } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, scalar, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { isPostId, isReply, requireViewablePost } from "./core/post-access.js";
import { hiddenAuthors, replyCounts } from "./core/post-cards.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { containsFilteredWord } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { packedRoots, packedTagIds } from "./packed/lists.js";
import { hasPackedForums } from "./packed/store.js";
import { FEED_PAGE_SIZE, listedPosts } from "./posts-feed.js";

const MOST_TAGS = 50;
const MOST_PER_POST = 3;
const MAX_LABEL_CHARS = 24;
const EXCERPT_CHARS = 200;
const SLUG = /^[a-z0-9-]{2,24}$/;
const TAG_SQL = "SELECT t.id, t.slug, t.label FROM forum_tags t ";
const BY_LABEL = "ORDER BY t.label COLLATE NOCASE, t.id";

const tagMissing = () => new HttpError(404, "tag not found.");
const publicTag = ({ id, slug, label }) => ({ id: Number(id), slug, label });

async function startTagging(signIn, request, env) {
  const { user } = await signIn(request, env);
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  return user;
}

// ---- the tags themselves --------------------------------------------------------

async function readNewTag(request, env) {
  const sent = await readJson(request);
  const slug = typeof sent.slug === "string" ? sent.slug : "";
  const label = typeof sent.label === "string" ? sent.label.trim() : "";
  if (!SLUG.test(slug)) throw new HttpError(400, "tag slugs are 2 to 24 lowercase letters, digits or hyphens.");
  if (!label || [...label].length > MAX_LABEL_CHARS) throw new HttpError(400, `tag labels are 1 to ${MAX_LABEL_CHARS} characters.`);
  if ([slug, label].some((text) => containsFilteredWord(text, filterWords(env)))) throw new HttpError(400, "that tag is not allowed.");
  return { slug, label };
}

async function createTag(request, env) {
  const user = await startTagging(requireStaff, request, env);
  const { slug, label } = await readNewTag(request, env);
  const saved = await db(env).prepare(
    "INSERT INTO forum_tags (slug, label, created_by, created_at) SELECT ?, ?, ?, ? " +
      "WHERE (SELECT COUNT(*) FROM forum_tags) < ? ON CONFLICT(slug) DO NOTHING RETURNING id, slug, label",
  ).bind(slug, label, user.id, nowSeconds(), MOST_TAGS).first();
  if (saved) return json({ tag: publicTag(saved) }, 201);
  const taken = await db(env).prepare("SELECT 1 FROM forum_tags WHERE slug = ?").bind(slug).first();
  throw new HttpError(409, taken ? "That tag already exists." : `The forum already has ${MOST_TAGS} tags.`);
}

async function deleteTag(request, env, id) {
  await startTagging(requireStaff, request, env);
  if (!wroteRow(await db(env).prepare("DELETE FROM forum_tags WHERE id = ?").bind(Number(id)).run())) throw tagMissing();
  return json({ ok: true });
}

/** The tag an address names, or null. */
export const tagNamed = (env, slug) => db(env).prepare(`${TAG_SQL}WHERE t.slug = ? LIMIT 1`).bind(slug).first();

const listTags = async (request, env) =>
  json({ tags: (await rows(db(env).prepare(`${TAG_SQL}${BY_LABEL} LIMIT ${MOST_TAGS}`))).map(publicTag) });

// ---- a post's tags --------------------------------------------------------------

const answerTagsOf = async (env, postId) => json({
  tags: (await rows(db(env).prepare(`${TAG_SQL}JOIN thread_tags tt ON tt.tag_id = t.id WHERE tt.post_id = ? ${BY_LABEL} LIMIT ${MOST_PER_POST}`)
    .bind(postId))).map(publicTag),
});

async function readPostTags(request, env, idText) {
  const post = await requireViewablePost(env, idText, await viewerOrGuest(request, env));
  const packed = await packedTagIds(env, Number(post.id));
  if (!packed.length) return answerTagsOf(env, post.id);
  return json({ tags: (await rows(db(env).prepare(`${TAG_SQL}WHERE t.id IN (SELECT value FROM json_each(?)) ${BY_LABEL}`).bind(JSON.stringify(packed)))).map(publicTag) });
}

async function readTagIds(request, env) {
  const { tagIds } = await readJson(request);
  const unknown = () => new HttpError(400, "choose tags from the list.");
  if (!Array.isArray(tagIds) || !tagIds.every(isPostId) || new Set(tagIds).size !== tagIds.length) throw unknown();
  if (tagIds.length > MOST_PER_POST) throw new HttpError(400, `a post can have up to ${MOST_PER_POST} tags.`);
  const ids = JSON.stringify(tagIds);
  const known = await scalar(db(env).prepare("SELECT COUNT(*) FROM forum_tags WHERE id IN (SELECT value FROM json_each(?))").bind(ids));
  if (Number(known) !== tagIds.length) throw unknown();
  return ids;
}

async function savePostTags(request, env, idText) {
  const user = await startTagging(requireUser, request, env);
  const post = await requireViewablePost(env, idText, user);
  if (isReply(post)) throw new HttpError(400, "only the first post can have tags, not replies.");
  if (Number(post.author_id) !== user.id && !isStaffViewer(user)) throw new HttpError(403, "only the author or an admin can tag this post.");
  if (Number(post.author_id) !== user.id) actAsStaff(request, user);
  const ids = await readTagIds(request, env);
  await db(env).batch([
    db(env).prepare("DELETE FROM thread_tags WHERE post_id = ?").bind(post.id),
    db(env).prepare(
      "INSERT INTO thread_tags (post_id, tag_id) SELECT p.id, t.id FROM posts p JOIN forum_tags t WHERE p.id = ? AND t.id IN (SELECT value FROM json_each(?))",
    ).bind(post.id, ids),
  ]);
  return answerTagsOf(env, post.id);
}

// ---- the posts with a tag -------------------------------------------------------

/** Threads of an old forum that are still packed, in with the ordinary ones. */
async function withPacked(env, viewer, found, { tagId, before, limit }) {
  if (!(await hasPackedForums(env))) return found;
  const packed = await packedRoots(env, {
    scope: `new:tag:${tagId}`, after: before === null ? null : [0, Number(before)], limit, hidden: (await hiddenAuthors(env, viewer)).all,
  });
  return [...found, ...packed.map((row) => ({ ...row, username: row.author_username }))].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, limit);
}

async function listPostsWith(request, env, slug, url) {
  const tag = SLUG.test(slug) && await db(env).prepare(`${TAG_SQL}WHERE t.slug = ?`).bind(slug).first();
  if (!tag) throw tagMissing();
  const before = url.searchParams.get("before");
  if (before !== null && !/^[0-9]{1,15}$/.test(before)) throw new HttpError(400, "that page link is broken. go back and try again.");
  const viewer = await viewerOrGuest(request, env);
  const listed = listedPosts(viewer);
  const live = await rows(db(env).prepare(
    "SELECT p.id, p.body, p.board, p.created_at, p.last_activity_at, p.author_id, u.username FROM thread_tags tt " +
      `JOIN posts p ON p.id = tt.post_id JOIN users u ON u.id = p.author_id WHERE tt.tag_id = ? AND ${listed.sql}` +
      `${before === null ? "" : " AND p.id < ?"} ORDER BY p.id DESC LIMIT ${FEED_PAGE_SIZE + 1}`,
  ).bind(tag.id, ...listed.binds, ...(before === null ? [] : [Number(before)])));
  const found = await withPacked(env, viewer, live, { tagId: Number(tag.id), before, limit: FEED_PAGE_SIZE + 1 });
  const shown = found.slice(0, FEED_PAGE_SIZE);
  const counts = await replyCounts(env, viewer, shown.filter((row) => row.replyCount === undefined).map((row) => ({ id: Number(row.id), author: { id: Number(row.author_id) } })));
  return json({
    tag: publicTag(tag),
    threads: shown.map((row) => ({
      id: Number(row.id),
      excerpt: maskedExcerpt(row.body, EXCERPT_CHARS).replace(/\s+/g, " ").trim(),
      board: row.board || "general",
      authorName: row.username,
      replyCount: row.replyCount ?? counts.get(Number(row.id)),
      createdAt: isoTime(row.created_at),
      lastActivityAt: isoTime(row.last_activity_at ?? row.created_at),
    })),
    nextBefore: found.length > FEED_PAGE_SIZE ? Number(shown.at(-1).id) : null,
  });
}

const ROUTES = Object.freeze([
  [/^\/api\/tags$/, { GET: listTags }],
  [/^\/api\/admin\/tags$/, { POST: createTag }],
  [/^\/api\/admin\/tags\/([0-9]{1,15})$/, { DELETE: deleteTag }],
  [/^\/api\/tags\/([^/]+)\/posts$/, { GET: listPostsWith }],
  [/^\/api\/posts\/([0-9]{1,15})\/tags$/, { GET: readPostTags, PUT: savePostTags }],
]);

export function handleTagRoutes(request, env, url, path, method) {
  for (const [shape, methods] of ROUTES) {
    const match = shape.exec(path);
    if (!match) continue;
    if (!Object.hasOwn(methods, method)) throw new HttpError(405, "that method isn't supported.");
    return methods[method](request, env, match[1], url);
  }
  return null;
}
