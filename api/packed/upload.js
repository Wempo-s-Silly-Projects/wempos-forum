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

// An old forum coming in as packs. The owner's browser (or `pnpm import:run`)
// does all the work (public/js/import-readers/pack-forum.js) and sends finished
// rows, so a request here is one INSERT and a million posts are a few hundred
// requests. Nobody sees anything until the owner's browser says it is complete.
//
//   POST /api/admin/import/packed/start    { source, engine? (for "pages"), communityName, oldSiteUrl?, fileBytes, consent, command? }
//   POST /api/admin/import/packed/names    { names }          the ones that can't be had, and `unchecked` to ask again
//   POST /api/admin/import/packed/reserve  { id, posts, members, places, bytes? }    bytes: about how much all packs are
//   PUT  /api/admin/import/packed/rows?id=&table=              [[...], ...]
//   PUT  /api/admin/import/packed/files?id=&seq=               pictures out of a Discourse backup, one after another
//   POST /api/admin/import/packed/open     { id, summary, pinned, pictures }
//   POST /api/admin/import/packed/remove   { id }             again until left is false
//   GET  /api/admin/import/packed/status
//   GET  /api/admin/import/packed/missing?id=&after=           what couldn't come, gzipped lines
//
// With `command`, start answers with a one-time key too. names, reserve, rows
// and open take that key instead of a sign-in, and this takes nothing else:
//   POST /api/admin/import/packed/attach   { fileBytes }
import { tagLabel, tagSlug } from "../../public/js/import-readers/names.js";
import { BACKUPS, PAGE_ENGINES, PAGES } from "../../public/js/import-readers/sources.js";
import { MAX_UPLOAD_PIECE_BYTES } from "../../public/js/import-readers/upload-format.js";
import { assertNotBanned, requireAdmin } from "../core/auth.js";
import { db, nowSeconds, parsedRow, rows, wroteRow } from "../core/db.js";
import { dropGuestCopiesStatement } from "../core/edge-cache.js";
import { json, rateLimit, readJson, readLimitedBody } from "../core/http.js";
import { routesFrom } from "../core/routes.js";
import { forgetStaffAction, noteStaffAction } from "../core/staff-log.js";
import { isAiAgentLookalike } from "../core/username-rules.js";
import { databaseBytes, mostDatabaseBytes, sizeAfter } from "../import/budget.js";
import { startOwnerWrite } from "../import/owner.js";
import { refuse, refuseActive, refuseState, refuseSummary } from "../import/refusals.js";
import { listOf } from "../import/source.js";
import { hasImportKey, keyOpens, newImportKey, refuseKey } from "../import/upload-key.js";
import { MAX_DATABASE_WHILE_UPLOADING, readStart } from "../import/uploads.js";
import { changeStatements } from "./changes.js";
import { namesInPacks } from "./members.js";
import { sealSecrets } from "./secrets.js";
import { RUNS_SQL, canBeRemovedSql, checkRoom, clearShelves, closeShelves, putOnShelves, refuseMissingShelf } from "./shelves.js";
import { bytesFromHex, forgetPackedForums, shelfFrom, shelvesIn } from "./store.js";
import { wakePinned } from "./wake.js";

const MAX_ROWS_BYTES = 1_950_000; // one bound value, and D1 takes 2 MB
const MAX_NAMES = 2000;
const MAX_PLACES = 5000;
const MAX_TAGS = 50;
const MOST_POSTS = 20_000_000;
const MOST_MEMBERS = 5_000_000;
const MAX_OPEN_BYTES = 1024 * 1024;
const MAX_PINNED = 10; // each wakes up, and that costs writes
const REMOVE_PER_CALL = 200;
const MOST_FILE_PIECES = 100_000;

const isCount = (value, most) => Number.isSafeInteger(value) && value >= 0 && value <= most;

/** The forum that is filling, if this request brings its key. */
async function forumForKey(request, env) {
  await rateLimit(request, env, "write");
  const database = db(env);
  const forum = await database.prepare("SELECT * FROM packed_forums WHERE status = 'filling' ORDER BY id DESC LIMIT 1").first();
  if (!forum || !(await keyOpens(request, database, { ...parsedRow(forum.key_json), createdBy: Number(forum.created_by) }))) refuseKey();
  await assertNotBanned(env, Number(forum.created_by));
  return forum;
}

/** Only the owner, or the command with the owner's key. No limit for the owner: a big forum is hundreds of these. */
async function ownerOnly(request, env) {
  if (!hasImportKey(request)) return requireAdmin(request, env);
  const user = { id: Number((await forumForKey(request, env)).created_by), role: "admin" };
  noteStaffAction(request, user.id);
  return { user };
}

/** The same for one of the many pieces. The staff log has the start and the opening; a line for each piece would bury the rest. */
async function ownerSending(request, env) {
  const session = await ownerOnly(request, env);
  forgetStaffAction(request);
  return session;
}

const forumRow = (env, id) => db(env).prepare("SELECT * FROM packed_forums WHERE id = ?").bind(isCount(id, Number.MAX_SAFE_INTEGER) ? id : 0).first();

async function fillingForum(env, id) {
  const forum = await forumRow(env, id);
  return forum?.status === "filling" ? forum : refuseState();
}

async function start(request, env) {
  const { user, tokenHash } = await startOwnerWrite(request, env);
  const body = await readJson(request);
  const { source, communityName, oldSiteUrl } = readStart(body, [...Object.keys(BACKUPS), PAGES]);
  const engine = source === PAGES ? body.engine : source;
  if (source === PAGES && !PAGE_ENGINES.includes(engine)) refuse(400, "import_engine", "say which forum software those pages came from, or \"generic\".");
  const made = body.command === true ? await newImportKey(tokenHash) : null;
  const fileBytes = !made && isCount(body.fileBytes, Number.MAX_SAFE_INTEGER) ? body.fileBytes : 0;
  const started = await db(env).prepare(
    "INSERT INTO packed_forums (source, engine, name, old_site, created_by, created_at, file_bytes, key_json) SELECT ?, ?, ?, ?, ?, ?, ?, ? " +
      "WHERE NOT EXISTS (SELECT 1 FROM packed_forums WHERE status = 'filling') " +
      "AND NOT EXISTS (SELECT 1 FROM import_jobs WHERE status IN ('scanning', 'scanned', 'importing', 'paused')) RETURNING id",
  ).bind(source, engine, communityName, oldSiteUrl, Number(user.id), nowSeconds(), fileBytes, JSON.stringify(made?.settings ?? {})).first() ?? refuseActive();
  return json({ ok: true, id: Number(started.id), ...(made ? { key: made.key } : {}) }, 201);
}

/** The command's hello. The first file it names is the one: another can't be mixed in. */
async function attach(request, env) {
  const { id, source, name, old_site: oldSiteUrl, created_by: maker } = await forumForKey(request, env);
  noteStaffAction(request, maker);
  const { fileBytes } = await readJson(request);
  if (!isCount(fileBytes, Number.MAX_SAFE_INTEGER) || !fileBytes) refuse(400, "import_file", "that file looks empty.");
  const tied = await db(env).prepare("UPDATE packed_forums SET file_bytes = ? WHERE id = ? AND status = 'filling' AND file_bytes IN (0, ?)").bind(fileBytes, id, fileBytes).run();
  if (!wroteRow(tied)) refuse(409, "import_other_file", "that's not the file this import started with. use the same one, or cancel on the import page.");
  return json({ ok: true, id: Number(id), source, communityName: name, oldSiteUrl });
}

async function names(request, env) {
  await ownerSending(request, env);
  const asked = listOf((await readJson(request, MAX_OPEN_BYTES)).names);
  if (asked.length > MAX_NAMES || !asked.every((name) => typeof name === "string" && /^[A-Za-z0-9_]{3,24}$/.test(name))) {
    refuse(400, "import_names", "those names don't look right. reload the page and pick the file again.");
  }
  const taken = new Set((await rows(db(env).prepare("SELECT username_key FROM users WHERE username_key IN (SELECT lower(value) FROM json_each(?))")
    .bind(JSON.stringify(asked)))).map((row) => row.username_key));
  const isRefused = (name) => taken.has(name.toLowerCase()) || isAiAgentLookalike(name);
  const packed = await namesInPacks(env, asked.filter((name) => !isRefused(name)));
  const unchecked = asked.filter((name) => packed.unchecked.has(name.toLowerCase()));
  return json({ refused: asked.filter((name) => isRefused(name) || packed.taken.has(name.toLowerCase())), ...(unchecked.length ? { unchecked } : {}) });
}

/** A tag per old place, shared by places with the same name, until the forum's tags are full. */
async function tagsFor(database, places, userId) {
  const labels = new Map(places.map(({ name }) => [tagSlug(name), tagLabel(name)]));
  const wanted = [...labels].slice(0, MAX_TAGS).map(([slug, label]) => database.prepare(
    `INSERT INTO forum_tags (slug, label, created_by, created_at) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM forum_tags) < ${MAX_TAGS} ON CONFLICT(slug) DO NOTHING`,
  ).bind(slug, label, userId, nowSeconds()));
  if (wanted.length) await database.batch(wanted);
  return new Map((await rows(database.prepare("SELECT id, slug FROM forum_tags"))).map(({ id, slug }) => [slug, Number(id)]));
}

/** Gives the import its ids: one run of posts and one of members, right after the last ones used. */
const reserveStatements = (database, { id, posts, members }) => [["posts", "post", posts], ["users", "member", members]].flatMap(([table, kind, count]) => [
  database.prepare("INSERT INTO sqlite_sequence (name, seq) SELECT ?, 0 WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = ?)").bind(table, table),
  database.prepare(
    `UPDATE packed_forums SET first_${kind} = (SELECT seq FROM sqlite_sequence WHERE name = ?1) + 1, last_${kind} = (SELECT seq FROM sqlite_sequence WHERE name = ?1) + ?2 ` +
      `WHERE id = ?3 AND first_${kind} IS NULL`,
  ).bind(table, count, id),
  database.prepare(`UPDATE sqlite_sequence SET seq = MAX(seq, (SELECT last_${kind} FROM packed_forums WHERE id = ?)) WHERE name = ?`).bind(id, table),
]);

async function reserve(request, env) {
  const { user } = await ownerSending(request, env);
  const body = await readJson(request, MAX_OPEN_BYTES);
  await fillingForum(env, body.id);
  const { posts, members } = body;
  const places = listOf(body.places).slice(0, MAX_PLACES).map((place) => ({ sourceId: String(place?.sourceId ?? "").slice(0, 200), name: String(place?.name ?? "").slice(0, 200), kind: place?.kind }));
  if (!isCount(posts, MOST_POSTS) || !isCount(members, MOST_MEMBERS) || !posts || !members) {
    refuse(400, "import_empty", "there's nothing in that backup that everyone could read, so there's nothing to bring over.");
  }
  const database = db(env);
  const reserved = await database.batch(reserveStatements(database, body));
  const forum = await forumRow(env, body.id);
  const [firstPost, firstMember] = [Number(forum.first_post), Number(forum.first_member)];
  // Carrying on with another file would mix two forums' ids.
  if (Number(forum.last_post) - firstPost + 1 !== posts || Number(forum.last_member) - firstMember + 1 !== members) {
    refuse(409, "import_other_file", "that's not the file this import started with. use the same one, or cancel and start over.");
  }
  if (isCount(body.bytes, Number.MAX_SAFE_INTEGER)) await checkRoom(env, forum, body.bytes, sizeAfter(reserved));
  const tags = await tagsFor(database, places, Number(user.id));
  return json({
    firstPost, firstMember,
    places: Object.fromEntries(places.map(({ sourceId, name, kind }) => [sourceId, { board: kind === "announcements" ? "updates" : "general", tagId: tags.get(tagSlug(name)) ?? null }])),
  });
}

// How each table takes its rows. ?1 is the JSON, ?2 the forum. Rows can come
// twice (a retry), and the second changes nothing.
const range = (table, kind) => ({
  sql: `INSERT OR REPLACE INTO ${table} (first_id, last_id, data) SELECT value ->> 0, value ->> 1, unhex(value ->> 2) FROM json_each(?1), packed_forums f ` +
    `WHERE f.id = ?2 AND f.status = 'filling' AND value ->> 0 >= f.first_${kind} AND value ->> 0 <= value ->> 1 AND value ->> 1 <= f.last_${kind}`,
});
const threads = range("packed_threads", "post");
const keyed = (table, columns) => ({
  sql: `INSERT OR REPLACE INTO ${table} (forum_id, ${columns.join(", ")}, data) SELECT f.id, ${columns.map((_, at) => `value ->> ${at}`).join(", ")}, unhex(value ->> ${columns.length}) ` +
    "FROM json_each(?1), packed_forums f WHERE f.id = ?2 AND f.status = 'filling'",
});
const TABLES = Object.freeze({
  // A pack that is on a shelf stays there, even when the shelf isn't bound any more.
  threads: { sql: `${threads.sql} AND NOT EXISTS (SELECT 1 FROM packed_threads t WHERE t.first_id = value ->> 0 AND length(t.data) = 1)`, canBeOnShelf: true },
  cards: range("packed_cards", "post"),
  members: range("packed_members", "member"),
  secrets: { ...range("packed_secrets", "member"), isSecret: true },
  // Its key has no forum in it, so an id of another forum could take that one's place.
  lists: { sql: `${keyed("packed_lists", ["scope", "low_at", "low_id"]).sql} AND value ->> 2 BETWEEN f.first_post AND f.last_post` },
  links: keyed("packed_links", ["kind", "first_key"]),
  names: keyed("packed_names", ["first_key"]),
  missing: keyed("packed_missing", ["seq"]),
  pictures: keyed("packed_picture_sources", ["first_n", "last_n"]),
});

async function sealed(env, text) {
  // What is wrong stays out of the log: this is password hashes.
  const damaged = () => refuse(400, "import_piece_format", "that piece arrived damaged. try again?");
  let packs;
  try { packs = JSON.parse(text); } catch { damaged(); }
  if (!Array.isArray(packs) || !packs.every((pack) => Array.isArray(pack) && /^(?:[0-9a-f]{2})+$/i.test(pack[2]))) damaged();
  const boxes = await Promise.all(packs.map(async ([first, last, hex]) => {
    const box = await sealSecrets(env, { first, last, bytes: bytesFromHex(hex) });
    return [first, last, box.toHex?.() ?? Array.from(box, (byte) => byte.toString(16).padStart(2, "0")).join("")];
  }));
  return JSON.stringify(boxes);
}

async function takeRows(request, env) {
  await ownerSending(request, env);
  const { searchParams } = new URL(request.url);
  const table = Object.hasOwn(TABLES, searchParams.get("table") ?? "") ? TABLES[searchParams.get("table")] : refuse(400, "import_piece", "that piece doesn't fit. reload the page and pick the file again.");
  const id = Number(searchParams.get("id"));
  const sent = new TextDecoder().decode(await readLimitedBody(request, MAX_ROWS_BYTES));
  const text = table.isSecret ? await sealed(env, sent) : sent;
  const onDamage = (error) => {
    if (/malformed JSON|constraint/i.test(String(error?.message))) refuse(400, "import_piece_format", "that piece arrived damaged. try again?");
    throw error;
  };
  if (table.canBeOnShelf && shelvesIn(env).length) {
    await putOnShelves(env, id, text).catch(onDamage);
    return json({ ok: true });
  }
  const written = await db(env).prepare(table.sql).bind(text, id).run().catch(onDamage);
  if (!wroteRow(written)) {
    const forum = await fillingForum(env, id);
    const isOnShelf = table.canBeOnShelf && await db(env).prepare("SELECT 1 FROM packed_threads WHERE first_id BETWEEN ? AND ? AND length(data) = 1 LIMIT 1").bind(forum.first_post, forum.last_post).first();
    if (isOnShelf) refuseMissingShelf();
    refuseState();
  }
  const size = await databaseBytes(db(env), sizeAfter([written]));
  if (size > mostDatabaseBytes(env)) refuse(413, "import_too_big", "this backup is too big for the free database. it won't fit, sorry :(");
  return json({ ok: true });
}

/** Pictures a backup carries. `full` says the free database has no room for more: the import goes on without the rest. */
async function takeFiles(request, env) {
  await ownerSending(request, env);
  const { searchParams } = new URL(request.url);
  const [id, seq] = ["id", "seq"].map((name) => Number(searchParams.get(name)));
  if (!isCount(id, Number.MAX_SAFE_INTEGER) || !isCount(seq, MOST_FILE_PIECES) || !seq) refuse(400, "import_piece", "that piece doesn't fit. reload the page and pick the file again.");
  const bytes = await readLimitedBody(request, MAX_UPLOAD_PIECE_BYTES);
  const database = db(env);
  const written = await database.prepare("INSERT OR REPLACE INTO packed_picture_files (forum_id, seq, data) SELECT id, ?, ? FROM packed_forums WHERE id = ? AND status = 'filling'")
    .bind(seq, bytes, id).run();
  if (!wroteRow(written)) refuseState();
  if (await databaseBytes(database, sizeAfter([written])) <= MAX_DATABASE_WHILE_UPLOADING) return json({ ok: true });
  await database.prepare("DELETE FROM packed_picture_files WHERE forum_id = ? AND seq = ?").bind(id, seq).run();
  return json({ ok: true, full: true });
}

/** How many rows say where this import's pictures come from. All of them have to be here. */
async function picturePieces(database, id, wanted) {
  if (!wanted) return 0;
  const here = await database.prepare("SELECT COUNT(*) AS pieces, COALESCE(SUM(last_n - first_n + 1), 0) AS pictures FROM packed_picture_sources WHERE forum_id = ?").bind(id).first();
  if (Number(here.pictures) !== wanted) refuse(409, "import_pieces_missing", "some pieces didn't arrive. keep this page open and try again.");
  return Number(here.pieces);
}

const COUNTS = ["posts", "topics", "members", "places", "images"];

/** The counts the browser made, checked field by field. */
function summaryOf(sent) {
  const count = (value) => (isCount(value, MOST_POSTS) ? value : refuseSummary());
  const missing = Object.entries(sent?.missing ?? {}).slice(0, 50).map(([reason, n]) => [reason.slice(0, 40), count(n)]);
  return { ...Object.fromEntries(COUNTS.map((name) => [name, count(sent?.[name])])), missing: Object.fromEntries(missing) };
}

async function open(request, env) {
  const { user } = await ownerOnly(request, env);
  const body = await readJson(request, MAX_OPEN_BYTES);
  const forum = await fillingForum(env, body.id);
  const pinned = listOf(body.pinned).filter((id) => isCount(id, forum.last_post) && id >= forum.first_post).slice(0, MAX_PINNED);
  const summary = summaryOf(body.summary);
  const database = db(env);
  const runs = await rows(database.prepare(RUNS_SQL).bind(forum.first_post, forum.last_post));
  if (runs.reduce((sum, run) => sum + Number(run.posts), 0) !== summary.posts || !(await closeShelves(env, forum, runs))) refuse(409, "import_pieces_missing", "some pieces didn't arrive. keep this page open and try again.");
  const pictures = isCount(body.pictures, MOST_POSTS) ? body.pictures : 0;
  const pieces = await picturePieces(database, forum.id, pictures);
  // Before it opens, so an open forum never lacks it. The job only looks at open ones.
  if (pictures) {
    await database.prepare(
      "INSERT OR REPLACE INTO packed_picture_jobs (forum_id, total, day, used) SELECT ?1, ?2, ?3, ?4 + (SELECT COUNT(*) FROM packed_picture_files WHERE forum_id = ?1) + 1",
    ).bind(forum.id, pictures, new Date().toISOString().slice(0, 10), pieces).run();
  }
  await database.batch([
    // status is NOT NULL: opened twice at once, the second changes nothing at all.
    database.prepare("UPDATE packed_forums SET status = CASE status WHEN 'filling' THEN 'open' END, opened_at = ?, summary_json = ?, shelves_json = ?, key_json = '{}' WHERE id = ?")
      .bind(nowSeconds(), JSON.stringify(summary), JSON.stringify(runs.filter(({ shelf }) => shelf !== null).map(({ shelf, first: start, last }) => [Number(start), Number(last), shelfFrom(shelf)])), forum.id),
    dropGuestCopiesStatement(database),
    ...await changeStatements(env, [{ kind: "all" }], { bumps: true }),
  ]).catch((error) => {
    if (/NOT NULL constraint failed: packed_forums/i.test(String(error?.message))) refuseState();
    throw error;
  });
  forgetPackedForums(env);
  // The forum is open by now; a pin that didn't work is no reason to say it isn't.
  await wakePinned(env, pinned, user).catch((error) => console.error("pinning old topics failed:", error instanceof Error ? error.message : "unknown"));
  return json({ ok: true });
}

const REMOVALS = [
  ["packed_threads", "first_id", "post"], ["packed_cards", "first_id", "post"], ["packed_members", "first_id", "member"], ["packed_secrets", "first_id", "member"],
  ["packed_pictures", "post_id", "post"], ["packed_shelf_moves", "first_id", "post"],
];

/** The triggers behind a legal hold (0129) guard ordinary rows; a pack holds many people's posts at once. */
async function refuseHeld(database, forum) {
  const held = await database.prepare(
    "SELECT 1 FROM legal_holds WHERE (target_kind = 'post' AND target_id BETWEEN ?1 AND ?2) OR (target_kind = 'user' AND target_id BETWEEN ?3 AND ?4) LIMIT 1",
  ).bind(forum.first_post ?? 0, forum.last_post ?? 0, forum.first_member ?? 0, forum.last_member ?? 0).first();
  if (held) refuse(409, "legal_hold", "something from this old forum is on legal hold, so it has to stay for now. lift the hold first, then take it out.");
}

async function remove(request, env) {
  await startOwnerWrite(request, env);
  const { id } = await readJson(request);
  const forum = await forumRow(env, id);
  if (!forum) refuseState();
  const database = db(env);
  await refuseHeld(database, forum);
  // Only the first of these requests takes anything away from visitors, and only that one is worth a line in the staff log.
  await database.batch([
    database.prepare("UPDATE packed_forums SET status = 'removing' WHERE id = ?").bind(id),
    ...(forum.status === "open" ? [dropGuestCopiesStatement(database), ...await changeStatements(env, [{ kind: "all" }], { bumps: true })] : []),
  ]);
  forgetPackedForums(env);
  if (forum.status === "removing") forgetStaffAction(request);
  // Shelves first: the rows here say on which ones there is something.
  const isOnShelves = await clearShelves(env, forum, REMOVE_PER_CALL);
  const gone = await database.batch([
    ...REMOVALS.map(([table, column, kind]) => database.prepare(
      `DELETE FROM ${table} WHERE ${column} IN (SELECT ${column} FROM ${table} WHERE ${column} BETWEEN ? AND ? ${table === "packed_threads" ? `AND ${canBeRemovedSql(env)} ` : ""}LIMIT ${REMOVE_PER_CALL})`,
    ).bind(forum[`first_${kind}`] ?? 0, forum[`last_${kind}`] ?? 0)),
    ...["packed_lists", "packed_links", "packed_names", "packed_missing", "packed_picture_sources", "packed_picture_files", "packed_picture_jobs"].map((table) => database.prepare(`DELETE FROM ${table} WHERE forum_id = ?`).bind(id)),
  ]);
  const left = isOnShelves || gone.slice(0, REMOVALS.length).some((result) => Number(result.meta?.changes) >= REMOVE_PER_CALL);
  if (!left) {
    const removed = await database.prepare("DELETE FROM packed_forums WHERE id = ? AND NOT EXISTS (SELECT 1 FROM packed_threads WHERE first_id BETWEEN first_post AND last_post)").bind(id).run();
    if (!wroteRow(removed)) refuseMissingShelf();
  }
  return json({ ok: true, left });
}

const picturesOf = (job) => job && {
  total: Number(job.total), tried: Number(job.next_n) - 1, brought: Number(job.brought), missing: parsedRow(job.missing_json),
  waitingForScanner: Number(job.is_waiting) === 1, done: Number(job.is_done) === 1,
};

async function status(request, env) {
  await requireAdmin(request, env, false);
  const found = await rows(db(env).prepare("SELECT id, source, name, old_site, status, created_at, opened_at, file_bytes, summary_json FROM packed_forums ORDER BY id DESC LIMIT 20"));
  const jobs = new Map((await rows(db(env).prepare("SELECT * FROM packed_picture_jobs"))).map((job) => [Number(job.forum_id), job]));
  return json({ forums: found.map((row) => ({
    id: Number(row.id), source: row.source, name: row.name, oldSiteUrl: row.old_site, status: row.status, fileBytes: Number(row.file_bytes),
    createdAt: Number(row.created_at), openedAt: row.opened_at === null ? null : Number(row.opened_at), summary: parsedRow(row.summary_json),
    pictures: picturesOf(jobs.get(Number(row.id))) ?? null,
  })) });
}

const MISSING_PER_ANSWER = 5;

/** The list of what couldn't come, still packed: the owner's browser unzips it. */
async function missing(request, env) {
  await requireAdmin(request, env, false);
  const { searchParams } = new URL(request.url);
  const found = await rows(db(env).prepare(`SELECT seq, hex(data) AS data FROM packed_missing WHERE forum_id = ? AND seq > ? ORDER BY seq LIMIT ${MISSING_PER_ANSWER}`)
    .bind(Number(searchParams.get("id")) || 0, Number(searchParams.get("after")) || 0));
  return json({ pieces: found.map(({ data }) => data), next: found.length === MISSING_PER_ANSWER ? Number(found.at(-1).seq) : null });
}

export const handlePackedUploadRoutes = routesFrom([
  { path: /^\/api\/admin\/import\/packed\/start$/, POST: start },
  { path: /^\/api\/admin\/import\/packed\/attach$/, POST: attach },
  { path: /^\/api\/admin\/import\/packed\/missing$/, GET: missing },
  { path: /^\/api\/admin\/import\/packed\/names$/, POST: names },
  { path: /^\/api\/admin\/import\/packed\/reserve$/, POST: reserve },
  { path: /^\/api\/admin\/import\/packed\/rows$/, PUT: takeRows },
  { path: /^\/api\/admin\/import\/packed\/files$/, PUT: takeFiles },
  { path: /^\/api\/admin\/import\/packed\/open$/, POST: open },
  { path: /^\/api\/admin\/import\/packed\/remove$/, POST: remove },
  { path: /^\/api\/admin\/import\/packed\/status$/, GET: status },
]);
