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

// Smaller copies of post pictures, so a phone doesn't have to fetch the big
// one (docs/picture-sizes.md).
//
// The writer's browser makes them and sends them along with the picture.
// Nothing it sends is believed: a Durable Object opens every copy next to the
// picture (picture-check.js) and only copies that show the same are stored.
// So a copy that exists is a checked one. They hang on the picture's own row,
// go through the same door (servePicture in attachments.js) and disappear with
// it. Whatever goes wrong here, readers just get the picture itself.
import { db, rows } from "./core/db.js";
import { imageResponse } from "./core/images.js";
import { drainDeletions, guardedGet, mediaBucket, writesToR2 } from "./core/media-store.js";

export const MAX_COPIES = 3;
export const MAX_COPIES_BYTES = 3 * 1024 * 1024;
export const CHECK_PATH = "/internal/picture-check";
const CHECKER_NAME = "picture-check";

const PREFIX = "picture-sizes/";
export const copiesKey = (attachmentId) => PREFIX + attachmentId;
const DRAIN = Object.freeze({
  from: PREFIX, until: "picture-sizes0",
  imageExists: `EXISTS (SELECT 1 FROM attachments a WHERE a.id = substr(q.key, ${PREFIX.length + 1}))`,
  ledgerExists: `EXISTS (SELECT 1 FROM picture_sizes s WHERE s.attachment_id = substr(q.key, ${PREFIX.length + 1}))`,
});

const ready = new WeakSet();

/** Are the tables there? What was removed stays refused when this is switched off, so that question asks this. */
export async function hasSizeTables(env) {
  if (ready.has(env.FORUM_DB)) return true;
  try {
    await db(env).prepare("SELECT 1 FROM picture_sizes, picture_size_hashes WHERE 0 LIMIT 1").first();
    ready.add(env.FORUM_DB);
    return true;
  } catch (error) {
    if (!/no such table/i.test(String(error?.message ?? error))) throw error;
    return false;
  }
}

/** Only with PICTURE_SIZES = "on", R2 taking new pictures (MEDIA_STEP 2 or more) and somewhere to check them. */
export const wantsCopies = (env) => env.PICTURE_SIZES === "on" && writesToR2(env) && Boolean(env.ANUBIS?.getByName);
const showsCopies = async (env) => wantsCopies(env) && hasSizeTables(env);

// ---- coming in ------------------------------------------------------------------------

/** One body for the object: a line that says what's in it, then the picture and its copies. */
export function packForCheck({ id, hash, bytes, copies }) {
  const line = new TextEncoder().encode(`${JSON.stringify({ id, hash, sizes: [bytes, ...copies].map(({ length }) => length) })}\n`);
  return new Blob([line, bytes, ...copies]);
}

/** Has the copies of a stored picture checked and kept. Slow, so it's for after the answer. */
export async function keepCopies(env, picture) {
  if (!picture.copies?.length || !(await showsCopies(env))) return;
  const answer = await env.ANUBIS.getByName(CHECKER_NAME)
    .fetch(new Request(`http://forum${CHECK_PATH}`, { method: "POST", body: packForCheck(picture) }));
  if (!answer.ok) console.warn("smaller copies not kept:", picture.id, await answer.text());
}

// ---- going out ------------------------------------------------------------------------

/** For a SELECT on attachments: what copiesOf needs, or nothing while this is off. */
export const copiesSql = async (env) => (await showsCopies(env)
  ? ", (SELECT s.parts FROM picture_sizes s WHERE s.attachment_id = attachments.id) AS size_parts" +
    ", (SELECT s.blur FROM picture_sizes s WHERE s.attachment_id = attachments.id) AS size_blur"
  : "");

/** What the page may choose from: { sizes: [{ width, height }], blur }. A waiting picture has none: staff judge the picture itself. */
export function copiesOf(row) {
  if (row.status !== "approved" || !row.size_parts) return {};
  const sizes = JSON.parse(row.size_parts).map(({ width, height }) => ({ width, height }));
  return { sizes, ...(row.size_blur ? { blur: row.size_blur } : {}) };
}

/** The copy that is `width` dots wide, or null: then the picture itself has to do. The caller knows who may see it. */
export async function copyResponse(env, attachmentId, width, cacheControl) {
  if (!(await showsCopies(env))) return null;
  const [row] = await rows(db(env).prepare("SELECT parts FROM picture_sizes WHERE attachment_id = ?").bind(attachmentId));
  const part = row && JSON.parse(row.parts).find((one) => one.width === width);
  if (!part) return null;
  const bytes = await guardedGet(env, mediaBucket(env), copiesKey(attachmentId), { range: { offset: part.at, length: part.size } });
  return bytes?.length === part.size ? imageResponse(bytes, part.mime, cacheControl) : null;
}

// ---- cleaning up ------------------------------------------------------------------------

/** The every-minute tick: deletes the copies of pictures that are gone, also while this is switched off. */
export async function runPictureSizesTick(env) {
  const tick = { deleted: 0 };
  const database = db(env);
  const queued = await database.prepare("SELECT 1 FROM r2_deletions WHERE key >= ? AND key < ? LIMIT 1").bind(DRAIN.from, DRAIN.until).first();
  if (queued) tick.deleted = await drainDeletions(database, mediaBucket(env), DRAIN);
  return tick;
}

/** How many bytes the copies take up in R2. */
export async function copiesBytes(env) {
  if (!(await hasSizeTables(env))) return 0;
  return Number((await db(env).prepare("SELECT COALESCE(SUM(size), 0) AS total FROM picture_sizes").first())?.total ?? 0);
}
