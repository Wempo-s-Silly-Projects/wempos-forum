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
//   POST /api/admin/import/packed/start    { source, communityName, oldSiteUrl?, fileBytes, consent }
//   POST /api/admin/import/packed/names    { names }          the ones that can't be had
//   POST /api/admin/import/packed/reserve  { id, posts, members, places }
//   PUT  /api/admin/import/packed/rows?id=&table=              [[...], ...]
//   PUT  /api/admin/import/packed/files?id=&seq=               pictures out of a Discourse backup, one after another
//   POST /api/admin/import/packed/open     { id, summary, pinned, pictures }
//   POST /api/admin/import/packed/remove   { id }             again until left is false
//   GET  /api/admin/import/packed/status
import { tagLabel, tagSlug } from "../../public/js/import-readers/names.js";
import { MAX_UPLOAD_PIECE_BYTES } from "../../public/js/import-readers/upload-format.js";
import { requireAdmin } from "../core/auth.js";
import { db, nowSeconds, parsedRow, rows, wroteRow } from "../core/db.js";
import { dropGuestCopies } from "../core/edge-cache.js";
import { json, readJson, readLimitedBody } from "../core/http.js";
import { routesFrom } from "../core/routes.js";
import { isAiAgentLookalike } from "../core/username-rules.js";
import { MAX_DATABASE_BYTES, databaseBytes, sizeAfter } from "../import/budget.js";
import { startOwnerWrite } from "../import/owner.js";
import { refuse, refuseActive, refuseState, refuseSummary } from "../import/refusals.js";
import { listOf } from "../import/source.js";
import { MAX_DATABASE_WHILE_UPLOADING, readStart } from "../import/uploads.js";
import { bytesFromHex, forgetPackedForums } from "./store.js";
import { sealSecrets } from "./secrets.js";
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

// Only the owner. No rate limit on these: a big forum is hundreds of them.
const ownerOnly = (request, env) => requireAdmin(request, env);

const forumRow = (env, id) => db(env).prepare("SELECT * FROM packed_forums WHERE id = ?").bind(isCount(id, Number.MAX_SAFE_INTEGER) ? id : 0).first();

async function fillingForum(env, id) {
  const forum = await forumRow(env, id);
  return forum?.status === "filling" ? forum : refuseState();
}

async function start(request, env) {
  const { user } = await startOwnerWrite(request, env);
  const body = await readJson(request);
  const { source, communityName, oldSiteUrl } = readStart(body);
  const made = await db(env).prepare(
    "INSERT INTO packed_forums (source, engine, name, old_site, created_by, created_at, file_bytes) SELECT ?, ?, ?, ?, ?, ?, ? " +
      "WHERE NOT EXISTS (SELECT 1 FROM packed_forums WHERE status = 'filling') " +
      "AND NOT EXISTS (SELECT 1 FROM import_jobs WHERE status IN ('scanning', 'scanned', 'importing', 'paused')) RETURNING id",
  ).bind(source, source, communityName, oldSiteUrl, Number(user.id), nowSeconds(), isCount(body.fileBytes, Number.MAX_SAFE_INTEGER) ? body.fileBytes : 0).first();
  return json({ ok: true, id: made ? Number(made.id) : refuseActive() }, 201);
}

async function names(request, env) {
  await ownerOnly(request, env);
  const asked = listOf((await readJson(request, MAX_OPEN_BYTES)).names);
  if (asked.length > MAX_NAMES || !asked.every((name) => typeof name === "string" && /^[A-Za-z0-9_]{3,24}$/.test(name))) {
    refuse(400, "import_names", "those names don't look right. reload the page and pick the file again.");
  }
  const taken = new Set((await rows(db(env).prepare("SELECT username_key FROM users WHERE username_key IN (SELECT lower(value) FROM json_each(?))")
    .bind(JSON.stringify(asked)))).map((row) => row.username_key));
  return json({ refused: asked.filter((name) => taken.has(name.toLowerCase()) || isAiAgentLookalike(name)) });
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
  const { user } = await ownerOnly(request, env);
  const body = await readJson(request, MAX_OPEN_BYTES);
  await fillingForum(env, body.id);
  const { posts, members } = body;
  const places = listOf(body.places).slice(0, MAX_PLACES).map((place) => ({ sourceId: String(place?.sourceId ?? "").slice(0, 200), name: String(place?.name ?? "").slice(0, 200), kind: place?.kind }));
  if (!isCount(posts, MOST_POSTS) || !isCount(members, MOST_MEMBERS) || !posts || !members) {
    refuse(400, "import_empty", "there's nothing in that backup that everyone could read, so there's nothing to bring over.");
  }
  const database = db(env);
  await database.batch(reserveStatements(database, body));
  const forum = await forumRow(env, body.id);
  const [firstPost, firstMember] = [Number(forum.first_post), Number(forum.first_member)];
  // Carrying on with another file would mix two forums' ids.
  if (Number(forum.last_post) - firstPost + 1 !== posts || Number(forum.last_member) - firstMember + 1 !== members) {
    refuse(409, "import_other_file", "that's not the file this import started with. use the same one, or cancel and start over.");
  }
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
    `WHERE f.id = ?2 AND f.status = 'filling' AND value ->> 0 >= f.first_${kind} AND value ->> 1 <= f.last_${kind}`,
});
const keyed = (table, columns) => ({
  sql: `INSERT OR REPLACE INTO ${table} (forum_id, ${columns.join(", ")}, data) SELECT f.id, ${columns.map((_, at) => `value ->> ${at}`).join(", ")}, unhex(value ->> ${columns.length}) ` +
    "FROM json_each(?1), packed_forums f WHERE f.id = ?2 AND f.status = 'filling'",
});
const TABLES = Object.freeze({
  threads: range("packed_threads", "post"),
  cards: range("packed_cards", "post"),
  members: range("packed_members", "member"),
  secrets: { ...range("packed_secrets", "member"), isSecret: true },
  lists: keyed("packed_lists", ["scope", "low_at", "low_id"]),
  links: keyed("packed_links", ["kind", "first_key"]),
  names: keyed("packed_names", ["first_key"]),
  missing: keyed("packed_missing", ["seq"]),
  pictures: keyed("packed_picture_sources", ["first_n", "last_n"]),
});

async function sealed(env, text) {
  const packs = JSON.parse(text);
  const boxes = await Promise.all(packs.map(async ([first, last, hex]) => {
    const box = await sealSecrets(env, { first, last, bytes: bytesFromHex(hex) });
    return [first, last, box.toHex?.() ?? Array.from(box, (byte) => byte.toString(16).padStart(2, "0")).join("")];
  }));
  return JSON.stringify(boxes);
}

async function takeRows(request, env) {
  await ownerOnly(request, env);
  const { searchParams } = new URL(request.url);
  const table = Object.hasOwn(TABLES, searchParams.get("table") ?? "") ? TABLES[searchParams.get("table")] : refuse(400, "import_piece", "that piece doesn't fit. reload the page and pick the file again.");
  const id = Number(searchParams.get("id"));
  const sent = new TextDecoder().decode(await readLimitedBody(request, MAX_ROWS_BYTES));
  const text = table.isSecret ? await sealed(env, sent) : sent;
  const written = await db(env).prepare(table.sql).bind(text, id).run().catch((error) => {
    if (/malformed JSON|constraint/i.test(String(error?.message))) refuse(400, "import_piece_format", "that piece arrived damaged. try again?");
    throw error;
  });
  if (!wroteRow(written)) refuseState();
  const size = await databaseBytes(db(env), sizeAfter([written]));
  if (size > MAX_DATABASE_BYTES) refuse(413, "import_too_big", "this backup is too big for the free database. it won't fit, sorry :(");
  return json({ ok: true });
}

/** Pictures a backup carries. `full` says the free database has no room for more: the import goes on without the rest. */
async function takeFiles(request, env) {
  await ownerOnly(request, env);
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
  const here = await database.prepare("SELECT COALESCE(SUM(last_id - first_id + 1), 0) AS posts FROM packed_threads WHERE first_id BETWEEN ? AND ?")
    .bind(forum.first_post, forum.last_post).first();
  if (Number(here.posts) !== summary.posts) refuse(409, "import_pieces_missing", "some pieces didn't arrive. keep this page open and try again.");
  const pictures = isCount(body.pictures, MOST_POSTS) ? body.pictures : 0;
  const pieces = await picturePieces(database, forum.id, pictures);
  // Before it opens, so an open forum never lacks it. The job only looks at open ones.
  if (pictures) {
    await database.prepare(
      "INSERT OR REPLACE INTO packed_picture_jobs (forum_id, total, day, used) SELECT ?1, ?2, ?3, ?4 + (SELECT COUNT(*) FROM packed_picture_files WHERE forum_id = ?1) + 1",
    ).bind(forum.id, pictures, new Date().toISOString().slice(0, 10), pieces).run();
  }
  const opened = await database.prepare("UPDATE packed_forums SET status = 'open', opened_at = ?, summary_json = ? WHERE id = ? AND status = 'filling'")
    .bind(nowSeconds(), JSON.stringify(summary), forum.id).run();
  if (!wroteRow(opened)) refuseState();
  forgetPackedForums(env);
  // The forum is open by now; a pin that didn't work is no reason to say it isn't.
  await wakePinned(env, pinned, user).catch((error) => console.error("pinning old topics failed:", error instanceof Error ? error.message : "unknown"));
  await dropGuestCopies(database);
  return json({ ok: true });
}

const REMOVALS = [
  ["packed_threads", "first_id", "post"], ["packed_cards", "first_id", "post"], ["packed_members", "first_id", "member"], ["packed_secrets", "first_id", "member"],
  ["packed_pictures", "post_id", "post"],
];

async function remove(request, env) {
  await startOwnerWrite(request, env);
  const { id } = await readJson(request);
  const forum = await forumRow(env, id);
  if (!forum) refuseState();
  const database = db(env);
  await database.prepare("UPDATE packed_forums SET status = 'removing' WHERE id = ?").bind(id).run();
  forgetPackedForums(env);
  await dropGuestCopies(database);
  const gone = await database.batch([
    ...REMOVALS.map(([table, column, kind]) => database.prepare(
      `DELETE FROM ${table} WHERE ${column} IN (SELECT ${column} FROM ${table} WHERE ${column} BETWEEN ? AND ? LIMIT ${REMOVE_PER_CALL})`,
    ).bind(forum[`first_${kind}`] ?? 0, forum[`last_${kind}`] ?? 0)),
    ...["packed_lists", "packed_links", "packed_names", "packed_missing", "packed_picture_sources", "packed_picture_files", "packed_picture_jobs"].map((table) => database.prepare(`DELETE FROM ${table} WHERE forum_id = ?`).bind(id)),
  ]);
  const left = gone.slice(0, REMOVALS.length).some((result) => Number(result.meta?.changes) >= REMOVE_PER_CALL);
  if (!left) await database.prepare("DELETE FROM packed_forums WHERE id = ?").bind(id).run();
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

export const handlePackedUploadRoutes = routesFrom([
  { path: /^\/api\/admin\/import\/packed\/start$/, POST: start },
  { path: /^\/api\/admin\/import\/packed\/names$/, POST: names },
  { path: /^\/api\/admin\/import\/packed\/reserve$/, POST: reserve },
  { path: /^\/api\/admin\/import\/packed\/rows$/, PUT: takeRows },
  { path: /^\/api\/admin\/import\/packed\/files$/, PUT: takeFiles },
  { path: /^\/api\/admin\/import\/packed\/open$/, POST: open },
  { path: /^\/api\/admin\/import\/packed\/remove$/, POST: remove },
  { path: /^\/api\/admin\/import\/packed\/status$/, GET: status },
]);
