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

// Wiki posts (module wiki-posts): posts more people than the author can edit.
// Two settings say who: edit_wiki_post_allowed_groups may edit any wiki, and
// self_wiki_allowed_groups may turn their own post into one. Staff may both.
//
//   GET    /api/wiki-posts?posts=1,2     { wiki, canEdit, canToggle }  lists of ids
//   PUT    /api/wiki-posts?post=1        make it a wiki
//   DELETE /api/wiki-posts?post=1        make it a normal post again
//
// The mark is a site_settings row, "wiki.<post id>" = { author, by, at }. It
// counts only while it names the post's real author. The edit itself goes
// through PATCH /api/posts/:id.
import { assertNotBanned, readSession, requireUser } from "./core/auth.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { isEditWindowOpen } from "./core/edit-rules.js";
import { HttpError, fail, json, rateLimit } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { blockBinds } from "./core/post-cards.js";
import { isStaffViewer } from "./core/roles.js";
import { getSetting } from "./core/settings.js";
import { canViewPost, publicChainSql } from "./core/visibility.js";

const PREFIX = "wiki.";
const MAX_IDS = 50;

const isWikiSql = (alias) =>
  `EXISTS (SELECT 1 FROM site_settings w WHERE w.key = '${PREFIX}' || ${alias}.id AND json_valid(w.value) ` +
  `AND CAST(json_extract(w.value, '$.author') AS INTEGER) = ${alias}.author_id)`;

/** For the edit's own statements: the post is still a public wiki. `alias` is its table's name there. */
export const openWikiSql = (alias) => `${alias}.visibility = 'public' AND ${isWikiSql(alias)}`;

const settingAllows = async (env, request, key, viewer) =>
  isStaffViewer(viewer) || (await getSetting(env, key, request)) === "members";

const mayEditWikis = (env, request, viewer) => settingAllows(env, request, "edit_wiki_post_allowed_groups", viewer);

/** May this member turn their own post into a wiki, or back? Only while they could still edit it. */
const mayToggleOwn = async (env, request, viewer, post) =>
  await settingAllows(env, request, "self_wiki_allowed_groups", viewer) && isEditWindowOpen(env, request, post.created_at);

/** May this member edit this post because it's a wiki? */
export async function canEditAsWiki(env, request, post, user) {
  if (post.visibility !== "public" || !(await isModuleOn(env, "wiki-posts", request)) || !(await mayEditWikis(env, request, user))) return false;
  const wiki = await db(env).prepare(`SELECT 1 FROM posts p WHERE p.id = ? AND ${isWikiSql("p")} AND ${publicChainSql("p")}`)
    .bind(Number(post.id)).first();
  return Boolean(wiki) && canViewPost(env, post, user);
}

function postId(raw, message) {
  const text = String(raw ?? "").trim();
  if (!/^[1-9][0-9]{0,14}$/.test(text)) throw new HttpError(400, message);
  return Number(text);
}

async function readMarks(request, env, url) {
  const ids = new Set((url.searchParams.get("posts") ?? "").split(",").map((part) => postId(part, "send post ids, separated by commas.")));
  if (ids.size > MAX_IDS) throw new HttpError(400, "that's too many posts at once.");
  const viewer = (await readSession(request, env))?.user ?? null;
  const posts = await rows(db(env).prepare(
    `SELECT p.id, p.author_id, p.created_at, ${isWikiSql("p")} AS wiki FROM posts p WHERE p.id IN (SELECT value FROM json_each(?)) ` +
      `AND ${publicChainSql("p")}${viewerBlockFilterSql(viewer, "p.author_id")} ORDER BY p.id`,
  ).bind(JSON.stringify([...ids]), ...blockBinds(viewer)));
  const idsOf = (list) => list.map(({ id }) => Number(id));
  const wikis = posts.filter(({ wiki }) => Number(wiki) === 1);
  if (!viewer) return json({ wiki: idsOf(wikis), canEdit: [], canToggle: [] });
  const isOwn = (post) => Number(post.author_id) === viewer.id;
  const toggles = await Promise.all(posts.map((post) => isStaffViewer(viewer) || (isOwn(post) && mayToggleOwn(env, request, viewer, post))));
  return json({
    wiki: idsOf(wikis),
    // The author has an edit button already.
    canEdit: await mayEditWikis(env, request, viewer) ? idsOf(wikis.filter((post) => !isOwn(post))) : [],
    canToggle: idsOf(posts.filter((_, index) => toggles[index])),
  });
}

async function setWiki(request, env, url, wiki) {
  const id = postId(url.searchParams.get("post"), "send the post's id.");
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `wiki:${user.id}`);
  const post = await db(env).prepare("SELECT id, author_id, parent_id, visibility, created_at FROM posts WHERE id = ?").bind(id).first();
  if (post?.visibility !== "public" || !(await canViewPost(env, post, user))) fail(404, "thread_not_found");
  const allowed = isStaffViewer(user) || (Number(post.author_id) === user.id && await mayToggleOwn(env, request, user, post));
  if (!allowed) throw new HttpError(403, "you can't change whether this post is a wiki.");
  const now = nowSeconds();
  await (wiki
    ? db(env).prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .bind(PREFIX + id, JSON.stringify({ author: Number(post.author_id), by: user.id, at: now }), now)
    : db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(PREFIX + id)
  ).run();
  return json({ ok: true, wiki });
}

export async function handleWikiPostRoutes(request, env, url, path, method) {
  if (path !== "/api/wiki-posts") return null;
  if (method === "PUT" || method === "DELETE") return setWiki(request, env, url, method === "PUT");
  if (method !== "GET") fail(405, "method_not_supported");
  await rateLimit(request, env, "read");
  return readMarks(request, env, url);
}
