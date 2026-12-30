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

// Puts old posts in, with their pictures, tags and old topic names.
//
// They must come in order: a topic's first post before its replies, and a
// reply after what it answers. The forum has three levels (topic, reply,
// reply to a reply), so:
// - a reply to a topic, or to a reply, hangs right under it;
// - a reply to something on the third level hangs beside it, with a line
//   quoting it ("> @name: ...");
// - a reply to a post in another topic stays in its own topic, quoting it;
// - a reply to something that never came hangs under its topic, and is listed;
// - a reply whose topic never came becomes a topic.
//
// Each post goes in one all-or-nothing batch with everything that belongs to
// it. Its idempotency_key ('imp:<job>:<source id>') makes a second run
// harmless. A topic goes in with its last activity already right; only a
// topic from an earlier call is bumped, once per batch.
//
// A post: { sourceId, placeId, authorId, createdAt, editedAt, body, topicId,
// replyToId, pinned, locked, reactions: [{ emoji, count }], images: [{ sourceId, url,
// filename, size, contentType }], sourceTopicId, sourceTopicAliases }.
import { isTakenDownHash } from "../attachments.js";
import { sha256Hex } from "../core/crypto.js";
import { rows } from "../core/db.js";
import { scanUpload } from "../core/image-scan.js";
import { createAvatarVersion, imageChunks, imageDimensionsStatement, inspectImageUpload, sniffImageMime } from "../core/images.js";
import { ROLE_OWNER_DB } from "../core/roles.js";
import { maskSpoilers } from "../core/spoilers.js";
import { indexInserts } from "../search-index.js";
import { ROWS, Run, databaseBytes, lookup, rowsWritten, searchIndexOn, writeAll } from "./budget.js";
import { DETAIL_MAX, missingStatement } from "./writer.js";

const MAX_PICTURES = 3;
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
const QUOTE_CHARS = 120;
/** Posts whose authors and answers are looked up in one go. */
const WINDOW = 200;
/** Only staff see it, next to who locked a topic. */
const LOCK_REASON = "closed on the old forum";

// ---- text ----

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/** "> @name: the start of it". Spoilers are masked before the cut, so a quote never shows one. */
function quoteLine({ author, body }) {
  const text = oneLine(maskSpoilers(body));
  return `> @${oneLine(author)}: ${text.length > QUOTE_CHARS ? text.slice(0, QUOTE_CHARS) + "…" : text}\n`;
}

/** "*reactions: 👍 12 · 🎉 3*", or "" without any. */
export function reactionsLine(reactions) {
  const parts = (reactions ?? [])
    .filter((reaction) => typeof reaction?.emoji === "string" && reaction.emoji.trim() && reaction.count > 0)
    .map(({ emoji, count }) => `${emoji.trim().replace(/\*/g, "")} ${Math.floor(count)}`);
  return parts.length ? `*reactions: ${parts.join(" · ")}*` : "";
}

/**
 * The finished text, or null when there is nothing to show. A zero character
 * shows nothing, and SQLite takes a text that starts with one for empty.
 */
function composeBody(post, quote, hasPictures) {
  const reactions = reactionsLine(post.reactions);
  const written = String(post.body ?? "").replaceAll("\0", "");
  const main = written.trim() ? written : hasPictures ? "*(picture)*" : "";
  const text = quote + main + (reactions ? "\n\n" + reactions : "");
  return text.trim() ? text : null;
}

// ---- where things are ----

// A post is pointed at by its forum id (from an earlier call) or by its source
// id (it is still going in, so SQL finds it through import_posts).
const sameRef = (a, b) => a.id === b.id && a.source === b.source;
const refSql = (ref, jobId) => (ref.id !== undefined ? { sql: "?", binds: [ref.id] }
  : { sql: "(SELECT post_id FROM import_posts WHERE job_id = ? AND source_id = ?)", binds: [jobId, ref.source] });

async function loadPlaces(run) {
  const found = await rows(run.db.prepare("SELECT source_id, name, board, tag_id FROM import_places WHERE job_id = ? LIMIT 5000").bind(run.jobId));
  return new Map(found.map((row) => [row.source_id, { name: row.name, board: row.board, tagId: row.tag_id }]));
}

/** Looks up the authors of these posts, and the posts among them and their answers that are already in. */
async function loadWindow(context, posts) {
  const { run, members, placed } = context;
  const authors = posts.map((post) => String(post.authorId)).filter((id) => !members.has(id));
  for (const row of await lookup(run.db,
    "SELECT m.source_id, m.user_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.job_id = ? AND m.source_id IN (SELECT value FROM json_each(?))", run.jobId, authors)) {
    members.set(row.source_id, { userId: Number(row.user_id), username: row.username });
  }
  const wanted = posts.flatMap((post) => [post.sourceId, post.topicId, post.replyToId]).filter((id) => id && !placed.has(id));
  for (const row of await lookup(run.db,
    "SELECT ip.source_id, ip.post_id, ip.root_post_id, p.parent_id, p.board, p.body, u.username " +
      "FROM import_posts ip JOIN posts p ON p.id = ip.post_id JOIN users u ON u.id = p.author_id " +
      "WHERE ip.job_id = ? AND ip.source_id IN (SELECT value FROM json_each(?))", run.jobId, wanted)) {
    const isTopic = row.parent_id === null;
    placed.set(row.source_id, {
      self: { id: row.post_id }, root: { id: row.root_post_id }, parent: isTopic ? null : { id: row.parent_id },
      depth: isTopic ? 0 : row.parent_id === row.root_post_id ? 1 : 2,
      board: row.board, author: row.username, body: row.body, isEarlier: true,
    });
  }
}

/** Where a post goes: { root, parent, depth, board, quote, isEarlier, isPromoted, missing }. A topic has no root. */
function placementOf(context, post) {
  const place = context.places.get(String(post.placeId));
  const isTopic = post.topicId === null || post.topicId === undefined || post.topicId === post.sourceId;
  const topic = isTopic ? undefined : context.placed.get(String(post.topicId));
  if (!topic) {
    return { root: null, parent: null, depth: 0, board: place?.board ?? "general", quote: "", isEarlier: false, isPromoted: !isTopic, missing: null };
  }
  const underTopic = {
    root: topic.root, parent: topic.root, depth: 1, board: topic.board, quote: "", isEarlier: topic.isEarlier, isPromoted: false, missing: null,
  };
  if (!post.replyToId || post.replyToId === post.topicId) return underTopic;
  const target = context.placed.get(String(post.replyToId));
  if (!target) {
    return { ...underTopic, missing: {
      kind: "other", reason: "reply_target_missing", sourceId: post.sourceId, place: place?.name, detail: "answered " + String(post.replyToId).slice(0, 60),
    } };
  }
  if (!sameRef(target.root, topic.root)) return { ...underTopic, quote: quoteLine(target) };
  if (target.depth === 0) return underTopic;
  if (target.depth === 1) return { ...underTopic, parent: target.self, depth: 2 };
  return { ...underTopic, parent: target.parent, depth: 2, quote: quoteLine(target) };
}

// ---- pictures ----

const fetchOrNull = async (fetchImage, url) => {
  const bytes = await fetchImage(url).catch(() => null);
  return bytes instanceof Uint8Array ? bytes : null;
};

/** One picture, ready to store, or { missing: [kind, reason, note] }, or { isWaiting } while the picture scanner is down. */
async function readPicture(context, picture, waitingBytes) {
  const missing = (kind, reason, note = "") => ({ missing: [kind, reason, note] });
  if (Number(picture.size) > MAX_PICTURE_BYTES) return missing("image", "image_too_big");
  if (picture.contentType && !/^image\//i.test(picture.contentType)) return missing("file", "file_not_image");
  const raw = await fetchOrNull(context.fetchImage, picture.url);
  if (!raw) return missing("image", "image_fetch_failed");
  if (raw.length > MAX_PICTURE_BYTES) return missing("image", "image_too_big");
  if (!sniffImageMime(raw)) return missing("file", "file_not_image");
  const clean = await inspectImageUpload(raw);
  if (!clean) return missing("file", "file_not_image", "couldn't read it");
  const hash = await sha256Hex(clean.bytes);
  if (await isTakenDownHash(context.run.env, hash)) return missing("image", "unsupported", "removed under a takedown");
  const verdict = await scanUpload(context.run.env, clean, hash, { source: "import", ref: String(picture.sourceId ?? "") });
  if (verdict === "down") return { isWaiting: true };
  if (verdict !== "clear") return missing("image", "unsupported", "didn't pass the picture check");
  const { dbBytes, run } = context;
  if (dbBytes !== null && dbBytes + run.batch.bytes + waitingBytes + clean.bytes.length > run.budget.maxBytes) return missing("image", "over_size_budget");
  return { ...clean, hash };
}

async function readPictures(context, post, place) {
  const ready = [];
  const missing = [];
  let bytes = 0;
  for (const picture of post.images ?? []) {
    const result = await readPicture(context, picture, bytes);
    if (result.isWaiting) return { isWaiting: true };
    if (result.missing) {
      const [kind, reason, note] = result.missing;
      const detail = String(picture.filename ?? "").slice(0, DETAIL_MAX - 40) + (note ? ` (${note})` : "");
      missing.push({ kind, reason, sourceId: picture.sourceId || post.sourceId, place, detail: detail.trim() });
    } else {
      ready.push(result);
      bytes += result.bytes.length;
    }
  }
  return { ready, missing, bytes };
}

/** One picture on the post with this key. It is approved (the owner brought it), unless its bytes were taken down. */
function pictureUnit(run, userId, key, picture) {
  const id = crypto.randomUUID();
  const dimensions = imageDimensionsStatement(run.db, picture.hash, picture);
  const chunks = imageChunks(picture.bytes).map((bytes, seq) => run.db.prepare(
    "INSERT INTO attachment_chunks (attachment_id, kind, seq, data) SELECT id, status, ?, ? FROM attachments WHERE id = ?",
  ).bind(seq, bytes, id));
  return {
    statements: [
      run.db.prepare(
        "INSERT INTO attachments (id, post_id, created_by, created_at, status, version, mime, hash, source_kind) " +
          "SELECT ?, p.id, p.author_id, ?, CASE WHEN EXISTS (SELECT 1 FROM revoked_attachment_hashes WHERE hash = ?) THEN 'pending' ELSE 'approved' END, " +
          "?, ?, ?, 'upload' FROM posts p WHERE p.author_id = ? AND p.idempotency_key = ?",
      ).bind(id, run.now, picture.hash, createAvatarVersion(), picture.mime, picture.hash, userId, key),
      ...(dimensions ? [dimensions] : []),
      ...chunks,
    ],
    estimate: ROWS.attachment + (dimensions ? ROWS.dimensions : 0) + chunks.length * ROWS.chunk,
  };
}

// ---- one post ----

// 0 stays: an old forum with a broken clock said 1970 too, and "now" would put
// an ancient topic on top of the feed.
const timeOr = (value, fallback) => (Number.isSafeInteger(value) && value >= 0 ? value : fallback);

function insertPost(run, { userId, key, body, parent, board, createdAt, lastActivityAt = createdAt, editedAt = null, pinnedAt = null }) {
  const under = parent ? refSql(parent, run.jobId) : { sql: "NULL", binds: [] };
  return run.db.prepare(
    "INSERT OR IGNORE INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, edited_at, board, pinned_at, idempotency_key) " +
      `VALUES (?, ${under.sql}, ?, 'public', ?, ?, ?, ?, ?, ?)`,
  ).bind(userId, ...under.binds, body, createdAt, lastActivityAt, editedAt, board, pinnedAt, key);
}

function mapPost(run, { userId, key, sourceId, root }) {
  const top = root ? refSql(root, run.jobId) : { sql: "p.id", binds: [] };
  return run.db.prepare(
    `INSERT OR IGNORE INTO import_posts (job_id, source_id, post_id, root_post_id) SELECT ?, ?, p.id, ${top.sql} ` +
      "FROM posts p WHERE p.author_id = ? AND p.idempotency_key = ?",
  ).bind(run.jobId, sourceId, ...top.binds, userId, key);
}

/** Its tag, its lock, and the names old links had for it (old-links.js). */
function topicUnits(run, post, tagId) {
  const { jobId } = run;
  const sourceId = String(post.sourceId);
  const tag = tagId ? [{
    statements: [run.db.prepare(
      "INSERT OR IGNORE INTO thread_tags (post_id, tag_id) SELECT post_id, ? FROM import_posts WHERE job_id = ? AND source_id = ?",
    ).bind(tagId, jobId, sourceId)],
    estimate: ROWS.threadTag,
  }] : [];
  // In the owner's name: the owner tier is 'admin' in the database.
  const lock = post.locked ? [{
    statements: [run.db.prepare(
      "INSERT OR IGNORE INTO thread_locks (post_id, locked_by, reason, locked_at) SELECT ip.post_id, u.id, ?, ? FROM import_posts ip " +
        "JOIN users u ON u.id = (SELECT id FROM users WHERE role = ? ORDER BY id LIMIT 1) WHERE ip.job_id = ? AND ip.source_id = ?",
    ).bind(LOCK_REASON, run.now, ROLE_OWNER_DB, jobId, sourceId)],
    estimate: ROWS.lock,
  }] : [];
  const names = [post.sourceTopicId, ...(post.sourceTopicAliases ?? [])].map((name) => String(name ?? "")).filter(Boolean);
  return [...tag, ...lock, ...[...new Set(names)].map((name) => ({
    statements: [run.db.prepare(
      "INSERT OR IGNORE INTO import_topics (job_id, source_topic_id, root_post_id) SELECT ?, ?, post_id FROM import_posts WHERE job_id = ? AND source_id = ?",
    ).bind(jobId, name, jobId, sourceId)],
    estimate: ROWS.map,
  }))];
}

/** Pictures past the third go in replies by the same author, three each. */
function pictureUnits(run, main, pictures, followUpParent) {
  const units = [];
  for (let at = 0; at < pictures.length; at += MAX_PICTURES) {
    const round = at / MAX_PICTURES;
    const key = round ? `${main.key}:more${round}` : main.key;
    if (round) {
      const { userId, board, createdAt } = main;
      units.push({
        statements: [insertPost(run, { userId, key, body: "*(more pictures)*", parent: followUpParent, board, createdAt })], estimate: ROWS.post + ROWS.replyTally,
      });
    }
    units.push(...pictures.slice(at, at + MAX_PICTURES).map((picture) => pictureUnit(run, main.userId, key, picture)));
  }
  return units;
}

const joinUnits = (units) => ({ statements: units.flatMap((unit) => unit.statements), estimate: units.reduce((sum, unit) => sum + unit.estimate, 0) });

async function buildPost(context, post) {
  const { run, members, places, topicLast } = context;
  const sourceId = String(post.sourceId);
  const place = places.get(String(post.placeId));
  const missingUnit = (item) => ({ statements: [missingStatement(run.db, run.jobId, item)], estimate: ROWS.missing });
  const lost = (reason, detail) => ({ ...missingUnit({ kind: "post", reason, sourceId, place: place?.name, detail }), counts: { missingPosts: 1 } });
  const member = members.get(String(post.authorId));
  if (!member) return lost("unsupported", "author not imported");

  const placement = placementOf(context, post);
  const pictures = await readPictures(context, post, place?.name);
  if (pictures.isWaiting) return { isWaiting: true };
  const body = composeBody(post, placement.quote, pictures.ready.length > 0);
  if (body === null) return lost("empty_message", "");

  const { root, parent, depth, board, isEarlier } = placement;
  const isTopic = !root;
  const createdAt = timeOr(post.createdAt, run.now);
  const main = {
    userId: member.userId, key: `imp:${run.jobId}:${sourceId}`, body, parent, board, createdAt,
    lastActivityAt: isTopic ? Math.max(createdAt, topicLast.get(sourceId) ?? 0) : createdAt,
    editedAt: post.editedAt ? timeOr(post.editedAt, createdAt) : null,
    pinnedAt: isTopic && post.pinned ? createdAt : null,
  };
  const self = { source: sourceId };
  const units = [
    {
      statements: [insertPost(run, main), mapPost(run, { ...main, sourceId, root })],
      estimate: ROWS.post + ROWS.map + (isTopic ? 0 : ROWS.replyTally) + (context.isSearchOn ? ROWS.searchPerPost : 0),
    },
    ...(isTopic ? topicUnits(run, post, place?.tagId) : []),
    ...pictureUnits(run, main, pictures.ready, depth <= 1 ? self : parent),
    ...[placement.missing, ...pictures.missing].filter(Boolean).map(missingUnit),
  ];
  return {
    ...joinUnits(units), bytes: pictures.bytes, sourceId,
    placed: { self, root: root ?? self, parent, depth, board, author: member.username, body, isEarlier },
    bump: root && isEarlier ? { root, at: createdAt } : null,
    counts: {
      imported: 1, images: pictures.ready.length, followUps: Math.max(0, Math.ceil(pictures.ready.length / MAX_PICTURES) - 1),
      promotedToTopic: placement.isPromoted ? 1 : 0, quoted: placement.quote ? 1 : 0,
    },
  };
}

// ---- all of them ----

function newestPerTopic(posts) {
  const last = new Map();
  for (const post of posts) {
    const topic = String(post.topicId ?? post.sourceId);
    last.set(topic, Math.max(Number(post.createdAt) || 0, last.get(topic) ?? 0));
  }
  return last;
}

/** Puts the posts a batch wrote in the search index. That is another database, so another batch. */
async function indexPosts(run, sourceIds, cursor) {
  const posts = await lookup(run.db,
    "SELECT p.id, p.body FROM import_posts ip JOIN posts p ON p.id = ip.post_id WHERE ip.job_id = ? AND ip.source_id IN (SELECT value FROM json_each(?))",
    run.jobId, sourceIds);
  if (posts.length) await run.charge(rowsWritten(await run.env.SEARCH_DB.batch(indexInserts(run.env.SEARCH_DB, posts)), posts.length * ROWS.searchPerPost), cursor);
}

/** Writes posts in order until they are all in or today's rows run out. `fetchImage(url)` answers bytes or null. */
export async function writePosts(env, jobId, posts, fetchImage, { startIndex = 0, nowMs } = {}) {
  const run = await Run.start(env, jobId, nowMs);
  const context = {
    run, fetchImage, placed: new Map(), members: new Map(), places: await loadPlaces(run),
    topicLast: newestPerTopic(posts.slice(startIndex)), isSearchOn: await searchIndexOn(env), dbBytes: await databaseBytes(run.db),
  };
  const counts = { imported: 0, alreadyThere: 0, missingPosts: 0, images: 0, followUps: 0, promotedToTopic: 0, quoted: 0 };
  let batchSources = [];
  const bumps = new Map();

  run.beforeFlush = () => {
    for (const { root, at } of bumps.values()) {
      const target = refSql(root, jobId);
      run.queue({
        statements: [run.db.prepare(`UPDATE posts SET last_activity_at = ? WHERE id = ${target.sql} AND COALESCE(last_activity_at, 0) < ?`)
          .bind(at, ...target.binds, at)],
        estimate: ROWS.rootBump,
      });
    }
    bumps.clear();
  };
  run.afterFlush = async (cursor) => {
    const written = batchSources;
    batchSources = [];
    if (context.isSearchOn && written.length) await indexPosts(run, written, cursor);
    context.dbBytes = await databaseBytes(run.db, run.lastSize);
  };

  async function unitFor(post, index) {
    if ((index - startIndex) % WINDOW === 0) await loadWindow(context, posts.slice(index, index + WINDOW));
    if (context.placed.has(String(post.sourceId))) {
      counts.alreadyThere += 1;
      return null;
    }
    // Room for the bumps this batch ends with, and one more.
    return { ...await buildPost(context, post), reserve: (bumps.size + 1) * ROWS.rootBump };
  }

  function added(unit) {
    for (const [name, count] of Object.entries(unit.counts)) counts[name] += count;
    if (!unit.placed) return;
    context.placed.set(unit.sourceId, unit.placed);
    batchSources.push(unit.sourceId);
    if (!unit.bump) return;
    const { root, at } = unit.bump;
    bumps.set(root.id, { root, at: Math.max(at, bumps.get(root.id)?.at ?? 0) });
  }

  return { ...await writeAll(run, "posts", posts, startIndex, unitFor, added), counts };
}
