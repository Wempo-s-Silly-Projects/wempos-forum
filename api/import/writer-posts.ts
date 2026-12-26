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

// Community import: writing posts (topic starts and replies), with their
// images, tags, topic map (for old links) and missing items. Posts must come in order:
// a topic's first post before its replies, a reply after what it answers.
//
// Placement (the forum has three levels: topic, reply, reply-to-reply):
// - a reply to a known post at level 1 or 2 hangs under it; a reply to a
//   level-3 post hangs under that post's parent, with a quote line
//   "> @name: snippet" (the composer's quote format) so nothing is lost;
// - a reply to a post in another topic hangs under its own topic, quoted;
// - a reply to something that never came hangs under its topic and is
//   listed as 'reply_target_missing';
// - a reply whose topic start never came becomes a topic itself.
// A topic is inserted with its final last_activity_at (its newest post in
// this call), so replies never bump it one by one. Only a topic from an
// earlier call gets one UPDATE per batch.
// More than 3 pictures: the rest go in follow-up replies by the same
// author, 3 each, so no picture is lost.
import type { ForumDb, ForumStatement } from "../core/forum-db.ts";
import { createAvatarVersion, imageDimensionsStatement, inspectImageUpload, sniffImageMime } from "../core/images.ts";
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_CHUNK_BYTES, MAX_ATTACHMENT_FILES, sha256Hex } from "../attachments.ts";
import { isRemovedUpload } from "../core/removed-images.ts";
import { checkUpload } from "../core/image-scan.ts";
import { indexInsertStatements } from "../search-index.ts";
import { maskSpoilers } from "../core/spoilers.ts";
import type { ImportImage, ImportPost, MissingItem } from "./bundle.ts";
import {
  addUnit, DETAIL_MAX, EMPTY_BODY_WITH_PICTURES, emptyBatch, flush, idempotencyKey, lookup, missingStatement,
  MORE_PICTURES_BODY, QUOTE_SNIPPET_LIMIT, ROWS, startRun, WINDOW,
  type Batch, type FetchImage, type ImportEnv, type RunState, type WriteOptions, type WriteResult,
} from "./batch.ts";
import { databaseBytes, rowsWritten, spend } from "./budget.ts";

// A post reached either by its forum id (imported in an earlier call) or
// by its source id through import_posts (imported in this call).
type Ref = { readonly id: number } | { readonly source: string };

interface Placed {
  readonly self: Ref;
  readonly root: Ref;
  readonly parent: Ref | null;
  readonly depth: 0 | 1 | 2;
  readonly board: string;
  readonly author: string;
  readonly body: string;
  /** True when the topic start was written in an earlier call. */
  readonly fromEarlierCall: boolean;
}

interface Member { readonly userId: number; readonly username: string }
interface Place { readonly name: string; readonly board: string; readonly tagId: number | null }

interface PreparedImage {
  readonly mime: string;
  readonly bytes: Uint8Array;
  readonly hash: string;
  readonly width: number | null;
  readonly height: number | null;
}

interface PostContext {
  readonly run: RunState;
  readonly env: ImportEnv;
  readonly fetchImage: FetchImage;
  readonly placed: Map<string, Placed>;
  readonly members: Map<string, Member>;
  readonly places: Map<string, Place>;
  readonly topicLast: Map<string, number>;
  readonly searchOn: boolean;
  dbBytes: number | null;
  queuedBytes: number;
}

const refKey = (ref: Ref): string => ("id" in ref ? "id:" + ref.id : "src:" + ref.source);

function refSql(ref: Ref, jobId: number): { sql: string; binds: unknown[] } {
  if ("id" in ref) return { sql: "?", binds: [ref.id] };
  return { sql: "(SELECT post_id FROM import_posts WHERE job_id = ? AND source_id = ?)", binds: [jobId, ref.source] };
}

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();
// Spoilers are masked before cutting, so a quote never shows hidden text.
const snippet = (text: string): string => {
  const masked = collapse(maskSpoilers(text));
  return masked.length > QUOTE_SNIPPET_LIMIT ? masked.slice(0, QUOTE_SNIPPET_LIMIT) + "…" : masked;
};
const quoteLine = (author: string, body: string): string => "> @" + collapse(author) + ": " + snippet(body) + "\n";

/** "*reactions: 👍 12 · 🎉 3*" (italic, docs: src/client/markdown.ts). */
export function reactionsLine(reactions: ImportPost["reactions"]): string {
  const parts = (reactions || [])
    .filter((reaction) => reaction && typeof reaction.emoji === "string" && reaction.emoji.trim() && reaction.count > 0)
    .map((reaction) => reaction.emoji.trim().replace(/\*/g, "") + " " + Math.floor(reaction.count));
  return parts.length === 0 ? "" : "*reactions: " + parts.join(" · ") + "*";
}

function composeBody(post: ImportPost, quote: string, hasPictures: boolean): string | null {
  const reactions = reactionsLine(post.reactions);
  let main = String(post.body ?? "");
  if (main.trim() === "") {
    if (!hasPictures && !quote && !reactions) return null;
    main = hasPictures ? EMPTY_BODY_WITH_PICTURES : "";
  }
  const text = quote + main + (reactions ? "\n\n" + reactions : "");
  return text.trim() === "" ? null : text;
}

// ------------------------------------------------------------- lookups

/** Loads members, and posts already written, that this window refers to. */
async function loadWindow(context: PostContext, posts: readonly ImportPost[]): Promise<void> {
  const { db, jobId } = context.run;
  const authorIds = posts.map((post) => String(post.authorId)).filter((id) => !context.members.has(id));
  for (const row of await lookup<{ source_id: string; user_id: number; username: string }>(db,
    "SELECT m.source_id, m.user_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.job_id = ? AND m.source_id IN (SELECT value FROM json_each(?))", jobId, authorIds)) {
    context.members.set(row.source_id, { userId: Number(row.user_id), username: String(row.username) });
  }
  const postIds = posts.flatMap((post) => [post.sourceId, post.topicId, post.replyToId])
    .filter((id): id is string => typeof id === "string" && id !== "" && !context.placed.has(id));
  const rows = await lookup<{
    source_id: string; post_id: number; root_post_id: number; parent_id: number | null; board: string; body: string; username: string;
  }>(db,
    "SELECT ip.source_id, ip.post_id, ip.root_post_id, p.parent_id, p.board, p.body, u.username " +
      "FROM import_posts ip JOIN posts p ON p.id = ip.post_id JOIN users u ON u.id = p.author_id " +
      "WHERE ip.job_id = ? AND ip.source_id IN (SELECT value FROM json_each(?))", jobId, postIds);
  for (const row of rows) {
    const parentId = row.parent_id === null ? null : Number(row.parent_id);
    const depth = parentId === null ? 0 : parentId === Number(row.root_post_id) ? 1 : 2;
    context.placed.set(row.source_id, {
      self: { id: Number(row.post_id) }, root: { id: Number(row.root_post_id) },
      parent: parentId === null ? null : { id: parentId }, depth, board: String(row.board),
      author: String(row.username), body: String(row.body), fromEarlierCall: true,
    });
  }
}

async function loadPlaces(db: ForumDb, jobId: number): Promise<Map<string, Place>> {
  const result = await db.prepare(
    "SELECT source_id, name, board, tag_id FROM import_places WHERE job_id = ? LIMIT 5000",
  ).bind(jobId).all<{ source_id: string; name: string; board: string; tag_id: number | null }>();
  return new Map((result.results || []).map((row) => [row.source_id, {
    name: String(row.name), board: String(row.board), tagId: row.tag_id === null ? null : Number(row.tag_id),
  }]));
}

// -------------------------------------------------------------- images

const missingImage = (post: ImportPost, image: ImportImage, place: string, kind: MissingItem["kind"], reason: MissingItem["reason"], note = ""): MissingItem => ({
  kind, reason, sourceId: String(image.sourceId || post.sourceId), place,
  detail: (String(image.filename || "").slice(0, DETAIL_MAX - 40) + (note ? " (" + note + ")" : "")).trim(),
});

async function fetchSafely(fetchImage: FetchImage, url: string): Promise<Uint8Array | null> {
  try {
    const bytes = await fetchImage(url);
    return bytes instanceof Uint8Array ? bytes : null;
  } catch {
    return null;
  }
}

/** Fetches and checks a post's images. Every image either comes back
 *  ready or as a missing item. */
async function prepareImages(
  context: PostContext, post: ImportPost, place: string,
): Promise<{ ready: PreparedImage[]; missing: MissingItem[]; bytes: number }> {
  const ready: PreparedImage[] = [];
  const missing: MissingItem[] = [];
  let bytes = 0;
  for (const image of post.images || []) {
    if (Number(image.size) > MAX_ATTACHMENT_BYTES) { missing.push(missingImage(post, image, place, "image", "image_too_big")); continue; }
    if (image.contentType && !/^image\//i.test(image.contentType)) {
      missing.push(missingImage(post, image, place, "file", "file_not_image"));
      continue;
    }
    const raw = await fetchSafely(context.fetchImage, image.url);
    if (!raw) { missing.push(missingImage(post, image, place, "image", "image_fetch_failed")); continue; }
    if (raw.length > MAX_ATTACHMENT_BYTES) { missing.push(missingImage(post, image, place, "image", "image_too_big")); continue; }
    if (!sniffImageMime(raw)) { missing.push(missingImage(post, image, place, "file", "file_not_image")); continue; }
    const inspected = await inspectImageUpload(raw);
    if (!inspected) { missing.push(missingImage(post, image, place, "file", "file_not_image", "couldn't read it")); continue; }
    const hash = await sha256Hex(inspected.bytes);
    if (await isRemovedUpload(context.run.db, inspected)) {
      missing.push(missingImage(post, image, place, "image", "unsupported", "removed under a takedown"));
      continue;
    }
    const scan = await checkUpload(context.env, inspected, { source: "import", uploaderId: null, ref: String(post.sourceId) });
    // Stops the tick instead of losing the picture; the job tries again.
    if (scan === "down") throw new Error("import: the picture check isn't answering");
    if (scan !== "clear") {
      missing.push(missingImage(post, image, place, "image", "unsupported", "not cleared by the picture check"));
      continue;
    }
    const size = inspected.bytes.length;
    if (context.dbBytes !== null && context.dbBytes + context.queuedBytes + bytes + size > context.run.budget.maxBytes) {
      missing.push(missingImage(post, image, place, "image", "over_size_budget"));
      continue;
    }
    bytes += size;
    ready.push({ mime: inspected.mime, bytes: inspected.bytes, hash, width: inspected.width, height: inspected.height });
  }
  return { ready, missing, bytes };
}

/** attachments + chunk rows for one post, found by its idempotency key.
 *  Imported pictures are approved (the owner brought them), unless the
 *  hash was revoked. */
function imageStatements(db: ForumDb, userId: number, key: string, images: readonly PreparedImage[], nowS: number): { statements: ForumStatement[]; estimate: number } {
  const statements: ForumStatement[] = [];
  let estimate = 0;
  for (const image of images) {
    const id = crypto.randomUUID();
    statements.push(db.prepare(
      "INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) " +
        "SELECT ?, p.id, p.author_id, ?, CASE WHEN NOT EXISTS (SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?) " +
        "THEN 'approved' ELSE 'pending' END, ?, ?, ?, 'upload' FROM posts p WHERE p.author_id = ? AND p.idempotency_key = ?",
    ).bind(id, nowS, image.hash, createAvatarVersion(), image.mime, image.hash, userId, key));
    estimate += ROWS.attachment;
    const dimensions = imageDimensionsStatement(db, image.hash, image);
    if (dimensions) { statements.push(dimensions); estimate += ROWS.dimensions; }
    for (let seq = 0, offset = 0; offset < image.bytes.length; seq += 1, offset += MAX_ATTACHMENT_CHUNK_BYTES) {
      statements.push(db.prepare(
        "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) " +
          "SELECT ?, CASE WHEN status = 'approved' THEN 'approved' ELSE 'pending' END, ?, ? FROM attachments WHERE id = ?",
      ).bind(id, seq, image.bytes.subarray(offset, offset + MAX_ATTACHMENT_CHUNK_BYTES), id));
      estimate += ROWS.chunk;
    }
  }
  return { statements, estimate };
}

// ----------------------------------------------------------- placement

interface Placement {
  readonly root: Ref | null;
  readonly parent: Ref | null;
  readonly depth: 0 | 1 | 2;
  readonly board: string;
  readonly quote: string;
  readonly fromEarlierCall: boolean;
  readonly promoted: boolean;
  readonly flattened: boolean;
  readonly missing: MissingItem | null;
}

function placePost(context: PostContext, post: ImportPost, place: Place | undefined): Placement {
  const topicBoard = place?.board ?? "general";
  const asTopic = (promoted: boolean): Placement => ({
    root: null, parent: null, depth: 0, board: topicBoard, quote: "", fromEarlierCall: false, promoted, flattened: false, missing: null,
  });
  if (post.topicId === null || post.topicId === undefined || post.topicId === post.sourceId) return asTopic(false);
  const topic = context.placed.get(String(post.topicId));
  if (!topic) return asTopic(true);
  const root = topic.root;
  const base = { root, board: topic.board, fromEarlierCall: topic.fromEarlierCall, promoted: false };
  const underRoot = (quote: string, flattened: boolean, missing: MissingItem | null): Placement =>
    ({ ...base, parent: root, depth: 1, quote, flattened, missing });
  if (!post.replyToId || post.replyToId === post.topicId) return underRoot("", false, null);
  const target = context.placed.get(String(post.replyToId));
  if (!target) {
    return underRoot("", false, {
      kind: "other", reason: "reply_target_missing", sourceId: String(post.sourceId), place: place?.name ?? "",
      detail: "answered " + String(post.replyToId).slice(0, 60),
    });
  }
  if (refKey(target.root) !== refKey(root)) return underRoot(quoteLine(target.author, target.body), true, null);
  if (target.depth === 0) return underRoot("", false, null);
  if (target.depth === 1) return { ...base, parent: target.self, depth: 2, quote: "", flattened: false, missing: null };
  return { ...base, parent: target.parent, depth: 2, quote: quoteLine(target.author, target.body), flattened: true, missing: null };
}

// ------------------------------------------------------------- one post

interface BuiltPost {
  readonly statements: ForumStatement[];
  readonly estimate: number;
  readonly bytes: number;
  readonly placed: Placed | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly bump: { readonly root: Ref; readonly at: number } | null;
}

function insertPostStatement(
  context: PostContext, member: Member, key: string, body: string, createdAt: number, lastActivity: number,
  editedAt: number | null, placement: { parent: Ref | null; board: string }, pinnedAt: number | null,
): ForumStatement {
  const { db, jobId } = context.run;
  const parent = placement.parent ? refSql(placement.parent, jobId) : { sql: "NULL", binds: [] };
  return db.prepare(
    "INSERT OR IGNORE INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, edited_at, board, " +
      "pinned_at, idempotency_key) VALUES (?, " + parent.sql + ", ?, 'public', ?, ?, ?, ?, ?, ?)",
  ).bind(member.userId, ...parent.binds, body, createdAt, lastActivity, editedAt, placement.board, pinnedAt, key);
}

const validTime = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : fallback;

async function buildPost(context: PostContext, post: ImportPost): Promise<BuiltPost> {
  const { db, jobId, nowS } = context.run;
  const sourceId = String(post.sourceId);
  const place = context.places.get(String(post.placeId));
  const placeName = place?.name ?? "";
  const member = context.members.get(String(post.authorId));
  const statements: ForumStatement[] = [];
  const counts: Record<string, number> = {};
  const lost = (reason: MissingItem["reason"], detail: string): BuiltPost => ({
    statements: [missingStatement(db, jobId, { kind: "post", reason, sourceId, place: placeName, detail })],
    estimate: ROWS.missing, bytes: 0, placed: null, counts: { missingPosts: 1 }, bump: null,
  });
  if (!member) return lost("unsupported", "author not imported");
  const placement = placePost(context, post, place);
  const images = await prepareImages(context, post, placeName);
  const body = composeBody(post, placement.quote, images.ready.length > 0);
  if (body === null) return lost("empty_message", "");
  const createdAt = validTime(post.createdAt, nowS);
  const key = idempotencyKey(jobId, sourceId);
  const isTopic = placement.root === null;
  const lastActivity = isTopic ? Math.max(createdAt, context.topicLast.get(sourceId) ?? 0) : createdAt;
  const editedAt = post.editedAt ? validTime(post.editedAt, createdAt) : null;
  statements.push(insertPostStatement(context, member, key, body, createdAt, lastActivity, editedAt, placement,
    isTopic && post.pinned ? createdAt : null));
  const root = placement.root ? refSql(placement.root, jobId) : { sql: "p.id", binds: [] };
  statements.push(db.prepare(
    "INSERT OR IGNORE INTO import_posts (job_id, source_id, post_id, root_post_id) " +
      "SELECT ?, ?, p.id, " + root.sql + " FROM posts p WHERE p.author_id = ? AND p.idempotency_key = ?",
  ).bind(jobId, sourceId, ...root.binds, member.userId, key));
  let estimate = ROWS.post + (isTopic ? 0 : ROWS.replyTally) + ROWS.map + (context.searchOn ? ROWS.searchPerPost : 0);
  if (isTopic && place?.tagId) {
    statements.push(db.prepare(
      "INSERT OR IGNORE INTO thread_tags (post_id, tag_id) SELECT post_id, ? FROM import_posts WHERE job_id = ? AND source_id = ?",
    ).bind(place.tagId, jobId, sourceId));
    estimate += ROWS.threadTag;
  }
  const first = imageStatements(db, member.userId, key, images.ready.slice(0, MAX_ATTACHMENT_FILES), nowS);
  statements.push(...first.statements);
  estimate += first.estimate;
  const self: Ref = { source: sourceId };
  const followParent: Ref = placement.depth <= 1 ? self : (placement.parent as Ref);
  for (let at = MAX_ATTACHMENT_FILES, round = 1; at < images.ready.length; at += MAX_ATTACHMENT_FILES, round += 1) {
    const moreKey = key + ":more" + round;
    statements.push(insertPostStatement(context, member, moreKey, MORE_PICTURES_BODY, createdAt, createdAt, null,
      { parent: followParent, board: placement.board }, null));
    const more = imageStatements(db, member.userId, moreKey, images.ready.slice(at, at + MAX_ATTACHMENT_FILES), nowS);
    statements.push(...more.statements);
    estimate += ROWS.post + ROWS.replyTally + more.estimate;
    counts.followUps = (counts.followUps ?? 0) + 1;
  }
  // Old addresses are worked out by rule at visit time (redirects.ts) from
  // import_posts; a topic start also maps its source topic id (one row).
  if (isTopic && post.sourceTopicId !== undefined && post.sourceTopicId !== null && String(post.sourceTopicId) !== "") {
    statements.push(db.prepare(
      "INSERT OR IGNORE INTO import_topics (job_id, source_topic_id, root_post_id) " +
        "SELECT ?, ?, post_id FROM import_posts WHERE job_id = ? AND source_id = ?",
    ).bind(jobId, String(post.sourceTopicId), jobId, sourceId));
    estimate += ROWS.map;
  }
  const missing = placement.missing ? [placement.missing, ...images.missing] : images.missing;
  for (const item of missing) { statements.push(missingStatement(db, jobId, item)); estimate += ROWS.missing; }
  counts.imported = 1;
  counts.images = images.ready.length;
  if (placement.promoted) counts.promotedToTopic = 1;
  if (placement.flattened) counts.quoted = 1;
  return {
    statements, estimate, bytes: images.bytes, counts,
    placed: {
      self, root: placement.root ?? self, parent: placement.parent, depth: placement.depth, board: placement.board,
      author: member.username, body, fromEarlierCall: placement.root ? placement.fromEarlierCall : false,
    },
    bump: placement.root && placement.fromEarlierCall ? { root: placement.root, at: createdAt } : null,
  };
}

// ----------------------------------------------------------- the phase

function topicLastActivity(posts: readonly ImportPost[]): Map<string, number> {
  const last = new Map<string, number>();
  for (const post of posts) {
    const topic = post.topicId === null || post.topicId === undefined ? String(post.sourceId) : String(post.topicId);
    const at = Number(post.createdAt) || 0;
    if (at > (last.get(topic) ?? 0)) last.set(topic, at);
  }
  return last;
}

/** One UPDATE per earlier-call topic that got replies in this batch. */
function bumpStatements(db: ForumDb, jobId: number, bumps: ReadonlyMap<string, { root: Ref; at: number }>): ForumStatement[] {
  return [...bumps.values()].map(({ root, at }) => {
    const target = refSql(root, jobId);
    return db.prepare(
      "UPDATE posts SET last_activity_at = ? WHERE id = " + target.sql + " AND COALESCE(last_activity_at, 0) < ?",
    ).bind(at, ...target.binds, at);
  });
}

/** Search index rows for the posts this batch wrote (SEARCH_DB only). */
async function indexBatch(env: ImportEnv, context: PostContext, sources: readonly string[]): Promise<void> {
  const searchDb = env.SEARCH_DB;
  if (!searchDb || sources.length === 0) return;
  const rows = await lookup<Record<string, unknown>>(context.run.db,
    "SELECT p.id, p.body FROM import_posts ip JOIN posts p ON p.id = ip.post_id " +
      "WHERE ip.job_id = ? AND ip.source_id IN (SELECT value FROM json_each(?))", context.run.jobId, sources);
  const statements = indexInsertStatements(searchDb, rows);
  if (statements.length === 0) return;
  const results = await searchDb.batch(statements);
  const written = rowsWritten(results, rows.length * ROWS.searchPerPost);
  context.run.budget = spend(context.run.budget, written);
  context.run.written += written;
}

function addCounts(total: Record<string, number>, more: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(more)) total[name] = (total[name] ?? 0) + value;
}

/** Writes posts in order, from options.startIndex, until done or today's
 *  budget would run out. Never fires notifications or any post hook. */
export async function writePosts(
  env: ImportEnv, jobId: number, posts: readonly ImportPost[], fetchImage: FetchImage, options: WriteOptions = {},
): Promise<WriteResult> {
  const run = await startRun(env, jobId, options);
  const start = options.startIndex ?? 0;
  const context: PostContext = {
    run, env, fetchImage, placed: new Map(), members: new Map(), places: await loadPlaces(run.db, jobId),
    topicLast: topicLastActivity(posts.slice(start)), searchOn: Boolean(env.SEARCH_DB),
    dbBytes: await databaseBytes(run.db), queuedBytes: 0,
  };
  const batch: Batch = emptyBatch();
  let batchSources: string[] = [];
  let bumps = new Map<string, { root: Ref; at: number }>();
  const counts: Record<string, number> = { imported: 0, alreadyThere: 0, missingPosts: 0 };
  // Before every flush: the topic bumps ride the same batch.
  const sealBatch = (): void => {
    const statements = bumpStatements(run.db, jobId, bumps);
    batch.statements.push(...statements);
    batch.estimate += statements.length * ROWS.rootBump;
  };
  const afterFlush = async (): Promise<void> => {
    await indexBatch(env, context, batchSources);
    batchSources = [];
    bumps = new Map();
    context.dbBytes = await databaseBytes(run.db, run.lastSize);
    context.queuedBytes = 0;
  };
  const flushAll = async (cursor: unknown): Promise<void> => {
    sealBatch();
    await flush(run, batch, cursor);
    await afterFlush();
  };
  for (let index = start; index < posts.length; index += 1) {
    if ((index - start) % WINDOW === 0) await loadWindow(context, posts.slice(index, index + WINDOW));
    const post = posts[index] as ImportPost;
    const sourceId = String(post.sourceId);
    if (context.placed.has(sourceId)) { counts.alreadyThere = (counts.alreadyThere ?? 0) + 1; continue; }
    const cursor = { phase: "posts", nextIndex: index };
    let built: Awaited<ReturnType<typeof buildPost>>;
    try {
      built = await buildPost(context, post);
    } catch (error) {
      await flushAll(cursor);
      throw error;
    }
    // Leave room for this batch's topic bumps (+1 for a new one).
    const reserve = (bumps.size + 1) * ROWS.rootBump;
    const unit = { statements: built.statements, estimate: built.estimate + reserve, bytes: built.bytes };
    const added = await addUnit(run, batch, unit, cursor, { before: sealBatch, after: afterFlush });
    if (!added) {
      await flushAll(cursor);
      return { done: false, nextIndex: index, rowsWritten: run.written, stoppedForBudget: true, counts };
    }
    batch.estimate -= reserve;
    context.queuedBytes += built.bytes;
    if (built.placed) { context.placed.set(sourceId, built.placed); batchSources.push(sourceId); }
    if (built.bump) {
      const key = refKey(built.bump.root);
      const at = Math.max(built.bump.at, bumps.get(key)?.at ?? 0);
      bumps.set(key, { root: built.bump.root, at });
    }
    addCounts(counts, built.counts);
  }
  await flushAll({ phase: "posts", nextIndex: posts.length });
  return { done: true, nextIndex: posts.length, rowsWritten: run.written, stoppedForBudget: false, counts };
}
