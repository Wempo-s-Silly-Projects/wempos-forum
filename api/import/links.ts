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

// Discord message links inside imported posts. The reader leaves a token
// {{discord-msg:<id>|<original link>}} (api/import/discord/markup.ts); this
// turns it into the forum address of the post that message became, or, when
// that message never came, back into the original Discord link.
//
// Two passes: before a batch is written (targets that are already in), and
// once at the end of the job over every post still holding a token.
import type { ForumDb } from "../core/forum-db.ts";
import type { ImportPost } from "./bundle.ts";
import { lookup } from "./batch.ts";

/** "](" before the token means it sits inside a [label](url) link. */
export const MSG_TOKEN = /(\]\()?\{\{discord-msg:(\d{1,25})(?:\|(https:\/\/[^\s{}|]{1,300}))?\}\}/g;
const FIXUP_PAGE = 100;

export interface LinkCounts {
  /** Tokens that now point at a forum post. */
  readonly rewritten: number;
  /** Tokens put back to their Discord link (the target never came). */
  readonly original: number;
}

export const postPath = (postId: number): string => "/posts/" + postId;

/** Ids every token in `bodies` points at. */
export function tokenIds(bodies: readonly string[]): string[] {
  const ids = new Set<string>();
  for (const body of bodies) for (const m of body.matchAll(MSG_TOKEN)) ids.add(m[2] as string);
  return [...ids];
}

/** Replaces tokens. `known` = Discord id -> forum post id. With
 *  `final` false, tokens whose target isn't known yet stay for later. */
export function replaceTokens(body: string, known: ReadonlyMap<string, number>, final: boolean): { body: string; counts: LinkCounts } {
  let rewritten = 0;
  let original = 0;
  const out = body.replace(MSG_TOKEN, (whole, inLink: string | undefined, id: string, url: string | undefined) => {
    const postId = known.get(id);
    const prefix = inLink ?? "";
    if (postId !== undefined) {
      rewritten += 1;
      const path = postPath(postId);
      // A bare relative path isn't a link in forum markup: wrap it.
      return inLink ? prefix + path : "[" + path + "](" + path + ")";
    }
    if (!final) return whole;
    original += 1;
    return prefix + (url ?? "");
  });
  return { body: out, counts: { rewritten, original } };
}

async function knownTargets(db: ForumDb, jobId: number, ids: readonly string[]): Promise<Map<string, number>> {
  const rows = await lookup<{ source_id: string; post_id: number }>(db,
    "SELECT source_id, post_id FROM import_posts WHERE job_id = ? AND source_id IN (SELECT value FROM json_each(?))", jobId, ids);
  return new Map(rows.map((row) => [String(row.source_id), Number(row.post_id)]));
}

/** Before writing: point tokens at targets already imported. Returns new
 *  post objects (the input is left alone). */
export async function rewriteKnownLinks(
  db: ForumDb, jobId: number, posts: readonly ImportPost[],
): Promise<{ posts: ImportPost[]; rewritten: number }> {
  const ids = tokenIds(posts.map((post) => String(post.body ?? "")));
  if (ids.length === 0) return { posts: [...posts], rewritten: 0 };
  const known = await knownTargets(db, jobId, ids);
  let rewritten = 0;
  const out = posts.map((post) => {
    const result = replaceTokens(String(post.body ?? ""), known, false);
    rewritten += result.counts.rewritten;
    return result.counts.rewritten > 0 ? { ...post, body: result.body } : post;
  });
  return { posts: out, rewritten };
}

export interface FixupPage {
  readonly done: boolean;
  /** Where the next page starts (forum post id). */
  readonly afterId: number;
  readonly posts: number;
  /** The posts whose text changed, so the search index can follow. */
  readonly changedIds: readonly number[];
  readonly counts: LinkCounts;
}

/** End of job: one page of posts holding tokens, after post `afterId`
 *  (so a member who typed the token text by hand can't loop it). Every
 *  token is resolved, to a post or back to its Discord link. */
export async function fixupLinksPage(db: ForumDb, jobId: number, afterId: number): Promise<FixupPage> {
  const result = await db.prepare(
    "SELECT p.id, p.body FROM import_posts ip JOIN posts p ON p.id = ip.post_id " +
      "WHERE ip.job_id = ? AND p.id > ? AND instr(p.body, '{{discord-msg:') > 0 ORDER BY p.id LIMIT " + FIXUP_PAGE,
  ).bind(jobId, afterId).all<{ id: number; body: string }>();
  const rows = result.results || [];
  if (rows.length === 0) return { done: true, afterId, posts: 0, changedIds: [], counts: { rewritten: 0, original: 0 } };
  const known = await knownTargets(db, jobId, tokenIds(rows.map((row) => String(row.body))));
  let rewritten = 0;
  let original = 0;
  const statements = [];
  const changedIds: number[] = [];
  for (const row of rows) {
    const next = replaceTokens(String(row.body), known, true);
    rewritten += next.counts.rewritten;
    original += next.counts.original;
    if (next.body === row.body) continue;
    statements.push(db.prepare("UPDATE posts SET body = ? WHERE id = ?").bind(next.body, Number(row.id)));
    changedIds.push(Number(row.id));
  }
  if (statements.length > 0) await db.batch(statements);
  const lastId = Number(rows[rows.length - 1]?.id) || afterId;
  return { done: rows.length < FIXUP_PAGE, afterId: lastId, posts: statements.length, changedIds, counts: { rewritten, original } };
}
