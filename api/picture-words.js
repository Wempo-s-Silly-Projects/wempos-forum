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

// The words in a picture. The writer's own device reads them from a screenshot
// (public/js/write/), the writer checks them, and they are sent with the post.
//   PUT /api/attachments/:id/words { words }   the uploader; "" removes them.
//                                              Staff can remove, never write.
//
// They follow their picture: a waiting picture's words are for its uploader
// and staff, and a picture that was taken down has none. Everything here works
// without migration 0430 too, as if no picture had words.
import { aiAfterEdit } from "./ai/after-write.js";
import { actAsStaff, assertCanPublish, assertNotBanned, requireStaff, requireUser } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { isEditWindowOpen, tooOldToEdit } from "./core/edit-rules.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isStaffViewer, jsonBytesFor } from "./core/roles.js";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.js";
import { readPostText, reportWatchedWords } from "./post-text.js";
import { indexNow } from "./search-index.js";

export const MAX_WORDS_CHARS = 4000;
const STALE_AT_ONCE = 100;

const NOT_THERE_YET = /no such table: (?:main\.)?(?:attachment_words|picture_words_stale)/i;

/** ask(true), or ask(false) on a database without the tables of 0430. */
export async function withWords(ask) {
  try {
    return await ask(true);
  } catch (error) {
    if (!NOT_THERE_YET.test(String(error?.message ?? error))) throw error;
    return ask(false);
  }
}

// ---- reading ----------------------------------------------------------------------

const notShutOut = (alias) => `NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = ${alias}.hash) ` +
  `AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = ${alias}.hash)`;

/** A column `words` for a query on attachments. Who may see the row may see it. */
export const wordsColumn = (there) => (there
  ? `(SELECT w.words FROM attachment_words w WHERE w.attachment_id = attachments.id AND ${notShutOut("attachments")}) AS words`
  : "NULL AS words");

/** What the pictures on a post say, for everyone who can read the post: approved ones only. */
export const openWordsSql = (post, there) => (there
  ? "(SELECT group_concat(w.words, char(10)) FROM attachments a JOIN attachment_words w ON w.attachment_id = a.id " +
    `WHERE a.post_id = ${post}.id AND a.status = 'approved' AND ${notShutOut("a")})`
  : "NULL");

/** For plain search: is the text in the post, or in a picture on it? The bind is ?, twice. */
export const saysSql = (post, there) => (there
  // Looked up once for the whole search, not for every post. CROSS JOIN pins
  // the order: SQLite would walk through every picture there is.
  ? `(instr(lower(${post}.body), ?) > 0 OR ${post}.id IN (SELECT a.post_id FROM attachment_words w CROSS JOIN attachments a ON a.id = w.attachment_id ` +
    `WHERE instr(lower(w.words), ?) > 0 AND a.status = 'approved' AND ${notShutOut("a")}))`
  : `instr(lower(${post}.body), ?) > 0`);
export const saysBinds = (term, there) => (there ? [term, term] : [term]);

/** For the member's copy of their data. */
export const wordsForExport = (env, userId) => withWords((there) => (there
  ? rows(db(env).prepare(
    "SELECT a.id AS attachmentId, a.post_id AS postId, w.words FROM attachments a JOIN attachment_words w ON w.attachment_id = a.id " +
      "WHERE a.created_by = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 500",
  ).bind(userId))
  : []));

// ---- with a new post --------------------------------------------------------------

const refused = () => new HttpError(400, "the words for your pictures didn't come through right. try again!");

function wordsList(text, pictures) {
  if (text === undefined || text === "") return [];
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    throw refused();
  }
  if (!Array.isArray(list) || list.length > pictures || list.some((words) => typeof words !== "string")) throw refused();
  return list;
}

/** One picture's words under the same rules as a post: { body, hold, flagged }. */
async function readWords(env, request, user, typed, canHold) {
  if (typeof typed !== "string") throw refused();
  if (!typed.trim()) return { body: "", hold: false, flagged: [] };
  if (typed.length > MAX_WORDS_CHARS) throw new HttpError(400, `the words in one picture can be up to ${MAX_WORDS_CHARS} characters.`);
  return readPostText(env, request, user, { body: typed }, { name: "the words in your picture", canHold, maximum: MAX_WORDS_CHARS });
}

/**
 * The `pictureWords` field of a new post: a JSON list, in the order of its
 * files. Links and @names in it stay plain text, so the limits on those don't
 * count here.
 */
export async function withPictureWords(env, request, user, { fields, files }) {
  const read = [];
  for (const typed of wordsList(fields.pictureWords, files.length)) read.push(await readWords(env, request, user, typed, true));
  return {
    files: files.map((file, index) => ({ ...file, words: file.width ? read[index]?.body ?? "" : "" })),
    hold: read.some(({ hold }) => hold),
    flagged: read.flatMap(({ flagged }) => flagged),
  };
}

/** onlyIf: { sql, binds } that the picture's row has to fit as well. */
export const storeWords = (database, attachmentId, words, now, { sql, binds } = { sql: "1", binds: [] }) => database.prepare(
  `INSERT INTO attachment_words (attachment_id, post_id, hash, words, updated_at) SELECT id, post_id, hash, ?, ? FROM attachments WHERE id = ? AND ${sql} ` +
    "ON CONFLICT(attachment_id) DO UPDATE SET words = excluded.words, updated_at = excluded.updated_at",
).bind(words, now, attachmentId, ...binds);

// Checked by the write itself, so a post that was hidden a moment ago can't get new words nobody read.
const stillOpenFor = (userId) => ({
  sql: `NOT ${ACTIVE_BAN_SQL("?")} AND EXISTS (SELECT 1 FROM posts p WHERE p.id = attachments.post_id AND ${publicChainSql("p")})`, binds: [userId],
});

// ---- changing them later ----------------------------------------------------------

async function findPicture(env, id, user) {
  const picture = await db(env).prepare(
    `SELECT a.id, a.post_id, a.created_by, a.world, p.created_at AS posted_at, ${publicChainSql("p")} AS is_open ` +
      "FROM attachments a JOIN posts p ON p.id = a.post_id WHERE a.id = ?",
  ).bind(id).first();
  const isMine = Number(picture?.created_by) === user.id;
  if (!picture || Number(picture.world) === 1 || (!isMine && !isStaffViewer(user))) fail(404, "attachment_not_found");
  return { id: picture.id, postId: Number(picture.post_id), postedAt: picture.posted_at, isOpen: Boolean(picture.is_open), isMine };
}

const notOpen = () => new HttpError(409, "this post isn't public right now, so you can only remove these words.");

/** What will be stored, once this member may do that. */
async function wordsFrom(request, env, user, picture) {
  const { words } = await readJson(request, jsonBytesFor(user.role));
  const { body, flagged } = await readWords(env, request, user, words, false);
  if (!body) {
    // Taking something private out always works, however old the post is.
    if (!picture.isMine) {
      await requireStaff(request, env);
      actAsStaff(request, user);
    }
    await assertNotBanned(env, user.id);
    return { body, flagged };
  }
  if (!picture.isMine) throw new HttpError(403, "only whoever posted a picture can change its words. you can remove them.");
  await assertCanPublish(env, user.id);
  // Staff read a waiting post once; its words can't change behind their back.
  if (!picture.isOpen) throw notOpen();
  if (!(await isEditWindowOpen(env, request, picture.postedAt))) throw tooOldToEdit();
  return { body, flagged };
}

async function changeWords(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "post-write", String(user.id));
  const picture = await findPicture(env, id, user);
  const { body, flagged } = await wordsFrom(request, env, user, picture);
  const written = await withWords((there) => {
    if (!there) throw new HttpError(503, "words in pictures aren't switched on here yet. try again later!");
    const change = body ? storeWords(db(env), picture.id, body, nowSeconds(), stillOpenFor(user.id))
      : db(env).prepare("DELETE FROM attachment_words WHERE attachment_id = ?").bind(picture.id);
    return change.run();
  });
  if (body && !wroteRow(written)) throw notOpen();
  await reportWatchedWords(env, { postId: picture.postId, authorId: user.id, words: flagged });
  aiAfterEdit(env, request, ctx, { id: picture.postId, editorId: user.id });
  return json({ words: body });
}

export function handlePictureWordRoutes(request, env, url, path, method, ctx) {
  const picture = /^\/api\/attachments\/([0-9a-f-]{36})\/words$/.exec(path);
  if (!picture) return null;
  if (method !== "PUT") fail(405, "method_not_supported");
  return changeWords(request, env, ctx, picture[1]);
}

// ---- the search index -------------------------------------------------------------

/** The minute job: puts posts whose picture words changed into the index again. */
export async function indexChangedWords(env) {
  const changed = await withWords((there) => (there
    ? rows(db(env).prepare(`SELECT id, post_id FROM picture_words_stale ORDER BY id LIMIT ${STALE_AT_ONCE}`)) : []));
  if (!changed.length) return;
  // They stay on the list, and out of the word search, until the index really
  // forgot the old words: also while search is off or its database is away.
  if (!(await indexNow(env, null, changed.map((row) => row.post_id)))) return;
  await db(env).prepare("DELETE FROM picture_words_stale WHERE id <= ?").bind(changed.at(-1).id).run();
}
