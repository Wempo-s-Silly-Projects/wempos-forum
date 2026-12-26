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

// Community import: the ONE writer. Puts an import bundle (bundle.ts) into
// the database inside the daily write budget (budget.ts), and can stop and
// pick up again: every call takes a startIndex and answers
// { done, nextIndex, rowsWritten }.
//
// It never goes through the post routes: no notifications, mentions,
// follows, AI hooks, approvals or rate limits fire for history. Rows are
// written straight, with these guarantees:
// - re-running never doubles anything: posts carry idempotency_key
//   'imp:<job>:<source id>' (UNIQUE with author_id, INSERT OR IGNORE) and
//   every member/place/post is looked up in its import_* map first;
// - each post goes in one all-or-nothing batch with its map row, tag,
//   images, permalinks and missing items, so a stop between batches never
//   leaves half a post;
// - members become placeholder accounts nobody can sign in to: the
//   password salt and hash are '!', which is not hex, so verifyPassword
//   always says no (api/core/passwords.ts) until the person claims it.
// Every id in a batch is reached by subquery over import_posts / the
// idempotency key, so one batch can hold a topic and its replies.
import { forumDb, type ForumDb, type ForumStatement } from "../core/forum-db.ts";
import type { ImportMember, ImportPlace, ImportSource, MissingItem } from "./bundle.ts";
import {
  addUnit, DETAIL_MAX, emptyBatch, flush, FORMER_MEMBER_NAME, FORMER_MEMBER_SOURCE, lookup, MAX_NAME_ATTEMPTS,
  missingStatement, nowSecondsFrom, PLACEHOLDER_SECRET, ROWS, startRun,
  type ImportEnv, type WriteOptions, type WriteResult,
} from "./batch.ts";
import { baseUsername, tagLabel, tagSlug, usernameCandidate } from "./names.ts";

export type { FetchImage, ImportEnv, WriteOptions, WriteResult } from "./batch.ts";
export { writePosts } from "./writer-posts.ts";

// --------------------------------------------------------------- jobs

export interface NewJob {
  readonly source: ImportSource;
  readonly communityName: string;
  readonly settings?: Readonly<Record<string, unknown>>;
}

/** Makes the job row the writer works against. Returns its id. */
export async function createImportJob(env: ImportEnv, job: NewJob, nowMs: number = Date.now()): Promise<number> {
  const now = nowSecondsFrom(nowMs);
  const result = await forumDb(env).prepare(
    "INSERT INTO import_jobs (source, status, community_name, settings_json, created_at, updated_at) " +
      "VALUES (?, 'scanned', ?, ?, ?, ?)",
  ).bind(job.source, String(job.communityName).slice(0, 200), JSON.stringify(job.settings ?? {}), now, now).run();
  return Number(result.meta.last_row_id);
}

/** Stores missing items a reader found (private channels, stickers...),
 *  inside the budget. */
export async function recordMissing(
  env: ImportEnv, jobId: number, items: readonly MissingItem[], options: WriteOptions = {},
): Promise<WriteResult> {
  const run = await startRun(env, jobId, options);
  const batch = emptyBatch();
  const start = options.startIndex ?? 0;
  for (let index = start; index < items.length; index += 1) {
    const item = items[index] as MissingItem;
    const unit = { statements: [missingStatement(run.db, jobId, item)], estimate: ROWS.missing, bytes: 0 };
    if (!(await addUnit(run, batch, unit, { phase: "missing", nextIndex: index }))) {
      await flush(run, batch, { phase: "missing", nextIndex: index });
      return { done: false, nextIndex: index, rowsWritten: run.written, stoppedForBudget: true, counts: {} };
    }
  }
  await flush(run, batch, { phase: "missing", nextIndex: items.length });
  return { done: true, nextIndex: items.length, rowsWritten: run.written, stoppedForBudget: false, counts: { missing: items.length - start } };
}

// ------------------------------------------------------------ members

async function usernameKeyTaken(db: ForumDb, key: string): Promise<boolean> {
  return Boolean(await db.prepare("SELECT 1 AS hit FROM users WHERE username_key = ? LIMIT 1").bind(key).first());
}

/** The first free candidate for `base` (base, base_2, base_3...). */
export async function pickUsername(db: ForumDb, base: string, claimed: ReadonlySet<string>): Promise<string> {
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt += 1) {
    const candidate = usernameCandidate(base, attempt);
    const key = candidate.toLowerCase();
    if (!claimed.has(key) && !(await usernameKeyTaken(db, key))) return candidate;
  }
  // A name taken 500 times over: a random tail always lands.
  return usernameCandidate(base, MAX_NAME_ATTEMPTS + 1 + (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % 1_000_000);
}

function placeholderUserStatement(db: ForumDb, username: string, createdAt: number): ForumStatement {
  return db.prepare(
    "INSERT INTO users (username, username_key, password_salt, password_hash, role, bio, created_at, " +
      "account_version, accounts_v2_at) VALUES (?, ?, ?, ?, 'member', '', ?, 2, ?)",
  ).bind(username, username.toLowerCase(), PLACEHOLDER_SECRET, PLACEHOLDER_SECRET, createdAt, createdAt);
}

function memberMapStatement(db: ForumDb, jobId: number, sourceId: string, usernameKey: string, isBot: boolean): ForumStatement {
  return db.prepare(
    "INSERT OR IGNORE INTO import_members (job_id, source_id, user_id, is_bot) " +
      "SELECT ?, ?, id, ? FROM users WHERE username_key = ?",
  ).bind(jobId, sourceId, isBot ? 1 : 0, usernameKey);
}

function validJoinedAt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/** Old members -> placeholder accounts. Anonymised members all share one
 *  "former_member" placeholder per job. Bots are kept (flagged). */
export async function writeMembers(
  env: ImportEnv, jobId: number, members: readonly ImportMember[], options: WriteOptions = {},
): Promise<WriteResult> {
  const run = await startRun(env, jobId, options);
  const batch = emptyBatch();
  const start = options.startIndex ?? 0;
  const known = new Set((await lookup<{ source_id: string }>(run.db,
    "SELECT source_id FROM import_members WHERE job_id = ? AND source_id IN (SELECT value FROM json_each(?))",
    jobId, [FORMER_MEMBER_SOURCE, ...members.slice(start).map((member) => String(member.sourceId))])).map((row) => row.source_id));
  const claimed = new Set<string>();
  let formerKey: string | null = null;
  const counts = { created: 0, alreadyThere: 0, anonymised: 0, bots: 0 };
  for (let index = start; index < members.length; index += 1) {
    const member = members[index] as ImportMember;
    const sourceId = String(member.sourceId);
    const cursor = { phase: "members", nextIndex: index };
    if (known.has(sourceId)) { counts.alreadyThere += 1; continue; }
    const statements: ForumStatement[] = [];
    let estimate = ROWS.member;
    let newFormerKey: string | null = null;
    let newKey: string | null = null;
    if (member.anonymise) {
      if (!known.has(FORMER_MEMBER_SOURCE) && formerKey === null) {
        const name = await pickUsername(run.db, FORMER_MEMBER_NAME, claimed);
        newFormerKey = name.toLowerCase();
        statements.push(placeholderUserStatement(run.db, name, run.nowS),
          memberMapStatement(run.db, jobId, FORMER_MEMBER_SOURCE, newFormerKey, false));
        estimate += ROWS.user + ROWS.member;
      }
      statements.push(run.db.prepare(
        "INSERT OR IGNORE INTO import_members (job_id, source_id, user_id, is_bot) " +
          "SELECT ?, ?, user_id, ? FROM import_members WHERE job_id = ? AND source_id = ?",
      ).bind(jobId, sourceId, member.isBot ? 1 : 0, jobId, FORMER_MEMBER_SOURCE));
    } else {
      const name = await pickUsername(run.db, baseUsername(member.displayName, member.sourceUsername), claimed);
      newKey = name.toLowerCase();
      statements.push(placeholderUserStatement(run.db, name, validJoinedAt(member.joinedAt, run.nowS)),
        memberMapStatement(run.db, jobId, sourceId, newKey, Boolean(member.isBot)));
      estimate += ROWS.user;
    }
    if (!(await addUnit(run, batch, { statements, estimate, bytes: 0 }, cursor))) {
      await flush(run, batch, cursor);
      return { done: false, nextIndex: index, rowsWritten: run.written, stoppedForBudget: true, counts };
    }
    if (newFormerKey) { formerKey = newFormerKey; claimed.add(newFormerKey); known.add(FORMER_MEMBER_SOURCE); }
    if (newKey) claimed.add(newKey);
    known.add(sourceId);
    counts.created += newKey ? 1 : 0;
    counts.anonymised += member.anonymise ? 1 : 0;
    counts.bots += member.isBot ? 1 : 0;
  }
  await flush(run, batch, { phase: "members", nextIndex: members.length });
  return { done: true, nextIndex: members.length, rowsWritten: run.written, stoppedForBudget: false, counts };
}

// ------------------------------------------------------------- places

const TAG_TOTAL_MAX = 50;

/** Old channels/forums -> a tag each (made by `creatorId`, the owner who
 *  runs the import) and a board. Two places with the same slug share a tag;
 *  a slug that already exists on the forum is reused. Past the forum's tag
 *  limit a place gets no tag (its posts still come) and is listed. */
export async function writePlaces(
  env: ImportEnv, jobId: number, places: readonly ImportPlace[], creatorId: number, options: WriteOptions = {},
): Promise<WriteResult> {
  const run = await startRun(env, jobId, options);
  const batch = emptyBatch();
  const start = options.startIndex ?? 0;
  const known = new Set((await lookup<{ source_id: string }>(run.db,
    "SELECT source_id FROM import_places WHERE job_id = ? AND source_id IN (SELECT value FROM json_each(?))",
    jobId, places.slice(start).map((place) => String(place.sourceId)))).map((row) => row.source_id));
  const counts = { places: 0, alreadyThere: 0 };
  for (let index = start; index < places.length; index += 1) {
    const place = places[index] as ImportPlace;
    const sourceId = String(place.sourceId);
    const cursor = { phase: "places", nextIndex: index };
    if (known.has(sourceId)) { counts.alreadyThere += 1; continue; }
    const slug = tagSlug(place.name);
    const board = place.kind === "announcements" ? "updates" : "general";
    const statements = [
      run.db.prepare(
        "INSERT INTO forum_tags (slug, label, created_by, created_at) SELECT ?, ?, ?, ? " +
          "WHERE (SELECT COUNT(*) FROM forum_tags) < " + TAG_TOTAL_MAX + " ON CONFLICT(slug) DO NOTHING",
      ).bind(slug, tagLabel(place.name), creatorId, run.nowS),
      run.db.prepare(
        "INSERT OR IGNORE INTO import_places (job_id, source_id, name, board, tag_id) " +
          "VALUES (?, ?, ?, ?, (SELECT id FROM forum_tags WHERE slug = ?))",
      ).bind(jobId, sourceId, String(place.name).slice(0, DETAIL_MAX), board, slug),
      // Listed only when the tag limit left this place without a tag.
      run.db.prepare(
        "INSERT INTO import_missing (job_id, kind, reason, source_id, place, detail) " +
          "SELECT ?, 'place', 'unsupported', ?, ?, 'no tag: the forum tag limit was reached' " +
          "WHERE NOT EXISTS (SELECT 1 FROM forum_tags WHERE slug = ?)",
      ).bind(jobId, sourceId, String(place.name).slice(0, DETAIL_MAX), slug),
    ];
    const unit = { statements, estimate: ROWS.tag + ROWS.place + ROWS.missing, bytes: 0 };
    if (!(await addUnit(run, batch, unit, cursor))) {
      await flush(run, batch, cursor);
      return { done: false, nextIndex: index, rowsWritten: run.written, stoppedForBudget: true, counts };
    }
    known.add(sourceId);
    counts.places += 1;
  }
  await flush(run, batch, { phase: "places", nextIndex: places.length });
  return { done: true, nextIndex: places.length, rowsWritten: run.written, stoppedForBudget: false, counts };
}

