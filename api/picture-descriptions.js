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

// What's in a picture, in words, for members who can't see it. The writer
// types it, or their own device drafts it, and it's stored on the picture's
// row, so it goes wherever the picture goes.
//   PUT /api/attachments/:id/description   { description, isDraft? }
//
// With a new post it comes along as `descriptions`: one place for each
// picture, uploads first and then GIFs. `descriptionDrafts` has the same places and
// says where a computer wrote the first version: "kept" (nobody looked),
// "agreed" (the writer said it's right) or "changed".
import { aiAfterEdit } from "./ai/after-write.js";
import { actAsStaff, assertCanPublish, requireUser } from "./core/auth.js";
import { db, wroteRow } from "./core/db.js";
import { isEditWindowOpen, tooOldToEdit } from "./core/edit-rules.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { POLY_WORLD_MIME, worldSql } from "./core/poly-world.js";
import { isAdminOrOwner } from "./core/roles.js";
import { isRefusedChar } from "./core/text.js";
import { ACTIVE_BAN_SQL, canViewPost, publicChainSql } from "./core/visibility.js";
import { assertNewUserLimits } from "./newuser-limits.js";
import { readPostText, reportWatchedWords } from "./post-text.js";

export const MAX_DESCRIPTION_CHARS = 1000;
const DRAFT_ANSWERS = new Set(["kept", "agreed", "changed"]);

/** One line of plain text, or "" when there is none. */
export function cleanDescription(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") throw new HttpError(400, "a picture's description has to be text.");
  const line = [...value].map((char) => (isRefusedChar(char.codePointAt(0)) ? " " : char)).join("").replace(/\s+/g, " ").trim();
  if (line.length > MAX_DESCRIPTION_CHARS) throw new HttpError(400, `a picture's description can be up to ${MAX_DESCRIPTION_CHARS} characters.`);
  return line;
}

// The same rules as the post's own words: a description is something people read.
async function checked(env, request, user, value, { canHold }) {
  const line = cleanDescription(value);
  if (!line) return { text: null, hold: false, flagged: [] };
  const { body, hold, flagged } = await readPostText(env, request, user, { body: line }, { name: "picture description", canHold, maximum: MAX_DESCRIPTION_CHARS });
  return { text: body, hold, flagged };
}

// A form can only carry text, so there the lists are written as JSON.
function listIn(value) {
  if (value === undefined || value === null || value === "") return [];
  let list = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) throw new HttpError(400, "descriptions has to be a list.");
  return list;
}

/**
 * The descriptions sent with a new post, put on the pictures they're about:
 * { files, gifs, hold, flagged }. Each described picture gets `description`
 * ({ text, draft }). A world isn't a picture, so it gets none.
 */
export async function withDescriptions(env, request, user, { fields, files, gifs, gifIds }) {
  const sent = listIn(fields.descriptions);
  const drafts = listIn(fields.descriptionDrafts);
  if (sent.length > files.length + gifIds.length) throw new HttpError(400, "there are more descriptions than pictures.");
  let hold = false;
  const flagged = [];
  const describe = async (picture, place) => {
    if (picture.mime === POLY_WORLD_MIME) return picture;
    const found = await checked(env, request, user, sent[place], { canHold: true });
    if (!found.text) return picture;
    hold ||= found.hold;
    flagged.push(...found.flagged);
    return { ...picture, description: { text: found.text, draft: DRAFT_ANSWERS.has(drafts[place]) ? drafts[place] : null } };
  };
  const describedFiles = [];
  for (const [index, file] of files.entries()) describedFiles.push(await describe(file, index));
  const describedGifs = [];
  for (const gif of gifs) describedGifs.push(await describe(gif, files.length + gifIds.indexOf(gif.id)));
  return { files: describedFiles, gifs: describedGifs, hold, flagged };
}

/** What goes in the columns description and description_is_draft of a new picture. A draft nobody touched is still a draft. */
export const descriptionBinds = ({ description }) => [description?.text ?? null, description?.draft === "kept" ? 1 : 0];

/** Counts a new post's pictures. Totals for the whole forum, never who. */
export function countStatement(database, pictures) {
  const real = pictures.filter(({ mime }) => mime !== POLY_WORLD_MIME);
  if (!real.length) return null;
  const drafts = (...answers) => real.filter(({ description }) => answers.includes(description?.draft)).length;
  return database.prepare(
    "UPDATE picture_description_totals SET pictures = pictures + ?, described = described + ?, drafts_kept = drafts_kept + ?, drafts_changed = drafts_changed + ? WHERE id = 1",
  ).bind(real.length, real.filter(({ description }) => description).length, drafts("kept", "agreed"), drafts("changed"));
}

/** May this viewer offer to describe it? The answer to saving can still be no (an old post). */
export const mayDescribe = (viewer, { created_by: writer, mime, description, description_is_draft: isDraft }) =>
  Boolean(viewer) && mime !== POLY_WORLD_MIME && (viewer.id === Number(writer) || (isAdminOrOwner(viewer.role) && (!description || Number(isDraft) === 1)));

export async function descriptionTotals(env) {
  const row = await db(env).prepare("SELECT pictures, described, drafts_kept, drafts_changed FROM picture_description_totals WHERE id = 1").first();
  return { pictures: Number(row?.pictures ?? 0), described: Number(row?.described ?? 0), draftsKept: Number(row?.drafts_kept ?? 0), draftsChanged: Number(row?.drafts_changed ?? 0) };
}

// ---- changing one -----------------------------------------------------------------

async function findPicture(env, user, id) {
  const row = await db(env).prepare(
    "SELECT a.id, a.post_id, a.status, a.created_by, a.description, a.description_is_draft, p.author_id, p.visibility, p.parent_id, p.created_at, " +
      `${publicChainSql("p")} AS is_open FROM attachments a JOIN posts p ON p.id = a.post_id WHERE a.id = ? AND ${worldSql("a")} = 0 ` +
      "AND NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes r WHERE r.hash = a.hash AND a.status = 'approved') " +
      "AND NOT EXISTS (SELECT 1 FROM ncii_hashes n WHERE n.hash = a.hash)",
  ).bind(id).first();
  const seen = row && await canViewPost(env, row, user);
  const isTheirs = Number(row?.created_by) === user.id;
  if (!seen || (row.status !== "approved" && !isTheirs && !isAdminOrOwner(user.role))) fail(404, "attachment_not_found");
  return { row, isTheirs };
}

// What a person wrote stays theirs: only they change it, for as long as they
// could edit the post. A missing one or a computer's draft can always be
// filled in, also by staff, so old pictures don't stay silent.
async function assertMayDescribe(env, request, user, row, isTheirs) {
  if (!isTheirs && !isAdminOrOwner(user.role)) throw new HttpError(403, "only whoever posted this picture can describe it.");
  if (!row.description || Number(row.description_is_draft) === 1) return;
  if (!isTheirs) throw new HttpError(403, "somebody already described this picture. only they can change it.");
  if (!(await isEditWindowOpen(env, request, row.created_at))) throw tooOldToEdit();
}

export async function saveDescription(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  await assertCanPublish(env, user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "post-write", String(user.id));
  const { row, isTheirs } = await findPicture(env, user, id);
  await assertMayDescribe(env, request, user, row, isTheirs);
  // Staff read a waiting post once; its words can't change behind their back.
  if (!row.is_open) throw new HttpError(409, "this post isn't public right now, so its pictures can't be described.");
  const sent = await readJson(request);
  const isDraft = sent.isDraft === true;
  if (isDraft && (!isAdminOrOwner(user.role) || row.description)) throw new HttpError(409, "a draft only goes on a picture without a description.");
  if (!isTheirs) actAsStaff(request, user);
  const { text, flagged } = await checked(env, request, user, sent.description, { canHold: false });
  if (text) await assertNewUserLimits(env, request, user, { body: text });
  const saved = await db(env).prepare(
    "UPDATE attachments SET description = ?, description_is_draft = ? WHERE id = ? AND description IS ? AND description_is_draft = ? " +
      `AND NOT ${ACTIVE_BAN_SQL("?")} AND EXISTS (SELECT 1 FROM posts p WHERE p.id = attachments.post_id AND ${publicChainSql("p")})`,
  ).bind(text, text && isDraft ? 1 : 0, id, row.description, Number(row.description_is_draft), user.id).run();
  if (!wroteRow(saved)) throw new HttpError(409, "this description changed while you were typing. open the post again and have another look.");
  const postId = Number(row.post_id);
  await reportWatchedWords(env, { postId, authorId: user.id, words: flagged });
  aiAfterEdit(env, request, ctx, { id: postId, editorId: user.id });
  return json({ id, description: text, descriptionIsDraft: Boolean(text) && isDraft });
}
