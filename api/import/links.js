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

// Links between imported messages. The Discord reader leaves a token,
// {{discord-msg:<id>|<original link>}}, which becomes the address of the post
// that message turned into. When the message never came, the original link
// goes back in.
//
// It happens twice: before posts are written, for what is already in, and at
// the end over every post that still holds a token.
import { rows } from "../core/db.js";
import { lookup } from "./budget.js";

// "](" before a token means it sits inside a [label](link).
const TOKEN = /(\]\()?\{\{discord-msg:(\d{1,25})(?:\|(https:\/\/[^\s{}|]{1,300}))?\}\}/g;
const PAGE = 100;

const postPath = (id) => `/posts/${id}`;

/** `known` maps a message id to a post id. Tokens it lacks stay, unless `isFinal`. */
export function replaceTokens(body, known, isFinal) {
  let rewritten = 0;
  let original = 0;
  const text = body.replace(TOKEN, (token, open = "", id, url = "") => {
    const postId = known.get(id);
    if (postId === undefined) {
      if (!isFinal) return token;
      original += 1;
      return open + url;
    }
    rewritten += 1;
    // A bare path isn't a link in forum markup, so it gets a label.
    return open ? open + postPath(postId) : `[${postPath(postId)}](${postPath(postId)})`;
  });
  return { body: text, rewritten, original };
}

async function knownTargets(database, jobId, bodies) {
  const ids = bodies.flatMap((body) => [...body.matchAll(TOKEN)].map((match) => match[2]));
  const found = ids.length ? await lookup(database,
    "SELECT source_id, post_id FROM import_posts WHERE job_id = ? AND source_id IN (SELECT value FROM json_each(?))", jobId, ids) : [];
  return new Map(found.map((row) => [row.source_id, Number(row.post_id)]));
}

/** Before writing. Returns new posts, and how many links it filled in. */
export async function rewriteKnownLinks(database, jobId, posts) {
  const known = await knownTargets(database, jobId, posts.map((post) => String(post.body ?? "")));
  if (!known.size) return { posts, rewritten: 0 };
  const results = posts.map((post) => replaceTokens(String(post.body ?? ""), known, false));
  return {
    posts: posts.map((post, index) => (results[index].rewritten ? { ...post, body: results[index].body } : post)),
    rewritten: results.reduce((sum, result) => sum + result.rewritten, 0),
  };
}

/**
 * At the end: one page of posts that still hold tokens, after post `afterId`,
 * so someone who typed a token by hand can't keep it going forever.
 */
export async function fixLinksPage(database, jobId, afterId) {
  const page = await rows(database.prepare(
    "SELECT p.id, p.body FROM import_posts ip JOIN posts p ON p.id = ip.post_id " +
      `WHERE ip.job_id = ? AND p.id > ? AND instr(p.body, '{{discord-msg:') > 0 ORDER BY p.id LIMIT ${PAGE}`,
  ).bind(jobId, afterId));
  const known = await knownTargets(database, jobId, page.map((row) => row.body));
  const results = page.map(({ id, body }) => ({ id: Number(id), was: body, ...replaceTokens(body, known, true) }));
  const changed = results.filter((result) => result.body !== result.was);
  if (changed.length) await database.batch(changed.map(({ id, body }) => database.prepare("UPDATE posts SET body = ? WHERE id = ?").bind(body, id)));
  return {
    done: page.length < PAGE, afterId: results.at(-1)?.id ?? afterId, changedIds: changed.map((result) => result.id),
    rewritten: results.reduce((sum, result) => sum + result.rewritten, 0), original: results.reduce((sum, result) => sum + result.original, 0),
  };
}
