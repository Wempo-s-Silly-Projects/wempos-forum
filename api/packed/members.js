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

// Members of a packed forum as people, without waking them: finding one by
// name, the links that let them in (api/import/claim.js), and which names are
// taken. "Asleep" is a member with a line in a pack and no row in users.
import { packKey, readPackedRow } from "../../public/js/shared/packed-rows.js";
import { blockPairSql } from "../core/blocks.js";
import { db, nowSeconds, rows } from "../core/db.js";
import { hiddenProfileSql } from "../core/post-flags.js";
import { isStaffViewer } from "../core/roles.js";
import { ACTIVE_BAN_SQL } from "../core/visibility.js";
import { NO_PASSWORD } from "../import/writer.js";
import { takeOver } from "./sign-in.js";
import { bytesFromHex, hasPackedForums, isPackedMemberId } from "./store.js";
import { packedCardsOf, withErased } from "./lists.js";
import { packedMemberIds, packedMembers } from "./wake.js";

const NAME = /^[A-Za-z0-9_]{3,24}$/;
const MEMBER_ID = /^[1-9]\d{0,14}$/;
/** Of many people with one login only the first few are looked at: each may be in a pack of its own. */
const MAX_SAME_NAME = 10;
const MAX_FOUND = 5;
const MAX_CANDIDATES = 200;
/** Over all forums: the row that would hold the name comes first for each. */
const NAME_ROWS_PER_SEARCH = 4;
/** Rows of 4,000 names one question may open. Each takes about 0.7 ms (measured in Node, 2026-12-31). */
const NAME_ROWS_PER_QUESTION = 8;
const AFTER_ANY_KEY = "\x7f"; // sorts behind every letter a key can have

const OPEN_FORUMS = "(SELECT id FROM packed_forums WHERE status = 'open')";
const nameKey = (name) => packKey(`@${name.normalize("NFC").toLowerCase()}`);

/** Those of these members nobody ever signed in as, in the same order: [{ id, username }]. username is null while asleep. */
async function unclaimedOf(env, ids) {
  if (!ids.length) return [];
  const found = await rows(db(env).prepare(
    "SELECT value AS id, u.username FROM json_each(?) LEFT JOIN users u ON u.id = value " +
      `WHERE (u.id IS NULL OR (u.role = 'member' AND u.password_hash = '${NO_PASSWORD}')) ` +
      "AND NOT EXISTS (SELECT 1 FROM packed_erased e WHERE e.member_id = value) ORDER BY key",
  ).bind(JSON.stringify(ids)));
  return found.map(({ id, username }) => ({ id: Number(id), username: username ?? null }));
}

// ---- profiles --------------------------------------------------------------------

/** The asleep ones of these: [{ id, name, joined, posts }]. */
async function asleepOf(env, ids) {
  const asleep = (await unclaimedOf(env, ids)).filter(({ username }) => username === null).map(({ id }) => id);
  return [...await packedMembers(env, asleep)].map(([id, { name, joined, posts }]) => ({ id, name, joined, posts }));
}

/** The asleep member who goes by this name here, or null. */
export async function asleepByName(env, name) {
  if (!NAME.test(name) || !(await hasPackedForums(env))) return null;
  const ids = [...new Set(await packedMemberIds(env, name))].slice(0, MAX_SAME_NAME);
  return (await asleepOf(env, ids)).find((member) => member.name.toLowerCase() === name.toLowerCase()) ?? null;
}

export const asleepById = async (env, id) => ((await isPackedMemberId(env, id)) ? (await asleepOf(env, [id]))[0] ?? null : null);

/**
 * The newest threads this old member started that are still packed, as cards,
 * newest first. Their line has only the last ten, so there are never more.
 * `hidden` are members whose posts don't show.
 */
export async function packedThreadsBy(env, memberId, limit, hidden) {
  if (!(await isPackedMemberId(env, memberId)) || (await withErased(env, hidden)).has(memberId)) return [];
  const { topics = [] } = (await packedMembers(env, [memberId])).get(memberId) ?? {};
  const cards = [];
  // Each card may be in a pack of its own, so no more than needed.
  for (let at = 0; at < topics.length && cards.length < limit; at += limit) cards.push(...(await packedCardsOf(env, topics.slice(at, at + limit))).values());
  return cards.slice(0, limit);
}

/**
 * For old links (links.js): the name of the first of these members whose
 * profile this viewer may open, or null. The same rules as readGatedMember,
 * and always two trips to the database.
 */
export async function firstOpenProfile(env, ids, viewer) {
  const viewerId = Number(viewer?.id ?? 0);
  const found = await rows(db(env).prepare(
    `SELECT m.value AS id, u.username, ${ACTIVE_BAN_SQL("m.value")} AS banned, ${hiddenProfileSql("m.value")} AS hidden, ${blockPairSql("?2", "m.value")} AS blocked, ` +
      "EXISTS (SELECT 1 FROM packed_erased e WHERE e.member_id = m.value) AS erased FROM json_each(?1) m LEFT JOIN users u ON u.id = m.value ORDER BY m.key",
  ).bind(JSON.stringify(ids), viewerId));
  const asleep = await packedMembers(env, ids);
  const open = found.find(({ id, username, banned, hidden, blocked, erased }) => !erased && (username || asleep.has(Number(id))) &&
    (isStaffViewer(viewer) || Number(id) === viewerId || !(banned || hidden || blocked)));
  return open ? open.username ?? asleep.get(Number(open.id)).name : null;
}

// ---- links -----------------------------------------------------------------------

/** Old members a link can be made for, by how a name of theirs starts: [{ id, username }]. */
export async function findUnclaimed(env, typed) {
  if (!typed || !(await hasPackedForums(env))) return [];
  const key = nameKey(typed);
  // The plus keeps SQLite from building an index, data and all, for this one question.
  // Of each forum the row that would hold the name, then the ones after it.
  const found = await rows(db(env).prepare(
    "SELECT hex(n.data) AS data FROM packed_forums f CROSS JOIN packed_names n ON +n.forum_id = f.id WHERE f.status = 'open' AND n.first_key < ?2 " +
      "AND n.first_key >= COALESCE((SELECT m.first_key FROM packed_names m WHERE m.forum_id = f.id AND m.first_key <= ?1 ORDER BY m.first_key DESC LIMIT 1), ?1) " +
      `ORDER BY n.first_key LIMIT ${NAME_ROWS_PER_SEARCH}`,
  ).bind(key, key + AFTER_ANY_KEY));
  const packs = await Promise.all(found.map(({ data }) => readPackedRow(bytesFromHex(data))));
  const matches = packs.flatMap(({ k, v }) => k.flatMap((name, index) => (String(name).startsWith(key) ? [[name, v[index]]] : [])))
    .sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  const ids = [...new Set(matches.map(([, id]) => id))].slice(0, MAX_CANDIDATES);
  return claimable(env, (await unclaimedOf(env, ids)).slice(0, MAX_FOUND));
}

/** Without bots, and with the name each has or would get. */
async function claimable(env, people) {
  const members = await packedMembers(env, people.map(({ id }) => id));
  return people.flatMap(({ id, username }) => {
    const member = members.get(id);
    return member && !member.bot ? [{ id, username: username ?? member.name }] : [];
  });
}

/** The id in a link's or a request's `sourceId`, if a link may let this member in. Otherwise null. */
async function claimableId(env, text) {
  const id = MEMBER_ID.test(text) ? Number(text) : 0;
  return (await isPackedMemberId(env, id)) && (await claimable(env, await unclaimedOf(env, [id]))).length ? id : null;
}

/** Keeps the hash of a new link. Answers whether this member may have one. */
export async function savePackedLink(env, { sourceId, codeHash, expiresAt }) {
  const id = await claimableId(env, sourceId);
  if (id === null) return false;
  await db(env).batch([
    db(env).prepare("DELETE FROM packed_claims WHERE expires_at <= ?").bind(nowSeconds()),
    db(env).prepare("INSERT OR REPLACE INTO packed_claims (member_id, code_hash, expires_at) VALUES (?, ?, ?)").bind(id, codeHash, expiresAt),
  ]);
  return true;
}

/** The member a link lets in, or null when it's no good. */
export async function packedClaimant(env, { sourceId, codeHash }) {
  const id = await claimableId(env, sourceId);
  return id !== null && await db(env).prepare("SELECT 1 FROM packed_claims WHERE member_id = ? AND code_hash = ?").bind(id, codeHash).first() ? id : null;
}

/** Gives them their account with this password. Null when somebody was faster. */
export async function claimPacked(env, id, password) {
  const user = await takeOver(env, id, password);
  if (user) await db(env).prepare("DELETE FROM packed_claims WHERE member_id = ?").bind(id).run();
  return user;
}

// ---- names -----------------------------------------------------------------------

/** In a sorted list of { key }, the last one at or before this key. */
function rowAt(list, key) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (list[middle].key <= key) low = middle + 1;
    else high = middle;
  }
  return list[low - 1];
}

/**
 * Which of these names an old forum that is open here already uses:
 * { taken, unchecked }, sets of lowercase names. A name somebody signed in with
 * over there counts too, or it would lead to two people. On a big forum the
 * names may be in more rows than one request can open; the rest is `unchecked`.
 */
export async function namesInPacks(env, names) {
  const wanted = new Map(names.map((name) => [nameKey(name), name.toLowerCase()]));
  const index = wanted.size ? await rows(db(env).prepare(`SELECT forum_id, first_key FROM packed_names WHERE forum_id IN ${OPEN_FORUMS} ORDER BY first_key`)) : [];
  const forums = [...Map.groupBy(index, ({ forum_id: id }) => id).values()].map((list) => list.map((row) => ({ key: row.first_key, forum: Number(row.forum_id) })));
  const opened = new Set();
  const unchecked = new Set();
  // In order, so names that share a row are together.
  for (const key of [...wanted.keys()].sort()) {
    const needed = forums.map((list) => rowAt(list, key)).filter((row) => row && !opened.has(row));
    if (opened.size && opened.size + needed.length > NAME_ROWS_PER_QUESTION) unchecked.add(wanted.get(key));
    else needed.forEach((row) => opened.add(row));
  }
  const found = opened.size ? await rows(db(env).prepare(
    "SELECT hex(n.data) AS data FROM json_each(?) j CROSS JOIN packed_names n ON n.first_key = j.value ->> 'key' AND n.forum_id = j.value ->> 'forum'",
  ).bind(JSON.stringify([...opened]))) : [];
  const taken = new Set();
  for (const { data } of found) for (const key of (await readPackedRow(bytesFromHex(data))).k) if (wanted.has(key)) taken.add(wanted.get(key));
  return { taken, unchecked: unchecked.difference(taken) };
}
