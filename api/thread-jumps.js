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

// Jumping around in one thread: to a date, a member's replies, a word or a
// reply, without reading what's between. Used by GET /api/posts/:id/replies.
//
// The way there comes from thread_index (migration 0370), about 200 replies to
// a row. It only holds public replies; bans and blocks are checked here, for
// this viewer, and a reply under one that isn't readable isn't readable either.
// Nothing here ever says that something was skipped.
import { db, rows, scalar } from "./core/db.js";
import { HttpError } from "./core/http.js";
import { isReply } from "./core/post-access.js";
import { blockBinds, openReplySql } from "./core/post-cards.js";
import { maskSpoilers } from "./core/spoilers.js";

const MAX_WORD_CHARS = 100;
// Index rows per trip: few at first, more when a trip came back empty.
const FIRST_TRIP = 2;
const MOST_ROWS = 128;
const CHECKS = 12;
const CROWD = 60;
const SEPARATOR = String.fromCharCode(30);
const TEXT_AFTER = String.fromCharCode(31);

const isId = (text) => /^[1-9][0-9]{0,14}$/.test(text);
const asciiLower = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

/** One reader in one thread: what they may read is asked once per member. */
function thread(env, viewer, opened) {
  const nested = isReply(opened);
  return { env, viewer, opened: Number(opened.id), root: nested ? Number(opened.parent_id) : Number(opened.id), nested, openAuthors: new Map() };
}

// Everybody whose replies this viewer may not read, or null when there are more than `most`.
async function shutAuthors(env, viewer, most) {
  const blocks = blockBinds(viewer);
  const [banned, blocked] = await Promise.all([
    rows(db(env).prepare("SELECT user_id AS id FROM bans LIMIT ?").bind(most + 1)),
    blocks.length
      ? rows(db(env).prepare("SELECT blocked_id AS id FROM blocks WHERE blocker_id = ? UNION ALL SELECT blocker_id FROM blocks WHERE blocked_id = ? LIMIT ?").bind(...blocks, most + 1))
      : [],
  ]);
  return banned.length + blocked.length > most ? null : new Set([...banned, ...blocked].map(({ id }) => Number(id)));
}

/** Which of these members' replies the viewer may read, as a set of ids. */
export async function openAuthors(env, viewer, ids) {
  // For a crowd it's cheaper to read who was ever banned or blocked, as long as those are fewer.
  const maybeShut = ids.length > CROWD ? await shutAuthors(env, viewer, Math.floor(ids.length / 2)) : null;
  const asked = maybeShut ? ids.filter((id) => maybeShut.has(id)) : ids;
  // The public part of the filter is the index's own; this is about the author.
  const open = asked.length ? await rows(db(env).prepare(
    `SELECT a.author_id AS id FROM (SELECT value AS author_id, 'public' AS visibility FROM json_each(?)) a WHERE ${openReplySql("a", viewer)}`,
  ).bind(JSON.stringify(asked), ...blockBinds(viewer))) : [];
  return new Set([...open.map(({ id }) => Number(id)), ...(maybeShut ? ids.filter((id) => !maybeShut.has(id)) : [])]);
}

async function learnAuthors(place, ids) {
  const unknown = [...new Set(ids)].filter((id) => !place.openAuthors.has(id));
  if (!unknown.length) return;
  const open = await openAuthors(place.env, place.viewer, unknown);
  for (const id of unknown) place.openAuthors.set(id, open.has(id));
}

/**
 * Every indexed reply from `from` on, a trip at a time, in order. `needles` narrows
 * it to rows holding one of them, `since` to rows with something that new.
 */
async function* indexed(place, { from, isNext, column = "who", needles, since = 0 }) {
  const order = isNext ? "" : " DESC";
  const holds = needles.map(() => `instr(${column}, ?)`).join(" OR ");
  const start = !isNext || from === 0 ? from : Number(await scalar(db(place.env)
    .prepare("SELECT COALESCE(MAX(first_id), 0) FROM thread_index WHERE root_id = ? AND first_id <= ?").bind(place.root, from)));
  let edge = start;
  for (let size = FIRST_TRIP, isFirst = true; ; size = Math.min(size * 4, MOST_ROWS), isFirst = false) {
    const compare = isNext ? (isFirst ? ">=" : ">") : (isFirst ? "<=" : "<");
    const found = await rows(db(place.env).prepare(
      `SELECT first_id, who${column === "who" ? "" : `, ${column}`} FROM thread_index WHERE root_id = ? AND first_id ${compare} ? AND newest >= ? AND (${holds}) ORDER BY first_id${order} LIMIT ${size}`,
    ).bind(place.root, edge, since, ...needles));
    if (found.length) yield found.flatMap((row) => entriesOf(row, isNext));
    if (found.length < size) return;
    edge = Number(found.at(-1).first_id);
  }
}

function entriesOf(row, isNext) {
  const texts = row.words === undefined ? null : new Map(row.words.split(SEPARATOR).map((entry) => {
    const at = entry.indexOf(TEXT_AFTER);
    return [Number(entry.slice(0, at)), entry.slice(at + 1)];
  }));
  return row.who.split(SEPARATOR).filter(Boolean).map((entry) => {
    const [parent, author, id, at] = entry.split(" ");
    return { id: Number(id), parent: Number(parent), author: Number(author.slice(1)), at: Number(at), text: texts?.get(Number(id)) ?? "" };
  }).sort((a, b) => (isNext ? a.id - b.id : b.id - a.id));
}

const beyond = (from, isNext, isInclusive) => ({ id }) => (isInclusive && id === from) || (isNext ? id > from : id < from);

/** Up to `want` ids of readable replies right on the opened post and no older than `since`, going away from `from`. */
async function directIds(place, { from, isNext, isInclusive = false, want, since = 0 }) {
  const ids = [];
  const isBeyond = beyond(from, isNext, isInclusive);
  for await (const entries of indexed(place, { from, isNext, needles: [`${SEPARATOR}${place.opened} @`], since })) {
    let left = entries.filter((entry) => entry.parent === place.opened && entry.at >= since && isBeyond(entry));
    for (let checks = want; left.length && ids.length < want; checks *= 2) {
      left = left.filter(({ author }) => place.openAuthors.get(author) !== false);
      const next = left.slice(0, checks);
      await learnAuthors(place, next.map(({ author }) => author));
      ids.push(...next.filter(({ author }) => place.openAuthors.get(author)).map(({ id }) => id));
      left = left.slice(checks);
    }
    if (ids.length >= want) break;
  }
  return ids.slice(0, want);
}

// The last check, against the posts themselves: public, open to this viewer,
// and in this thread under a reply that is too.
async function readableHits(place, ids) {
  const { viewer } = place;
  const found = await rows(db(place.env).prepare(
    `SELECT p.id, p.parent_id, p.body FROM posts p WHERE p.id IN (SELECT value FROM json_each(?)) AND ${openReplySql("p", viewer)} AND ` +
      `(p.parent_id = ? OR EXISTS (SELECT 1 FROM posts up WHERE up.id = p.parent_id AND up.parent_id = ? AND ${openReplySql("up", viewer)}))`,
  ).bind(JSON.stringify(ids), ...blockBinds(viewer), place.opened, place.opened, ...blockBinds(viewer)));
  return new Map(found.map((row) => [Number(row.id), row]));
}

const asTarget = (place, row) => ({ id: Number(row.id), under: Number(row.parent_id) === place.opened ? null : Number(row.parent_id) });

/** The first readable reply, direct or nested, that the index and `isHit(body)` both say yes to. */
async function firstHit(place, { from, isNext, column, needles, isCandidate, isHit = () => true }) {
  const isBeyond = beyond(from, isNext, false);
  const shutParents = new Set();
  for await (const entries of indexed(place, { from, isNext, column, needles })) {
    let left = entries.filter((entry) => isBeyond(entry) && (!place.nested || entry.parent === place.opened) && isCandidate(entry));
    for (let checks = CHECKS; left.length; checks *= 2) {
      left = left.filter(({ author, parent }) => place.openAuthors.get(author) !== false && !shutParents.has(parent));
      const next = left.slice(0, checks);
      left = left.slice(checks);
      if (!next.length) continue;
      await learnAuthors(place, next.map(({ author }) => author));
      const open = next.filter(({ author }) => place.openAuthors.get(author));
      if (!open.length) continue;
      const readable = await readableHits(place, open.map(({ id }) => id));
      const hit = open.find(({ id }) => readable.has(id) && isHit(readable.get(id).body));
      if (hit) return asTarget(place, readable.get(hit.id));
      for (const { id, parent } of open) if (!readable.has(id) && parent !== place.opened) shutParents.add(parent);
    }
  }
  return null;
}

// ---- where to go ---------------------------------------------------------------

const END = Number.MAX_SAFE_INTEGER;

async function byMember(place, name, way) {
  const author = await scalar(db(place.env).prepare("SELECT id FROM users WHERE username_key = ?").bind(name.replace(/^@/, "").toLowerCase()));
  if (author === null || author === undefined) return null;
  return firstHit(place, { ...way, needles: [` @${Number(author)} `], isCandidate: (entry) => entry.author === Number(author) });
}

// SQLite only lowers A to Z, so other letters are looked for the three ways
// they're usually written. What it finds is compared properly afterwards.
function byWord(place, text, way) {
  const word = text.toLowerCase();
  const [first = "", ...rest] = word;
  const needles = [...new Set([word, first.toUpperCase() + rest.join(""), word.toUpperCase()].map(asciiLower))];
  return firstHit(place, {
    ...way, column: "words", needles,
    isCandidate: (entry) => needles.some((needle) => entry.text.includes(needle)),
    isHit: (body) => maskSpoilers(String(body)).toLowerCase().includes(word),
  });
}

/** The reply asked for when the viewer may read it, else null. */
async function exactly(place, id) {
  const row = (await readableHits(place, [id])).get(id);
  return row ? asTarget(place, row) : null;
}

// In the order of the thread, also when replies that were moved here are older than their place.
const firstSince = async (place, since) => (await directIds(place, { from: 0, isNext: true, want: 1, since }))[0] ?? END;

// ---- the window around it --------------------------------------------------------

/** `limit` ids around `from`, a quarter of them before it, plus what's left on both sides. */
async function windowAround(place, from, limit) {
  const before = Math.floor(limit / 4);
  const after = await directIds(place, { from, isNext: true, isInclusive: true, want: limit - before + 1 });
  const shownAfter = after.slice(0, limit - before);
  const room = limit - shownAfter.length;
  const back = await directIds(place, { from, isNext: false, want: room + 1 });
  const ids = [...back.slice(0, room).reverse(), ...shownAfter];
  return {
    ids,
    nextBefore: back.length > room ? ids[0] : null,
    nextAfter: after.length > shownAfter.length ? ids.at(-1) : null,
    landed: shownAfter[0] ?? ids.at(-1) ?? null,
  };
}

async function windowAfter(place, from, limit) {
  const [found, back] = [await directIds(place, { from, isNext: true, want: limit + 1 }), await directIds(place, { from, isNext: false, isInclusive: true, want: 1 })];
  const ids = found.slice(0, limit);
  return { ids, nextBefore: ids.length && back.length ? ids[0] : null, nextAfter: found.length > limit ? ids.at(-1) : null, target: null };
}

const NOWHERE = Object.freeze({ ids: [], nextBefore: null, nextAfter: null, target: null });

async function windowOn(place, target, limit) {
  if (!target) return NOWHERE;
  const { landed, ...around } = await windowAround(place, target.under ?? target.id, limit);
  // The one it's about can go away between two questions.
  return landed === (target.under ?? target.id) ? { ...around, target } : { ...around, target: landed === null ? null : { id: landed, under: null } };
}

async function nearest(place, from, limit) {
  const { landed, ...around } = await windowAround(place, from, limit);
  return { ...around, target: landed === null ? null : { id: landed, under: null } };
}

function readId(text) {
  if (!isId(text)) throw new HttpError(400, "that reply cursor is invalid.");
  return Number(text);
}

function readWay(params) {
  const dir = params.get("dir") ?? "next";
  if (dir !== "next" && dir !== "prev") throw new HttpError(400, "the dir param must be next or prev.");
  const past = params.get("past");
  const isNext = dir === "next";
  return { isNext, from: past === null ? (isNext ? 0 : END) : readId(past) };
}

const JUMPS = Object.freeze({
  after: (place, text, _params, limit) => windowAfter(place, readId(text), limit),
  around: async (place, text, _params, limit) => {
    const id = readId(text);
    const target = await exactly(place, id);
    return target ? windowOn(place, target, limit) : nearest(place, id, limit);
  },
  at: async (place, text, _params, limit) => {
    if (!/^[0-9]{1,12}$/.test(text)) throw new HttpError(400, "the at param must be a time in seconds.");
    return nearest(place, await firstSince(place, Number(text)), limit);
  },
  by: async (place, text, params, limit) => windowOn(place, await byMember(place, text.trim(), readWay(params)), limit),
  word: async (place, text, params, limit) => {
    const word = text.trim().normalize("NFC");
    if (!word || word.length > MAX_WORD_CHARS) throw new HttpError(400, `look for something 1–${MAX_WORD_CHARS} characters long.`);
    return windowOn(place, await byWord(place, word, readWay(params)), limit);
  },
});

/** The jump this address asks for as [name, text], or null when it asks for none. */
export function jumpIn(params) {
  const asked = [...Object.keys(JUMPS), "before"].filter((name) => params.has(name));
  if (asked.length > 1) throw new HttpError(400, "ask for one place at a time.");
  return asked.length && asked[0] !== "before" ? [asked[0], params.get(asked[0])] : null;
}

/** The newest `want` readable replies right on the opened post, before this one or at the end. Newest first. */
export const idsBefore = (env, viewer, opened, before, want) =>
  directIds(thread(env, viewer, opened), { from: before ?? END, isNext: false, want });

/**
 * Where a jump leads this viewer: `{ ids, nextBefore, nextAfter, target }`. The ids are
 * replies right on the opened post, oldest first; docs in docs/long-threads.md.
 */
export const jumpTo = (env, viewer, opened, [name, text], params, limit) =>
  JUMPS[name](thread(env, viewer, opened), text, params, limit);
