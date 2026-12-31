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

// Waking an old thread: the moment somebody writes to a packed post, it
// becomes an ordinary one with the same id, and so does what it hangs under.
// From then on every part of the forum treats it like any other.
//
// A short thread wakes whole. Of a longer one only the post, its parents and
// the replies right under it wake, and read.js lays them over the pack. That
// keeps one like on a 10,000 post thread from costing a day of writes.
//
// This sits in front of all routes instead of in each: ids of packed posts are
// one block of numbers, so any of them in a request that writes is easy to see.
import { openLines, tallyOf } from "../../public/js/shared/thread-pack.js";
import { idsForKey, packKey, readPackedRow } from "../../public/js/shared/packed-rows.js";
import { requireUser } from "../core/auth.js";
import { db, nowSeconds } from "../core/db.js";
import { dropGuestCopiesStatement } from "../core/edge-cache.js";
import { HttpError, rateLimit, readLimitedBody } from "../core/http.js";
import { ROLE_OWNER_DB, isStaffViewer } from "../core/roles.js";
import { NO_PASSWORD } from "../import/writer.js";
import { indexInserts } from "../search-index.js";
import { searchIndexOn } from "../import/budget.js";
import { changeStatements } from "./changes.js";
import { movePicturesStatements } from "./pictures.js";
import { hasOpenParents, packedThread, unseenBy } from "./read.js";
import { bytesFromHex, hasPackedForums, isPackedMemberId, isPackedPostId, packedForums, rowsWith, toCleanStatement } from "./store.js";

const WHOLE_UP_TO = 50;
const REPLIES_ALONG = 50;
const TRIES = 8;
/**
 * How many posts and members wake in a day before threads stop waking whole,
 * and before the rest has to wait: for one member and for everybody together.
 * A post is about 16 written rows.
 */
const MINE = { whole: 200, most: 500 };
const EVERYBODY = { whole: 1500, most: 2500 };
const DAY_SECONDS = 86_400;
const dayOf = (seconds) => Math.floor(seconds / DAY_SECONDS);
const MOST_IDS = 5;
const MAX_BODY_BYTES = 256 * 1024;
const LOCK_REASON = "closed on the old forum";

// ---- members ---------------------------------------------------------------------

/** Old members by id: Map of id to { name, joined, posts, bot }. */
export async function packedMembers(env, ids) {
  const packs = await Promise.all((await rowsWith(env, "packed_members", ids)).map(openLines));
  return new Map(ids.flatMap((id) => {
    const line = packs.map((pack) => pack.line(id)).find(Boolean);
    return line ? [[id, line.value]] : [];
  }));
}

/** The ids an old login or name leads to, newest import first. */
export async function packedMemberIds(env, login) {
  const key = packKey(`@${login.normalize("NFC").trim().toLowerCase()}`);
  const found = [];
  for (const { id: forumId } of await packedForums(env)) {
    const row = await db(env).prepare("SELECT hex(data) AS data FROM packed_names WHERE forum_id = ? AND first_key <= ? ORDER BY first_key DESC LIMIT 1")
      .bind(forumId, key).first();
    if (row) found.push(...idsForKey(await readPackedRow(bytesFromHex(row.data)), key));
  }
  return found;
}

/** The ids of old members who go by exactly this name here. */
async function packedIdsNamed(env, name) {
  const members = await packedMembers(env, await packedMemberIds(env, name));
  return [...members].filter(([, member]) => member.name.toLowerCase() === name.toLowerCase()).map(([id]) => id);
}
export const isPackedMemberName = async (env, name) => (await packedIdsNamed(env, name)).length > 0;

/** The statement that gives these old members an ordinary account nobody can sign in to yet. */
async function memberStatement(env, ids) {
  const wanted = [...await packedMembers(env, ids)].map(([id, { name, joined }]) => [id, name, joined]);
  // Somebody may have taken the name since the import; then the number goes along.
  return db(env).prepare(
    "INSERT OR IGNORE INTO users (id, username, username_key, password_salt, password_hash, role, bio, created_at, account_version, accounts_v2_at) " +
      `SELECT n.id, n.name, lower(n.name), '${NO_PASSWORD}', '${NO_PASSWORD}', 'member', '', n.joined, 2, n.joined FROM (` +
      "SELECT value ->> 0 AS id, value ->> 2 AS joined, CASE WHEN EXISTS (SELECT 1 FROM users t WHERE t.username_key = lower(value ->> 1) AND t.id <> value ->> 0) " +
      "THEN substr(value ->> 1, 1, 12) || '_' || (value ->> 0) ELSE value ->> 1 END AS name FROM json_each(?)) n " +
      "WHERE NOT EXISTS (SELECT 1 FROM packed_erased e WHERE e.member_id = n.id)",
  ).bind(JSON.stringify(wanted));
}

export async function wakeMembers(env, ids) {
  if (ids.length) await (await memberStatement(env, ids)).run();
}

// ---- the daily share ---------------------------------------------------------------

/** What was woken today: { mine, all }. */
async function wokenToday(env, day, memberId) {
  const { mine, all } = await db(env).prepare("SELECT COALESCE(SUM(amount) FILTER (WHERE member_id = ?), 0) AS mine, COALESCE(SUM(amount), 0) AS \"all\" FROM packed_wakes WHERE day = ?")
    .bind(memberId, day).first();
  return { mine: Number(mine), all: Number(all) };
}

const refuseTired = () => {
  throw new HttpError(429, "lots of old threads got woken up today, so this one has to sleep in. try again tomorrow?", { headers: { "Retry-After": "3600" } });
};
const isTired = (today, viewer) => !isStaffViewer(viewer) && (today.mine >= MINE.most || today.all >= EVERYBODY.most);

const countStatements = (env, day, memberId, amount) => [
  db(env).prepare("DELETE FROM packed_wakes WHERE day < ?").bind(day),
  db(env).prepare("INSERT INTO packed_wakes (day, member_id, amount) VALUES (?, ?, ?) ON CONFLICT (day, member_id) DO UPDATE SET amount = amount + excluded.amount")
    .bind(day, memberId, amount),
];

/** Wakes the members somebody wrote about, as part of that somebody's share. */
async function wakeMentioned(env, ids, viewer) {
  if (!ids.length) return;
  const { results } = await db(env).prepare("SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
  const awake = new Set(results.map(({ id }) => Number(id)));
  const asleep = ids.filter((id) => !awake.has(id));
  if (!asleep.length) return;
  const day = dayOf(nowSeconds());
  if (isTired(await wokenToday(env, day, viewer.id), viewer)) refuseTired();
  await db(env).batch([await memberStatement(env, asleep), ...countStatements(env, day, viewer.id, asleep.length)]);
}

// ---- threads ---------------------------------------------------------------------

/** Which posts wake with this one, parents first. */
async function wakingWith(thread, post, canWakeWhole) {
  const rootPart = await thread.partWith(thread.root);
  const canCome = (found) => {
    const coming = new Set();
    return found.filter((candidate) => {
      const { id, parentId } = candidate;
      if (!thread.isPacked(candidate) || !(parentId === null || coming.has(parentId) || thread.live.has(parentId))) return false;
      coming.add(id);
      return true;
    });
  };
  if (canWakeWhole && rootPart.posts.at(-1).id === thread.last && rootPart.posts.length <= WHOLE_UP_TO) {
    return { isWhole: true, posts: canCome(rootPart.posts) };
  }
  const line = [post];
  while (line[0].parentId !== null) line.unshift(await thread.post(line[0].parentId));
  const own = post.parentId === null ? [] : (await thread.partWith(post.id)).posts.filter(({ parentId }) => parentId === post.id).slice(0, REPLIES_ALONG);
  return { isWhole: false, posts: canCome([...line, ...own]) };
}

/** A tally without the replies in another one. */
export const minus = (tally, taken) => tally.flatMap(([level, a, b, n]) => {
  const less = taken.find((row) => row[0] === level && row[1] === a && row[2] === b)?.[3] ?? 0;
  return n > less ? [[level, a, b, n - less]] : [];
});

/** The replies the pack still has once these are out, as left_json. Null when somebody else woke some meanwhile and the card is gone. */
async function leftOver(env, thread, { isWhole, posts }) {
  if (isWhole) return "[]";
  const parents = new Map();
  for (const { parentId } of posts) if (parentId !== null && !parents.has(parentId)) parents.set(parentId, (await thread.post(parentId)).authorId);
  let before = thread.left;
  if (before === null) {
    const [bytes] = await rowsWith(env, "packed_cards", [thread.root]);
    const card = bytes && (await openLines(bytes)).line(thread.root);
    if (!card) return null;
    before = JSON.stringify(card.value.tally);
  }
  return JSON.stringify(minus(JSON.parse(before), tallyOf(posts.filter(({ parentId }) => parentId !== null), thread.root, (id) => parents.get(id))));
}

const POSTS_SQL = "INSERT OR IGNORE INTO posts (id, author_id, parent_id, body, visibility, created_at, last_activity_at, edited_at, board) " +
  "SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, 'public', value ->> 4, value ->> 5, value ->> 6, ? FROM json_each(?) " +
  "WHERE NOT EXISTS (SELECT 1 FROM packed_gone g WHERE g.post_id = value ->> 0) ORDER BY key";

async function wakeStatements(env, thread, waking, now) {
  const database = db(env);
  const { posts, isWhole } = waking;
  const rowsToAdd = posts.map((post) => [
    post.id, post.authorId, post.parentId, post.body, post.createdAt, post.id === thread.root ? thread.active : post.createdAt, post.editedAt,
  ]);
  const hasRoot = posts[0]?.id === thread.root;
  return [
    await memberStatement(env, [...new Set(posts.map(({ authorId }) => authorId))]),
    database.prepare(POSTS_SQL).bind(thread.board, JSON.stringify(rowsToAdd)),
    ...movePicturesStatements(database, posts.map(({ id }) => id)),
    ...(hasRoot && thread.tags.length ? [database.prepare("INSERT OR IGNORE INTO thread_tags (post_id, tag_id) SELECT ?, id FROM forum_tags WHERE id IN (SELECT value FROM json_each(?))")
      .bind(thread.root, JSON.stringify(thread.tags))] : []),
    // In the owner's name: the owner tier is 'admin' in the database.
    ...(hasRoot && thread.isLocked ? [database.prepare(
      "INSERT OR IGNORE INTO thread_locks (post_id, locked_by, reason, locked_at) SELECT ?, u.id, ?, ? FROM users u WHERE u.id = (SELECT id FROM users WHERE role = ? ORDER BY id LIMIT 1)",
    ).bind(thread.root, LOCK_REASON, now, ROLE_OWNER_DB)] : []),
    // left_json is NOT NULL: when somebody else woke part of this thread in the
    // meantime, the whole batch fails and is worked out again.
    database.prepare(
      "INSERT INTO packed_awake (root_id, last_id, is_whole, left_json, posts, woken_at) " +
        "SELECT ?1, ?2, ?3, CASE WHEN (SELECT left_json FROM packed_awake WHERE root_id = ?1) IS ?4 THEN ?5 END, ?6, ?7 WHERE true " +
        "ON CONFLICT (root_id) DO UPDATE SET is_whole = excluded.is_whole, left_json = excluded.left_json, posts = posts + excluded.posts, woken_at = excluded.woken_at, is_clean = 0",
    ).bind(thread.root, thread.last, isWhole ? 1 : 0, thread.left, await leftOver(env, thread, waking), posts.length, now),
    toCleanStatement(env, "threads", posts.map(({ id }) => id)),
    ...await changeStatements(env, posts.map(({ id }) => ({ kind: "post", ref: id, root: thread.root, word: thread.board }))),
  ];
}

/**
 * Makes this packed post an ordinary one, if this member may see it. Answers
 * whether it did. Every other post, and one that is awake already, is left alone.
 */
export async function wakePost(env, id, viewer) {
  for (let round = 1; ; round += 1) {
    const thread = await packedThread(env, id);
    const post = await thread?.post(id);
    if (!post || !thread.isPacked(post)) return false;
    const unseen = await unseenBy(env, viewer);
    if (unseen.has(post.authorId) || !(await hasOpenParents(thread, post, unseen, isStaffViewer(viewer)))) return false;
    const now = nowSeconds();
    const today = await wokenToday(env, dayOf(now), viewer.id);
    if (isTired(today, viewer)) refuseTired();
    const waking = await wakingWith(thread, post, today.mine < MINE.whole && today.all < EVERYBODY.whole);
    try {
      await db(env).batch([...await wakeStatements(env, thread, waking, now), ...countStatements(env, dayOf(now), viewer.id, waking.posts.length)]);
    } catch (error) {
      if (round < TRIES && /NOT NULL constraint failed: packed_awake/i.test(String(error?.message))) continue;
      throw error;
    }
    if (await searchIndexOn(env)) await env.SEARCH_DB.batch(indexInserts(env.SEARCH_DB, waking.posts));
    return true;
  }
}

/** Before a write that names its post somewhere wakeForWrite doesn't look, such as a tool of /mcp. */
export async function wakeFirst(request, env, id, member) {
  if (!(await isPackedPostId(env, id))) return;
  await rateLimit(request, env, "wake", `user:${member.id}`);
  await wakePost(env, id, member);
}

// ---- in front of the routes --------------------------------------------------------

const DIGITS = /^\d{1,15}$/;
const NAME = /^[A-Za-z0-9_]{3,24}$/;
const NAMED = /user|member|target|name|who/i;
const POSTED = /post|repl|thread|topic|parent/i;
const EITHER = /target/i;

/**
 * Every number and name in a request that may stand for a post or a member. A
 * post and a member can have the same number, so where it stands decides; only
 * a place that says neither, such as "ids" or "target", counts as both.
 */
function mentionsIn(url, body) {
  const postIds = new Set();
  const memberIds = new Set();
  const names = new Set();
  const number = (value, key) => {
    if (POSTED.test(key) || EITHER.test(key) || !NAMED.test(key)) postIds.add(value);
    if (NAMED.test(key) || !POSTED.test(key)) memberIds.add(value);
  };
  const take = (value, key) => {
    if (Array.isArray(value)) value.slice(0, 100).forEach((item) => take(item, key));
    else if (Number.isSafeInteger(value)) number(value, key);
    else if (typeof value === "string" && value.length < 2000 && value.split(",").every((part) => DIGITS.test(part.trim()))) value.split(",").forEach((part) => number(Number(part), key));
    else if (typeof value === "string" && NAMED.test(key) && NAME.test(value.trim().replace(/^@/, ""))) names.add(value.trim().replace(/^@/, ""));
  };
  const segments = url.pathname.split("/").slice(2);
  segments.forEach((segment, index) => take(segment, segments[index - 1] ?? ""));
  for (const [key, value] of url.searchParams) take(value, key);
  for (const [key, value] of Object.entries(body ?? {})) take(value, key);
  return { postIds: [...postIds], memberIds: [...memberIds], names: [...names] };
}

async function jsonBody(request) {
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") ?? "") || Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return null;
  try {
    const body = JSON.parse(new TextDecoder().decode(await readLimitedBody(request.clone(), MAX_BODY_BYTES)));
    return typeof body === "object" ? body : null;
  } catch {
    return null; // too long or not JSON: the route says what is wrong with it
  }
}

const wanted = async (candidates, isOurs) => {
  const found = [];
  for (const candidate of candidates) if (found.length < MOST_IDS && await isOurs(candidate)) found.push(candidate);
  return found;
};

/** Before a route that writes: wakes the packed posts and members the request is about. */
export async function wakeForWrite(request, env, url) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method) || url.pathname.startsWith("/api/admin/import/") || !(await hasPackedForums(env))) return;
  const { postIds, memberIds, names } = mentionsIn(url, await jsonBody(request));
  const posts = await wanted(postIds, (id) => isPackedPostId(env, id));
  const members = await wanted(memberIds, (id) => isPackedMemberId(env, id));
  if (!posts.length && !members.length && !names.length) return;
  // Whoever may not write at all wakes nothing. The route tells them why.
  const session = await requireUser(request, env).catch((error) => { if (error instanceof HttpError) return null; throw error; });
  if (!session) return;
  await rateLimit(request, env, "wake", `user:${session.user.id}`);
  for (const id of posts) await wakePost(env, id, session.user);
  for (const name of names.slice(0, MOST_IDS)) members.push(...await packedIdsNamed(env, name));
  await wakeMentioned(env, [...new Set(members)], session.user);
}

/** Pins the topics that were pinned on the old forum, when the owner opens an import. */
export async function wakePinned(env, ids, owner) {
  if (!ids.length) return;
  for (const id of ids) await wakePost(env, id, owner);
  const database = db(env);
  const asked = JSON.stringify(ids);
  const { results } = await database.prepare("SELECT id, board FROM posts WHERE pinned_at IS NULL AND id IN (SELECT value FROM json_each(?))").bind(asked).all();
  await database.batch([
    database.prepare("UPDATE posts SET pinned_at = created_at WHERE pinned_at IS NULL AND id IN (SELECT value FROM json_each(?))").bind(asked),
    dropGuestCopiesStatement(database),
    ...await changeStatements(env, results.map(({ id, board }) => ({ kind: "post", ref: Number(id), root: Number(id), word: board })), { bumps: true }),
  ]);
}
