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

// Old addresses that lead into a packed forum. The rules in shared/old-paths.js
// and old-pages.js read what an address says, and the key maps in packed_links and
// packed_names (migration 0162) say what that is here.
//
// Kinds in packed_links: post, topic and member lead to ids; place to a tag or
// a board; file to a post's picture; order has the topics whose posts stand in
// another order here (shared/topic-order.js); about says how long pages were.
//
// An address this viewer may not see and one that never was get the same
// answer after the same work: one trip to the database for the maps, and two
// to see who may open what they lead to. When they lead nowhere, some post or
// member of the forum is looked at instead and forgotten.
import { oldPageGuesses, oldPosition, pictureFrom, placeFrom, placeInTopic } from "../../public/js/shared/old-pages.js";
import { idsForKey, packKey, readPackedRow } from "../../public/js/shared/packed-rows.js";
import { placesFrom } from "../../public/js/shared/topic-order.js";
import { db } from "../core/db.js";
import { firstOpenProfile } from "./members.js";
import { packedPictureId } from "./pictures.js";
import { firstOpenPosts } from "./read.js";
import { bytesFromHex, packedForums } from "./store.js";

/** Keys looked up at most, all in one go. */
const MAX_LOOKUPS = 60;
/** Of several things an address may mean, so many are looked at. */
const MAX_CANDIDATES = 3;
/** When the post at a place can't be seen, the next ones after it are tried, so far. */
const NEXT_POSTS = 20;
const PER_PAGE = "perPage";
const PEOPLE = new Set(["member", "handle", "name"]);

// The row that would hold each key. Numbers and words are never in one row, so
// one of the other sort can't hold it. A row is sent once, however many keys it may have.
const rowsSql = (table, kind) => `WITH want AS (SELECT DISTINCT value ->> 0 AS forum, value ->> 1 AS kind, value ->> 2 AS word FROM json_each(?)), hit AS (
  SELECT DISTINCT w.forum, w.kind, (SELECT MAX(l.first_key) FROM ${table} l WHERE l.forum_id = w.forum ${kind} AND l.first_key BETWEEN CASE WHEN w.word < '~' THEN '' ELSE '~' END AND w.word) AS first_key FROM want w
) SELECT h.forum, h.kind, h.first_key, hex(l.data) AS data FROM hit h CROSS JOIN ${table} l ON l.forum_id = h.forum ${kind.replace("w.kind", "h.kind")} AND l.first_key = h.first_key`;
const LINKS_SQL = rowsSql("packed_links", "AND l.kind = w.kind");
const NAMES_SQL = rowsSql("packed_names", "");

/** A lookup of the names table is the kind "names", everything else is a kind of packed_links. */
const isName = ([, kind]) => kind === "names";

/** The keys to look up for one guess, the best first: [kind, key]. */
function keysFor({ kind, id, position }) {
  if (kind === "handle") return [["names", packKey(`/${id.normalize("NFC")}`)], ["names", packKey(`@${id.normalize("NFC")}`)]];
  if (kind === "name") return [["names", packKey(`@${id.normalize("NFC")}`)]];
  const key = packKey(id);
  return [[kind, key], ...(position ? [["order", key]] : []), ...(position?.page && !position.per ? [["about", packKey(PER_PAGE)]] : [])];
}

/**
 * The statements that look the guesses up, for a batch, and what reads their
 * answers. Null when no old forum here can have had this address.
 */
export async function packedLookup(env, topicGuesses, { pathname, search }) {
  const forums = await packedForums(env);
  if (!forums.length) return null;
  const engines = [...new Set(forums.map(({ engine }) => engine))];
  const positions = new Map(engines.map((source) => [source, oldPosition(pathname, search, source)]));
  const others = Map.groupBy(oldPageGuesses(pathname, search, engines), ({ kind }) => kind === "file");
  const guesses = [
    ...(others.get(true) ?? []), // SMF names the topic too
    ...topicGuesses.map((guess) => (guess.kind === "topic" ? { ...guess, position: positions.get(guess.source) } : guess)),
    ...(others.get(false) ?? []),
  ].flatMap((guess) => forums.filter(({ engine }) => engine === guess.source).map((forum) => ({ ...guess, forum })));
  if (!guesses.length) return null;
  const front = guesses.find(({ kind }) => kind === "front" || kind === "search");
  const asked = guesses.filter(({ kind }) => kind !== "front" && kind !== "search").map((guess) => ({ ...guess, keys: keysFor(guess).map((key) => [guess.forum.id, ...key]) }));
  // What each guess names comes first: pages and order only help once that is found.
  const keys = [...asked.map(({ keys: [first] }) => first), ...asked.flatMap((guess) => guess.keys.slice(1))].slice(0, MAX_LOOKUPS);
  const statements = [[LINKS_SQL, keys.filter((key) => !isName(key))], [NAMES_SQL, keys.filter(isName)]].filter(([, wanted]) => wanted.length)
    .map(([sql, wanted]) => db(env).prepare(sql).bind(JSON.stringify(wanted)));
  return { statements, read: async (answers, viewer) => await leadTo(env, asked, await openRows(answers), viewer) ?? (front ? frontPage(front) : null) };
}

const frontPage = ({ id }) => (id ? `/?q=${encodeURIComponent(id)}` : "/");

/** What the rows say about a key [forum, kind, word]: ids, or other numbers. */
async function openRows(answers) {
  const open = await Promise.all(answers.flat().map(async ({ forum, kind, data }) => ({ name: `${forum} ${kind}`, row: await readPackedRow(bytesFromHex(data)) })));
  return ([forum, kind, word]) => open.filter(({ name, row }) => name === `${forum} ${kind}` && (typeof row.k[0] === "string" || word < "~"))
    .flatMap(({ row }) => idsForKey(row, word));
}

async function leadTo(env, asked, valuesOf, viewer) {
  const hits = asked.flatMap((guess) => {
    const [first, ...more] = guess.keys;
    const values = guess.kind === "handle" ? guess.keys.flatMap(valuesOf) : valuesOf(first);
    return [...new Set(values)].map((value) => ({ ...guess, value, more: more.map((key) => [key[1], valuesOf(key)[0]]) }));
  });
  const [best] = hits;
  if (best?.kind === "place") return placeAddress(env, placeFrom(best.value));
  if (best ? PEOPLE.has(best.kind) : asked.some(({ kind }) => PEOPLE.has(kind))) {
    const ids = hits.filter(({ kind }) => PEOPLE.has(kind)).slice(0, MAX_CANDIDATES).map(({ value }) => value);
    const name = await firstOpenProfile(env, ids.length ? ids : [asked[0].forum.firstMember], viewer);
    return ids.length && name ? `/users/${encodeURIComponent(name)}` : null;
  }
  if (!asked.length) return null;
  const posts = hits.filter(({ kind }) => ["post", "topic", "file"].includes(kind)).slice(0, MAX_CANDIDATES).map(postsMeant);
  const found = await firstOpenPosts(env, posts.length ? posts : [{ ids: [asked[0].forum.firstPost] }], viewer);
  const index = posts.length ? found.findIndex(Boolean) : -1;
  if (index < 0) return null;
  const { root, id, pictures } = found[index];
  const { picture } = posts[index];
  const pictureId = picture === undefined || !pictures[picture] ? null : await packedPictureId(env, id, pictures[picture]);
  if (pictureId) return `/api/attachments/${pictureId}`;
  return whereIs(root, id);
}

export const whereIs = (rootId, id) => (rootId === id ? `/posts/${rootId}` : `/posts/${rootId}#reply-${id}`);

/** The posts a hit may mean, for firstOpenPosts. */
function postsMeant({ kind, value, source, position, more }) {
  if (kind === "file") {
    const { postId, index } = pictureFrom(value);
    return { ids: [postId], picture: index };
  }
  const place = position ? placeInTopic(source, position, new Map(more).get("about")) : 1;
  if (kind === "post" || place <= 1) return { ids: [value] };
  const runs = new Map(more).get("order") ?? null;
  return { root: value, ids: placesFrom(runs, place, NEXT_POSTS).map((n) => value + n) };
}

/** Boards are open to everyone. A tag may have gone since. */
async function placeAddress(env, { tagId, board }) {
  if (board) return `/c/${board}`;
  const tag = await db(env).prepare("SELECT slug FROM forum_tags WHERE id = ?").bind(tagId).first();
  return tag && `/tag/${tag.slug}`;
}
