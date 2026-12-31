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

// Changing a post that is already there:
//   PATCH  /api/posts/:id                     { body, base? }   the author, or anyone who may edit wikis
//   GET    /api/posts/:id/edits               every earlier version, for whoever can read the post
//   DELETE /api/posts/:id                     the author
//   DELETE /api/posts/sent/:key               the author: whatever they sent with that Idempotency-Key
//   PUT    /api/posts/:id/reaction            { value: "like" | "dislike" }
//   DELETE /api/posts/:id/reaction
//   POST   /api/posts/:id/suggestion-status   { status }  staff
//
// `base` says which text the change started from: { text: SHA-256 of it in hex,
// at: its editedAt or null }. An edit that waited for a signal
// (public/js/core/line.js) sends it, so a repeat isn't saved twice and newer
// words are never overwritten: a 409 edit_conflict instead. The answer has the
// `base` for the next change.
//
// Staff can't edit or delete someone's post here; hiding one is moderation.
import { aiAfterEdit } from "./ai/after-write.js";
import { markDeletedPostsStatement } from "./core/archive.js";
import { assertCanPublish, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { GENERAL_BOARD, SUGGESTIONS_BOARD } from "./core/boards.js";
import { sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, rows, scalar, wroteRow } from "./core/db.js";
import { isEditWindowOpen, tooOldToEdit, tryQuietEdit } from "./core/edit-rules.js";
import { hideRepliesUnderUnreadable } from "./core/holds.js";
import { HttpError, fail, json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { carriesKey } from "./core/key-access.js";
import { blockBinds } from "./core/post-cards.js";
import { isReply, postIdFrom, requireViewablePost } from "./core/post-access.js";
import { isStaffViewer, jsonBytesFor } from "./core/roles.js";
import { POST_SELECT } from "./core/shapers.js";
import { ACTIVE_BAN_SQL, viewableBySql } from "./core/visibility.js";
import { assertNewUserLimits } from "./newuser-limits.js";
import { afterTextStored, readPostText, reportWatchedWords } from "./post-text.js";
import { updateSearchIndex } from "./search-index.js";
import { canEditAsWiki, openWikiSql } from "./wiki-posts.js";

const toIso = (seconds) => (seconds === null ? null : new Date(Number(seconds) * 1000).toISOString());

// Authors reach their own post even while it's hidden. Anybody else's has to be
// one they can read: asked in the same query, so a post they can't read takes
// no longer to refuse than one that isn't there.
async function findPost(env, user, idText) {
  const viewable = viewableBySql("p", user);
  return await db(env).prepare(`${POST_SELECT}WHERE p.id = ? AND (p.author_id = ? OR ${viewable.sql}) LIMIT 1`)
    .bind(user.id, postIdFrom(idText), user.id, ...viewable.binds).first() ?? fail(404, "post_not_found");
}

async function countWrite(request, env, user) {
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "post-write", String(user.id));
}

// ---- editing ----------------------------------------------------------------------

/** The text this change started from, or null when the sender didn't say. */
function readBase(sent) {
  if (sent === undefined || sent === null) return null;
  const at = sent.at === null ? 0 : Date.parse(sent.at) / 1000;
  if (!/^[0-9a-f]{64}$/.test(sent.text) || !Number.isFinite(at)) throw new HttpError(400, "invalid base for this edit.");
  return { text: sent.text, at: Math.floor(at) };
}

/** Did an earlier try of this same change get through, even if somebody changed the post again since? */
const isSavedAlready = async (env, post, body, base) => post.body === body || Boolean(await scalar(db(env).prepare(
  "SELECT 1 FROM post_edits WHERE post_id = ? AND body = ? AND edited_at >= ? LIMIT 1",
).bind(Number(post.id), body, base.at)));

/** Keeps the old version and stores the new one, in one step. False: the post is gone, changed meanwhile, or no longer a wiki. */
async function saveEdit(env, editor, post, body, now, { asWiki, onlyOver }) {
  const database = db(env);
  const still = `${asWiki ? ` AND ${openWikiSql("posts")}` : ""}${onlyOver === null ? "" : " AND posts.body = ?"}`;
  const binds = [Number(post.id), Number(post.author_id), ...(onlyOver === null ? [] : [onlyOver])];
  const [, saved] = await database.batch([
    // Each version is dated from when it became the current one.
    database.prepare(
      "INSERT INTO post_edits (post_id, editor_id, body, edited_at) SELECT posts.id, ?, posts.body, COALESCE(posts.edited_at, posts.created_at) " +
        `FROM posts WHERE posts.id = ? AND posts.author_id = ?${still}`,
    ).bind(editor.id, ...binds),
    // An edit never moves the post up the feed.
    database.prepare(`UPDATE posts SET body = ?, edited_at = ? WHERE id = ? AND author_id = ?${still}`).bind(body, now, ...binds),
  ]);
  return wroteRow(saved);
}

async function edit(request, env, ctx, idText) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await countWrite(request, env, user);
  const post = await findPost(env, user, idText);
  const postId = Number(post.id);
  const isAuthor = Number(post.author_id) === user.id;
  // An API key is for the member's own posts, as docs/api.md says.
  const asWiki = !carriesKey(request) && await canEditAsWiki(env, request, post, user);
  if (!isAuthor && !asWiki) fail(403, "only_author_edit");
  const sent = await readJson(request, jsonBytesFor(user.role));
  const base = readBase(sent.base);
  const { body, flagged } = await readPostText(env, request, user, sent);
  const answer = async (editedAt) => json({ id: postId, editedAt, ...(base && { base: { text: await sha256Hex(body), at: editedAt } }) });
  if (base && await isSavedAlready(env, post, body, base)) return answer(toIso(post.edited_at));
  if (!asWiki && !(await isEditWindowOpen(env, request, post.created_at))) throw tooOldToEdit();
  if (base && base.text !== await sha256Hex(post.body)) fail(409, "edit_conflict");
  await assertNewUserLimits(env, request, user, { body });
  // Somebody else's edit always shows in the history.
  const quiet = isAuthor && await tryQuietEdit(env, request, post, body);
  const now = nowSeconds();
  if (!quiet && !(await saveEdit(env, user, post, body, now, { asWiki, onlyOver: base && post.body }))) {
    if (!base) fail(404, "post_not_found");
    // Another change was faster. When that was this one's own repeat, it's saved.
    const newer = await findPost(env, user, idText);
    if (!(await isSavedAlready(env, newer, body, base))) fail(409, "edit_conflict");
    return answer(toIso(newer.edited_at));
  }
  await reportWatchedWords(env, { postId, authorId: user.id, words: flagged });
  afterTextStored(env, request, ctx, { postId, body });
  aiAfterEdit(env, request, ctx, { id: postId, editorId: user.id });
  return answer(toIso(quiet ? post.edited_at : now));
}

// A wiki has versions by several members, so each one is also hidden with its
// own writer (an active ban, or a block with the reader; staff see all). A
// row's editor_id is whoever REPLACED that text, so the writer is the editor
// on the row before it, and the post's author for the first version.
// Binds: the author (first version's writer), the post (its live replacement
// time for the newest version), the post (the rows to read).
const VERSIONS_SQL =
  "SELECT v.body, v.edited_at FROM (SELECT id, post_id, body, edited_at, COALESCE(LAG(editor_id) OVER (ORDER BY id), ?) AS writer_id, " +
  "COALESCE(LEAD(edited_at) OVER (ORDER BY id), (SELECT COALESCE(edited_at, created_at) FROM posts WHERE id = ?)) AS replaced_at FROM post_edits WHERE post_id = ?) v WHERE 1 = 1";
// Only words that were public at some point: not a version replaced before the
// post was approved, nor one that came and went while it was hidden. Times are
// whole seconds; a tie stays out.
const ONCE_PUBLIC_SQL =
  " AND NOT EXISTS (SELECT 1 FROM post_approvals pa WHERE pa.post_id = v.post_id AND pa.decided_at >= v.replaced_at)" +
  " AND NOT EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') AND h.target_id = v.post_id " +
  "AND h.created_at <= v.edited_at AND h.released_at >= v.replaced_at)";

async function history(request, env, ctx, idText) {
  const viewer = (await readSession(request, env))?.user ?? null;
  const post = await requireViewablePost(env, idText, viewer);
  const filter = isStaffViewer(viewer) ? "" : `${ONCE_PUBLIC_SQL} AND NOT ${ACTIVE_BAN_SQL("v.writer_id")}${viewerBlockFilterSql(viewer, "v.writer_id")}`;
  // All of them: a limit would let somebody push the original out of sight.
  const edits = await rows(db(env).prepare(`${VERSIONS_SQL}${filter} ORDER BY v.edited_at DESC, v.id DESC`)
    .bind(Number(post.author_id), post.id, post.id, ...blockBinds(viewer)));
  return json({ edits: edits.map((version) => ({ body: version.body, editedAt: toIso(version.edited_at) })) });
}

// ---- deleting ---------------------------------------------------------------------

/**
 * Deletes a member's own post or reply. A post takes all its replies with it.
 * A reply doesn't: the ones under it move up to the post, so nobody else's
 * words are lost. Returns every id that went, its own first.
 */
export async function deleteOwnPost(env, user, idText) {
  const post = await findPost(env, user, idText);
  if (Number(post.author_id) !== user.id) fail(403, "only_author_delete");
  const postId = Number(post.id);
  const reply = isReply(post);
  const database = db(env);
  const now = nowSeconds();
  // A post takes its replies with it, and the search index is a database of
  // its own, so it has to be told about each of them.
  const replies = reply || !env.SEARCH_DB ? [] : await rows(database.prepare(
    "SELECT id FROM posts WHERE parent_id = ?1 OR parent_id IN (SELECT id FROM posts WHERE parent_id = ?1)",
  ).bind(postId));
  const results = await database.batch([
    markDeletedPostsStatement(database, {
      where: reply ? "p.id = ?" : "p.id = ? OR p.parent_id = ? OR p.parent_id IN (SELECT id FROM posts WHERE parent_id = ?)",
      binds: reply ? [postId] : [postId, postId, postId],
      reason: "post-delete", at: now, byId: user.id,
    }),
    // Before the delete, or the database would remove them along with it.
    ...(reply ? [
      ...hideRepliesUnderUnreadable(database, postId, now),
      database.prepare("UPDATE posts SET parent_id = ? WHERE parent_id = ?").bind(post.parent_id, postId),
    ] : []),
    database.prepare("DELETE FROM posts WHERE id = ? AND author_id = ?").bind(postId, user.id),
  ]);
  if (!wroteRow(results.at(-1))) fail(404, "post_not_found");
  return [postId, ...replies.map(({ id }) => Number(id))];
}

async function removing(request, env, ctx, find) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await countWrite(request, env, user);
  updateSearchIndex(env, request, ctx, await deleteOwnPost(env, user, await find(user)));
  return json({ deleted: true });
}

const remove = (request, env, ctx, idText) => removing(request, env, ctx, () => idText);

// Thrown away while nobody knew whether it had arrived. A 404 says it hadn't.
const removeSent = (request, env, ctx, key) => removing(request, env, ctx, async (user) =>
  await scalar(db(env).prepare("SELECT id FROM posts WHERE author_id = ? AND idempotency_key = ? LIMIT 1").bind(user.id, key), "id") ?? fail(404, "post_not_found"));

// ---- likes and dislikes -------------------------------------------------------------

async function reactionTarget(request, env, idText) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "reaction", String(user.id));
  return { user, post: await requireViewablePost(env, idText, user) };
}

async function react(request, env, ctx, idText) {
  const { user, post } = await reactionTarget(request, env, idText);
  const { value } = await readJson(request);
  if (value !== "like" && value !== "dislike") throw new HttpError(400, "pick like or dislike.");
  requireRowChanged(await db(env).prepare(
    `INSERT INTO reactions (post_id, user_id, value, created_at) SELECT ?, ?, ?, ? WHERE NOT ${ACTIVE_BAN_SQL("?")} ` +
      "ON CONFLICT(post_id, user_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at",
  ).bind(post.id, user.id, value, nowSeconds(), user.id).run());
  return json({ ok: true });
}

async function unreact(request, env, ctx, idText) {
  const { user, post } = await reactionTarget(request, env, idText);
  await db(env).prepare("DELETE FROM reactions WHERE post_id = ? AND user_id = ?").bind(post.id, user.id).run();
  return json({ ok: true });
}

// ---- suggestions --------------------------------------------------------------------

async function decideSuggestion(request, env, ctx, idText) {
  const { user } = await requireStaff(request, env);
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, "write");
  const post = await findPost(env, user, idText);
  if (isReply(post)) fail(404, "post_not_found");
  if ((post.board || GENERAL_BOARD) !== SUGGESTIONS_BOARD) throw new HttpError(400, "only suggestions can be marked resolved or declined.");
  const { status } = await readJson(request);
  if (status === undefined) throw new HttpError(400, "pick a suggestion status.");
  if (!["open", "resolved", "declined"].includes(status)) throw new HttpError(400, "pick resolved, declined or open.");
  const decision = status === "open" ? [null, null, null] : [status, user.id, nowSeconds()];
  await db(env).prepare("UPDATE posts SET suggestion_status = ?, suggestion_decided_by = ?, suggestion_decided_at = ? WHERE id = ?")
    .bind(...decision, post.id).run();
  return json({ ok: true, suggestionStatus: decision[0] });
}

const ACTIONS = Object.freeze({
  "": { PATCH: edit, DELETE: remove },
  edits: { GET: history },
  reaction: { PUT: react, DELETE: unreact },
  "suggestion-status": { POST: decideSuggestion },
});
const ONLY_THESE_METHODS = Object.freeze(["reaction", "suggestion-status"]);

export function handlePostEditRoutes(request, env, url, path, method, ctx) {
  const sent = method === "DELETE" && /^\/api\/posts\/sent\/([A-Za-z0-9_-]{16,128})$/.exec(path);
  if (sent) return removeSent(request, env, ctx, sent[1]);
  const match = /^\/api\/posts\/([0-9]+)(?:\/(edits|reaction|suggestion-status))?$/.exec(path);
  if (!match) return null;
  const [, idText, what = ""] = match;
  if (Object.hasOwn(ACTIONS[what], method)) return ACTIONS[what][method](request, env, ctx, idText);
  return ONLY_THESE_METHODS.includes(what) ? fail(405, "method_not_supported") : null;
}
