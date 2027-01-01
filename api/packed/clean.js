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

// Text that was removed, or that lives on as ordinary posts, leaves the packs.
// Nobody sees it any more (read.js looks at packed_gone and the rest), but
// "removed" has to mean that the bytes are gone too.
//
// The triggers of migration 0164 and wake.js put rows on a work list, and the
// scheduled job rewrites a few of them a minute. Every write starts with a
// guard: packed_clean.version goes up with each thread that wakes and each post
// or member that goes, and when it isn't what it was before reading, the whole
// batch fails and the next run starts over.
//
// On a forum with shelves (migration 0166) the pack is in another database, and
// no transaction reaches both. So the new bytes are first written down here, in
// packed_shelf_moves, in that same guarded batch, then brought to the shelf, and
// only then forgotten. It can stop after any of the three:
//   - before the batch: nothing happened, and the work is still on the list.
//   - after it: the move is still here, and every run finishes a move before it
//     reads any other pack. Until then the shelf has a pack with too much in it,
//     which nobody sees, as before the rewrite. All that was learned from the old
//     bytes (lists, counts, changes) is in the batch already.
//   - after the shelf: the same bytes go there again, which changes nothing.
// Two runs at once can't undo each other: each batch has a version of its own,
// and a shelf keeps the bytes with the highest one. A run that read a pack before
// somebody else's move also read an older version, so its own batch fails.
//
// Ids never move. A post that is taken out leaves its number and its place in
// the thread (thread-pack.js), and a row keeps its first_id and last_id even
// when the threads at its edges are gone.
import { openLines, openPack, packLines, partLine, tallyOf } from "../../public/js/shared/thread-pack.js";
import { packKey, packRow, readPackedRow } from "../../public/js/shared/packed-rows.js";
import { db, unlessTableMissing } from "../core/db.js";
import { isValidPasswordPepper } from "../core/passwords.js";
import { changeStatements } from "./changes.js";
import { openSecrets, sealSecrets } from "./secrets.js";
import { CLEAN, bytesFromHex, hasPackedForums, rowsWith, shelfDb, shelfFrom, toCleanStatement } from "./store.js";
import { minus } from "./wake.js";

/** Rows one run opens. Zipping one again costs more than twice as much, so after that a run is over. */
const MAX_OPENED = 2;
const MAX_LIST_ENTRIES = 500;

/** For the one question the scheduled jobs ask each minute: is there anything to do? */
export const PACKS_TO_CLEAN_SQL = "FROM packed_forums WHERE status = 'open' AND (EXISTS (SELECT 1 FROM packed_clean_work) " +
  "OR EXISTS (SELECT 1 FROM packed_awake WHERE is_clean = 0) OR EXISTS (SELECT 1 FROM packed_erased WHERE is_clean = 0) OR EXISTS (SELECT 1 FROM packed_shelf_moves))";

const hexOf = (bytes) => bytes.toHex?.() ?? Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const idSet = (result) => new Set(result.results.map(({ id }) => Number(id)));

/** What `read` makes of a row, or null when the row is damaged: nobody can read it, and trying again won't help. */
async function readable(table, id, read) {
  try {
    return await read();
  } catch (error) {
    console.error(`${table} row ${id} can't be read, so nothing was taken out of it:`, error instanceof Error ? error.message : "unknown");
    return null;
  }
}

/** Brings a rewritten pack to its shelf. Doing it twice, or too late, changes nothing there. */
async function finishMove(env, { shelf, first, version, data }) {
  const packs = shelfDb(env, shelf);
  await (data === ""
    ? packs.prepare("DELETE FROM packed_threads WHERE first_id = ? AND version < ?").bind(first, version)
    : packs.prepare("UPDATE packed_threads SET data = unhex(?1), version = ?2 WHERE first_id = ?3 AND version < ?2").bind(data, version, first)).run();
  await db(env).prepare("DELETE FROM packed_shelf_moves WHERE first_id = ? AND version = ?").bind(first, version).run();
}

/** One step of a run: what it reads belongs to `version`, and it writes only while that still holds. */
class Step {
  #env;
  #version;
  wasLost = false;
  opened = 0;
  hasRewritten = false;
  #move = null;

  constructor(env, version) {
    this.#env = env;
    this.#version = version;
    this.database = db(env);
  }

  sql(text, ...values) {
    return this.database.prepare(text).bind(...values);
  }

  done({ kind, scope, id }) {
    return this.sql("DELETE FROM packed_clean_work WHERE kind = ? AND scope = ? AND id = ?", kind, scope, id);
  }

  /** The new bytes of a row, or its end when nothing is left in it. */
  async replaced(table, first, lines, seal = (pack) => pack.bytes) {
    this.hasRewritten = true;
    if (!lines.length) return this.sql(`DELETE FROM ${table} WHERE first_id = ?`, first);
    return this.sql(`UPDATE ${table} SET data = unhex(?) WHERE first_id = ?`, hexOf(await seal(await packLines(lines))), first);
  }

  /** The same for a pack of threads, as statements. On a shelf it is a move, which write() finishes. */
  async #replacedPack(first, shelf, lines) {
    if (shelf === null) return [await this.replaced("packed_threads", first, lines)];
    this.hasRewritten = true;
    this.#move = { shelf, first, version: this.#version + 1, data: lines.length ? hexOf((await packLines(lines)).bytes) : "" };
    return [
      // An import that is taken out meanwhile leaves no move behind.
      this.sql("INSERT INTO packed_shelf_moves (first_id, shelf, version, data) SELECT ?1, ?2, ?3, unhex(?4) WHERE EXISTS (SELECT 1 FROM packed_threads WHERE first_id = ?1)",
        first, shelf, this.#move.version, this.#move.data),
      ...(lines.length ? [] : [this.sql("DELETE FROM packed_threads WHERE first_id = ?", first)]),
    ];
  }

  async write(statements) {
    try {
      // version is NOT NULL.
      await this.database.batch([this.sql("UPDATE packed_clean SET version = CASE version WHEN ? THEN version + 1 END WHERE id = 1", this.#version), ...statements]);
    } catch (error) {
      if (!/NOT NULL constraint failed: packed_clean\.version/i.test(String(error?.message))) throw error;
      this.wasLost = true;
      return;
    }
    if (this.#move) await finishMove(this.#env, this.#move);
  }

  // ---- threads -------------------------------------------------------------------

  /** Takes out of one row of packed_threads what is awake, gone, erased, or under something that is gone. */
  async threads(id, { also = [], isWalk = false } = {}) {
    const inPack = (columns, table, key) => this.sql(`SELECT ${columns} FROM packed_threads t JOIN ${table} x ON x.${key} BETWEEN t.first_id AND t.last_id WHERE t.first_id = ?`, id);
    const [{ results: [row] }, live, gone, erased, awake] = await this.database.batch([
      this.sql("SELECT last_id, hex(data) AS data FROM packed_threads WHERE first_id = ?", id),
      inPack("x.id", "posts", "id"),
      inPack("x.post_id AS id", "packed_gone", "post_id"),
      this.sql("SELECT member_id AS id FROM packed_erased"),
      this.sql(
        "SELECT a.root_id, a.is_whole, a.left_json FROM packed_threads t JOIN packed_awake a ON a.last_id >= t.first_id AND a.root_id <= t.last_id " +
          "AND a.root_id >= COALESCE((SELECT MAX(root_id) FROM packed_awake WHERE root_id <= t.first_id), t.first_id) WHERE t.first_id = ?", id,
      ),
    ]);
    const shelf = shelfFrom(row?.data);
    const { data } = (shelf === null ? row : await shelfDb(this.#env, shelf).prepare("SELECT hex(data) AS data FROM packed_threads WHERE first_id = ?").bind(id).first()) ?? {};
    const read = row && await readable("packed_threads", id, async () => {
      this.opened += 1;
      const pack = await openPack(bytesFromHex(data));
      return { pack, parts: pack.parts.map(([first]) => pack.part(first)) };
    });
    if (!read) return this.write(also);
    const state = {
      live: idSet(live), gone: idSet(gone), erased: idSet(erased), dead: new Set(), authors: new Map(),
      awake: new Map(awake.results.map((found) => [Number(found.root_id), { isWhole: Number(found.is_whole) === 1, left: found.left_json }])),
    };
    // A walk comes from the pack before this one, which puts this one on the work list when it matters.
    if (!isWalk) await this.#lookAbove(read.parts[0], state);
    const parts = read.parts.map((part) => cleanedPart(part, state));
    const leaving = parts.filter(({ leaves, part }) => leaves && part.posts[0].id === part.root).map(({ part }) => part);
    const roots = leaving.map(({ root }) => root);
    const lefts = parts.filter(({ left }) => left);
    const end = parts.at(-1);
    return this.write([
      ...(parts.some(({ leaves, posts }) => leaves || posts) ? await this.#replacedPack(id, shelf, parts.flatMap(({ part, leaves, posts }) => {
        if (leaves) return [];
        return [posts ? partLine({ ...part, posts }) : read.pack.raw(part.posts[0].id)];
      })) : []),
      ...also,
      ...lefts.map(({ part, left }) => this.sql("UPDATE packed_awake SET left_json = ? WHERE root_id = ?", left, part.root)),
      ...(roots.length ? [toCleanStatement(this.#env, "cards", roots), this.#leaveLists(leaving)] : []),
      // Everything still under a thread or reply that is gone has to go with it, in every pack it reaches.
      ...(end.goesOn ? [this.sql(
        `INSERT OR IGNORE INTO packed_clean_work (kind, id) SELECT ${CLEAN.threads}, first_id FROM packed_threads WHERE first_id > ? AND first_id <= ? ORDER BY first_id LIMIT 1`, id, end.part.last,
      )] : []),
      // The last reply is out, so the packs before this one can go too.
      ...(lefts.some(({ left }) => left === "[]") ? [toCleanStatement(this.#env, "threads", lefts.filter(({ left }) => left === "[]").map(({ part }) => part.root))] : []),
      this.sql("DELETE FROM packed_pictures WHERE post_id IN (SELECT value FROM json_each(?))", JSON.stringify(parts.flatMap(({ out }) => out.map((post) => post.id)))),
      ...await changeStatements(this.#env, parts.flatMap(({ part, out }) => out.map(({ id: ref }) => ({ kind: "post", ref, root: part.root, word: part.board })))),
    ]);
  }

  /** A pack can start in the middle of a thread. Are the posts above its first one still there? */
  async #lookAbove(part, state) {
    const above = [...new Set([part.root, part.posts[0].parentId])].filter((id) => id !== null && id < part.posts[0].id);
    if (!above.length) return;
    const asked = JSON.stringify(above);
    const [live, gone] = (await this.database.batch([
      this.sql("SELECT id FROM posts WHERE id IN (SELECT value FROM json_each(?))", asked),
      this.sql("SELECT post_id AS id FROM packed_gone WHERE post_id IN (SELECT value FROM json_each(?))", asked),
    ])).map(idSet);
    for (const id of live) state.live.add(id);
    for (const id of gone) { state.gone.add(id); state.dead.add(id); }
    // Whose reply it was only its pack knows: to see if they were erased, and to count what goes with it.
    const unknown = above.filter((id) => !live.has(id) && (gone.has(id) ? id !== part.root : state.erased.size));
    if (!unknown.length) return;
    // Outside of readable(): a database that doesn't answer isn't a damaged pack, this step has to come again.
    const found = await rowsWith(this.#env, "packed_threads", unknown);
    const packs = await readable("packed_threads", unknown[0], () => Promise.all(found.map(openPack)));
    if (!packs) return;
    this.opened += packs.length;
    for (const id of unknown) {
      const post = packs.map((pack) => pack.part(id)).find(Boolean)?.posts.find((one) => one.id === id);
      if (post) state.authors.set(id, post.authorId);
      if (!post || post.body === null || state.erased.has(post.authorId)) state.dead.add(id);
    }
  }

  /** Threads that left their pack leave every list they are in, a list row at a time. */
  #leaveLists(parts) {
    const entries = parts.flatMap(({ root, active, board, tags }) => ["all", `board:${board}`, ...tags.map((tag) => `tag:${tag}`)]
      .flatMap((scope) => [[scope, root, active], [`new:${scope}`, root, 0]]));
    return this.sql(`INSERT OR REPLACE INTO packed_clean_work (kind, scope, id, at) SELECT ${CLEAN.lists}, value ->> 0, value ->> 1, value ->> 2 FROM json_each(?)`, JSON.stringify(entries));
  }

  async lists(work) {
    const [{ results: [row] }, { results: waiting }] = await this.database.batch([
      this.sql(
        "SELECT forum_id, low_at, low_id, hex(data) AS data FROM packed_lists WHERE scope = ?1 AND (low_at < ?2 OR (low_at = ?2 AND low_id <= ?3)) " +
          "AND forum_id = (SELECT id FROM packed_forums WHERE ?3 BETWEEN first_post AND last_post) ORDER BY low_at DESC, low_id DESC LIMIT 1", work.scope, work.at, work.id,
      ),
      this.sql(`SELECT id FROM packed_clean_work WHERE kind = ${CLEAN.lists} AND scope = ? ORDER BY id LIMIT ${MAX_LIST_ENTRIES}`, work.scope),
    ]);
    this.opened += 1;
    const list = row && await readable("packed_lists", work.scope, () => readPackedRow(bytesFromHex(row.data)));
    const leaving = new Set(waiting.map(({ id }) => Number(id)));
    const found = (list?.ids ?? []).filter((id) => leaving.has(id));
    const key = row && [work.scope, row.low_at, row.low_id, row.forum_id];
    const where = "WHERE scope = ? AND low_at = ? AND low_id = ? AND forum_id = ?";
    const stays = (_, index) => !leaving.has(list.ids[index]);
    const change = found.length === list?.ids.length
      ? () => this.sql(`DELETE FROM packed_lists ${where}`, ...key)
      : async () => this.sql(`UPDATE packed_lists SET data = unhex(?) ${where}`, hexOf(await packRow({ ids: list.ids.filter(stays), at: list.at.filter(stays) })), ...key);
    await this.write([
      ...(found.length ? [await change()] : []),
      this.sql(`DELETE FROM packed_clean_work WHERE kind = ${CLEAN.lists} AND scope = ? AND id IN (SELECT value FROM json_each(?))`, work.scope, JSON.stringify([work.id, ...found])),
    ]);
  }

  // ---- cards, members, passwords -----------------------------------------------------

  /** Drops whole lines out of a row: those `isOut(first id, value)` says. Answers the lines it dropped, and the statements. */
  async #dropLines(table, id, row, isOut, { open = (box) => box.bytes, seal } = {}) {
    const read = row && await readable(table, id, async () => {
      this.opened += 1;
      const pack = await openLines(await open({ first: id, last: Number(row.last_id), bytes: bytesFromHex(row.data) }));
      return { pack, lines: pack.parts.map(([first]) => pack.line(first)) };
    });
    const out = (read?.lines ?? []).filter(({ first, value }) => isOut(first, value));
    if (!out.length) return { out, statements: [] };
    const stays = read.lines.filter((line) => !out.includes(line)).map(({ first }) => read.pack.raw(first));
    return { out, statements: [await this.replaced(table, id, stays, seal && ((pack) => seal({ first: id, last: Number(row.last_id), bytes: pack.bytes })))] };
  }

  async cards(work) {
    const inRow = (table, key) => this.sql(`SELECT x.${key} AS id FROM packed_cards t JOIN ${table} x ON x.${key} BETWEEN t.first_id AND t.last_id WHERE t.first_id = ?`, work.id);
    const [{ results: [row] }, ...sets] = await this.database.batch([
      this.sql("SELECT last_id, hex(data) AS data FROM packed_cards WHERE first_id = ?", work.id),
      inRow("packed_awake", "root_id"), inRow("packed_gone", "post_id"), this.sql("SELECT member_id AS id FROM packed_erased"),
    ]);
    const [awake, gone, erased] = sets.map(idSet);
    const { statements } = await this.#dropLines("packed_cards", work.id, row, (root, { author }) => awake.has(root) || gone.has(root) || erased.has(author));
    await this.write([...statements, this.done(work)]);
  }

  /** The erased members in one row of packed_members or packed_secrets, and the row. */
  async #erasedIn(table, id) {
    const [{ results: [row] }, { results: erased }] = await this.database.batch([
      this.sql(`SELECT last_id, hex(data) AS data FROM ${table} WHERE first_id = ?`, id),
      this.sql(`SELECT e.member_id AS id, e.name FROM ${table} t JOIN packed_erased e ON e.member_id BETWEEN t.first_id AND t.last_id WHERE t.first_id = ?`, id),
    ]);
    return { row, names: new Map(erased.map(({ id: member, name }) => [Number(member), name])) };
  }

  async members(work) {
    const { row, names } = await this.#erasedIn("packed_members", work.id);
    const { out, statements } = await this.#dropLines("packed_members", work.id, row, (id) => names.has(id));
    await this.write([
      ...statements,
      // The name they had over there is a login too. The others only a walk finds.
      this.sql(`INSERT OR IGNORE INTO packed_clean_work (kind, scope, id) SELECT ${CLEAN.names}, value ->> 0, value ->> 1 FROM json_each(?)`,
        JSON.stringify(out.map(({ first, value }) => [packKey(`@${value.name.toLowerCase()}`), first]))),
      this.sql("UPDATE packed_erased SET name = NULL WHERE name IS NOT NULL AND member_id IN (SELECT value FROM json_each(?))", JSON.stringify([...names.keys()])),
      ...await changeStatements(this.#env, out.map(({ first, value }) => ({ kind: "user", ref: first, word: names.get(first) ?? value.name.toLowerCase() }))),
      this.done(work),
    ]);
  }

  async secrets(work) {
    // Without it every row looks damaged. This waits until it's back.
    if (!isValidPasswordPepper(this.#env.PASSWORD_PEPPER)) throw new Error("PASSWORD_PEPPER is missing, so an erased member's old password can't be taken out yet");
    const { row, names } = await this.#erasedIn("packed_secrets", work.id);
    const { statements } = await this.#dropLines("packed_secrets", work.id, row, (id) => names.has(id), {
      open: (box) => openSecrets(this.#env, box), seal: (box) => sealSecrets(this.#env, box),
    });
    await this.write([...statements, this.done(work)]);
  }

  /** Where the pictures of erased members would have come from: addresses and file names. */
  async pictures(work) {
    const where = "WHERE forum_id = ? AND first_n = ?";
    const [{ results: [row] }, erased] = await this.database.batch([
      this.sql(`SELECT hex(data) AS data FROM packed_picture_sources ${where}`, Number(work.scope), work.id),
      this.sql("SELECT member_id AS id FROM packed_erased"),
    ]);
    const members = idSet(erased);
    this.opened += 1;
    const pack = row && await readable("packed_picture_sources", work.id, () => openLines(bytesFromHex(row.data)));
    const numbers = (pack?.parts ?? []).map(([n]) => n);
    const stays = numbers.filter((n) => !members.has(pack.line(n).value.by));
    const change = async () => {
      this.hasRewritten = true;
      if (!stays.length) return this.sql(`DELETE FROM packed_picture_sources ${where}`, Number(work.scope), work.id);
      const { bytes } = await packLines(stays.map((n) => pack.raw(n)));
      return this.sql(`UPDATE packed_picture_sources SET data = unhex(?) ${where}`, hexOf(bytes), Number(work.scope), work.id);
    };
    await this.write([...(stays.length < numbers.length ? [await change()] : []), this.done(work)]);
  }

  // ---- old logins --------------------------------------------------------------------

  /** Takes every erased member out of a row of packed_names. Answers the key it starts with now, and the statement. */
  async #cleanNames({ forum_id: forum, first_key: key, data }) {
    const { results } = await this.sql("SELECT e.member_id AS id FROM packed_forums f JOIN packed_erased e ON e.member_id BETWEEN f.first_member AND f.last_member WHERE f.id = ?", forum).all();
    const erased = idSet({ results });
    this.opened += 1;
    const names = await readable("packed_names", forum, () => readPackedRow(bytesFromHex(data)));
    const stays = (_, index) => !erased.has(names.v[index]);
    const left = names && { k: names.k.filter(stays), v: names.v.filter(stays) };
    if (!left || left.v.length === names.v.length) return { key, statements: [] };
    this.hasRewritten = true;
    if (!left.v.length) return { key, statements: [this.sql("DELETE FROM packed_names WHERE first_key = ? AND forum_id = ?", key, forum)] };
    // The first name is the row's key as well.
    return { key: left.k[0], statements: [this.sql("UPDATE packed_names SET first_key = ?, data = unhex(?) WHERE first_key = ? AND forum_id = ?", left.k[0], hexOf(await packRow(left)), key, forum)] };
  }

  async names(work) {
    const row = await this.sql(
      "SELECT forum_id, first_key, hex(data) AS data FROM packed_names WHERE first_key <= ? " +
        "AND forum_id = (SELECT id FROM packed_forums WHERE ? BETWEEN first_member AND last_member) ORDER BY first_key DESC LIMIT 1", work.scope, work.id,
    ).first();
    await this.write([...(row ? (await this.#cleanNames(row)).statements : []), this.done(work)]);
  }

  // ---- the walk for erased members -----------------------------------------------------

  /** One row further, for every erased member who is waiting at that place. */
  async walk() {
    const forum = await this.sql(
      "SELECT f.id, f.first_post, f.last_post, f.first_member, f.last_member, MIN(e.next_name) AS next_name, MIN(e.next_post) AS next_post FROM packed_erased e " +
        "JOIN packed_forums f ON e.member_id BETWEEN f.first_member AND f.last_member WHERE e.is_clean = 0 GROUP BY f.id ORDER BY f.id LIMIT 1",
    ).first();
    // An import that was removed took everything along.
    if (!forum) return this.write([this.sql("UPDATE packed_erased SET is_clean = 1, name = NULL WHERE is_clean = 0")]);
    const waiting = (set, condition, ...values) => this.sql(
      `UPDATE packed_erased SET ${set} WHERE is_clean = 0 AND ${condition} AND member_id BETWEEN ? AND ?`, ...values, forum.first_member, forum.last_member,
    );
    if (forum.next_name !== null) {
      const row = await this.sql("SELECT forum_id, first_key, hex(data) AS data FROM packed_names WHERE forum_id = ? AND first_key > ? ORDER BY first_key LIMIT 1", forum.id, forum.next_name).first();
      if (!row) return this.write([waiting("next_name = NULL", "next_name IS NOT NULL")]);
      const { key, statements } = await this.#cleanNames(row);
      return this.write([...statements, waiting("next_name = ?", "next_name < ?", key, key)]);
    }
    const row = await this.sql("SELECT first_id, last_id FROM packed_threads WHERE first_id BETWEEN ? AND ? ORDER BY first_id LIMIT 1", Math.max(forum.next_post, forum.first_post), forum.last_post).first();
    if (!row) {
      return this.write([waiting("is_clean = 1", "next_name IS NULL"), this.sql(
        `INSERT OR IGNORE INTO packed_clean_work (kind, scope, id) SELECT ${CLEAN.pictures}, forum_id, first_n FROM packed_picture_sources WHERE forum_id = ?`, forum.id)]);
    }
    const next = Number(row.last_id) + 1;
    return this.threads(Number(row.first_id), { isWalk: true, also: [waiting("next_post = ?", "next_post < ?", next, next)] });
  }

  run(work) {
    if (work.kind === CLEAN.threads) return this.threads(Number(work.id), { also: [this.done(work)] });
    const name = Object.keys(CLEAN).find((key) => CLEAN[key] === work.kind);
    return this[name](work);
  }
}

/**
 * One part without what has to go: { part, leaves, posts, out, left, goesOn }.
 * What it learns goes into the state, for the parts after it.
 * `leaves`: the whole thread goes. `posts` are the new ones when some changed,
 * `out` those no visitor will find any more, `left` the new left_json, and
 * goesOn says that what is gone goes on in the next pack.
 */
function cleanedPart(part, { live, gone, erased, dead, authors, awake: awakes }) {
  const { root, posts } = part;
  const awake = awakes.get(root);
  const isOut = (post) => gone.has(post.id) || erased.has(post.authorId) || post.body === null || (post.parentId !== null && dead.has(post.parentId));
  for (const post of posts) {
    authors.set(post.id, post.authorId);
    if (!live.has(post.id) && isOut(post)) dead.add(post.id);
  }
  const leaves = dead.has(root) || awake?.isWhole === true || awake?.left === "[]";
  const isTaken = (post) => post.body !== null && (live.has(post.id) || dead.has(post.id));
  const out = posts.filter((post) => post.body !== null && !live.has(post.id) && (leaves || dead.has(post.id)));
  const end = posts.at(-1);
  const goesOn = part.last > end.id && (leaves || dead.has(end.id) || dead.has(end.parentId));
  if (leaves) return { part, leaves, out, goesOn };
  const needsNew = (post) => isTaken(post) || (post.body === null && erased.has(post.authorId));
  // Awake and gone posts left this count when they woke. What hung under them didn't.
  const uncounted = tallyOf(out.filter(({ id, parentId }) => parentId !== null && !gone.has(id)), root, (id) => authors.get(id) ?? 0);
  const before = awake?.left;
  // The next part of this thread counts on from here.
  if (awake && uncounted.length) awake.left = JSON.stringify(minus(JSON.parse(before), uncounted));
  return {
    part, leaves, out, goesOn, left: awake?.left === before ? null : awake.left,
    posts: posts.some(needsNew) ? posts.map((post) => (needsNew(post) ? { id: post.id, parentId: post.parentId, authorId: erased.has(post.authorId) ? 0 : post.authorId, body: null } : post)) : null,
  };
}

const NEXT_SQL = "SELECT c.version, EXISTS (SELECT 1 FROM packed_awake WHERE is_clean = 0) AS has_awake, EXISTS (SELECT 1 FROM packed_erased WHERE is_clean = 0) AS has_erased, w.*, m.* " +
  "FROM packed_clean c LEFT JOIN (SELECT kind, scope, id, at FROM packed_clean_work ORDER BY kind, scope, id LIMIT 1) w " +
  "LEFT JOIN (SELECT shelf, first_id AS first, version AS move_version, hex(data) AS data FROM packed_shelf_moves ORDER BY version LIMIT 1) m WHERE c.id = 1";

/** The scheduled job: a few rows a run, until there is nothing left to take out. */
export async function cleanPacks(env) {
  if (!(await hasPackedForums(env))) return;
  for (let opened = 0; opened < MAX_OPENED;) {
    const next = await unlessTableMissing("packed_clean", db(env).prepare(NEXT_SQL).first());
    if (next?.shelf) {
      // A run stopped halfway: nothing else comes before this.
      await finishMove(env, { ...next, version: next.move_version });
      opened += 0.5;
      continue;
    }
    const step = next && new Step(env, next.version);
    if (next?.kind) await step.run(next);
    // With the work list empty, every thread that woke is out of its pack.
    else if (next?.has_awake) await step.write([step.sql("UPDATE packed_awake SET is_clean = 1 WHERE is_clean = 0")]);
    else if (next?.has_erased) await step.walk();
    else return;
    if (step.wasLost || step.hasRewritten) return;
    opened += Math.max(step.opened, 0.5);
  }
}
