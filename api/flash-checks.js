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

// Moving pictures and dangerous flashing (docs/flash-check.md). A picture only
// moves once the flash check said it may; until then, and when it's over the
// limit, everybody gets its first frame. Taking that frame out is cutting
// bytes. The measuring is too much work for the Worker, so a signed-in staff
// member's browser does it (public/js/desk/flash-checks.js).
//   GET  /api/admin/flash-checks         approved pictures nobody checked, and the held ones
//   POST /api/admin/flash-checks         what a browser measured
//   POST /api/admin/flash-checks/wrong   staff: this one was held by mistake
import { RULE_VERSION } from "../public/js/shared/flash-rule.js";
import { stillOf } from "../public/js/shared/moving-picture.js";
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError, fail, json, readJson, securityHeaders } from "./core/http.js";
import { PRIVATE_PICTURE, imageResponse } from "./core/images.js";
import { routesFrom } from "./core/routes.js";
import { hasClockTables } from "./removal-clock.js";

const PAGE = 50;
const WEEK = 7 * 86_400;
const FOREVER = "public, max-age=31536000, immutable";
// Short, so a picture moves soon after its check.
const SOON = "public, max-age=300";

// ---- may it move? -----------------------------------------------------------------

const ready = new WeakSet();

/** Until migration 0410 is in, nothing is checked and every picture moves like before. */
export async function hasFlashTable(env) {
  if (ready.has(env.FORUM_DB)) return true;
  try {
    await db(env).prepare("SELECT rule FROM flash_checks WHERE 0 LIMIT 1").first();
    ready.add(env.FORUM_DB);
    return true;
  } catch (error) {
    if (!/no such table/i.test(String(error?.message ?? error))) throw error;
    return false;
  }
}

/** The name a picture on a post has in flash_checks. */
export const attachmentKeySql = (table) => `COALESCE(NULLIF(${table}.hash, ''), 'attachment:' || ${table}.id)`;

/** SQL for what the check said about a picture: its verdict (or another column), null when nobody checked it. */
export const flashSql = async (env, key, column = "verdict") => (await hasFlashTable(env)
  ? `(SELECT f.${column} FROM flash_checks f WHERE f.picture = ${key} AND f.rule = ${RULE_VERSION})`
  : column === "verdict" ? "'clear'" : "NULL");

/**
 * Does it go out moving? Never with ?still=1: member styles can make a picture
 * bigger or stronger than what was measured. A small flashing part is allowed,
 * but two of them side by side may not be, so where `withSmall` says so one
 * moves for a page that keeps count (?small=1).
 */
export function mayMove(verdict, url, { withSmall = false } = {}) {
  if (url.searchParams.get("still") === "1") return false;
  return verdict === "clear" || (withSmall && verdict === "small" && url.searchParams.get("small") === "1");
}

/** A picture's version, as it stands in its address: a still has one of its own, so no browser keeps showing the old one. */
export const shownVersion = (version, verdict) => (verdict === "clear" ? version : `${version}-${verdict ?? "still"}`);

/** What a page has to say about it: "held", "small", "unchecked" (a still for now) or null. */
export function flashNote(verdict, mime) {
  if (verdict === "held" || verdict === "small") return verdict;
  // Most PNG and WebP pictures don't move, and we don't know which ones do.
  return verdict !== "clear" && mime === "image/gif" ? "unchecked" : null;
}

/** An image reply: the picture itself, or only its first frame. */
export function shownPicture(bytes, mime, moves, cacheControl = FOREVER) {
  const shown = moves ? bytes : stillOf(bytes);
  if (!shown) return null;
  const isWhole = shown.length === bytes.length;
  return imageResponse(shown, mime, isWhole || cacheControl !== FOREVER ? cacheControl : SOON);
}

/** ?raw=1: the bytes as they are, to measure or to keep. A download, so no browser plays them. */
export function rawPicture(bytes) {
  const headers = securityHeaders();
  headers.set("Content-Type", "application/octet-stream");
  headers.set("Content-Disposition", 'attachment; filename="picture"');
  headers.set("Cache-Control", PRIVATE_PICTURE);
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(bytes, { status: 200, headers });
}

// ---- what a browser measured --------------------------------------------------------

const VERDICTS = new Set(["clear", "small", "held", "unreadable"]);
const UUID = /^[0-9a-f-]{36}$/;
const NUMBER = /^\d{1,12}$/;

/** "gif:<id>" and the like to its name in flash_checks, or null when there's no such picture. */
async function keyOf(env, picture) {
  const [kind, id, version] = String(picture).split(":");
  const find = (sql, ...values) => db(env).prepare(sql).bind(...values).first("key");
  if (kind === "attachment" && UUID.test(id)) return find(`SELECT ${attachmentKeySql("attachments")} AS key FROM attachments WHERE id = ?`, id);
  if (kind === "gif" && UUID.test(id)) return find("SELECT hash AS key FROM gifs WHERE id = ?", id);
  if (kind === "emoji" && NUMBER.test(id)) return find("SELECT hash AS key FROM community_emoji WHERE id = ?", Number(id));
  if (kind === "avatar" && NUMBER.test(id) && version) {
    return find("SELECT 'avatar:' || id || ':' || ?2 AS key FROM users WHERE id = ?1 AND ?2 IN (avatar_version, pending_avatar_version)", Number(id), version);
  }
  return null;
}

const tooOld = () => { throw new HttpError(400, "that flash check didn't come through right. reload the page and it runs again."); };
const amount = (value, most) => (Number.isFinite(value) && value >= 0 && value <= most ? value : tooOld());

async function startStaffWrite(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  if (!await hasFlashTable(env)) throw new HttpError(503, "the flash check isn't switched on here yet.");
  const body = await readJson(request);
  return { body, key: await keyOf(env, body.picture) ?? fail(404, "attachment_not_found") };
}

async function save(request, env) {
  const { body, key } = await startStaffWrite(request, env);
  // A page from before an update measures by an older rule.
  if (body.rule !== RULE_VERSION || !VERDICTS.has(body.verdict)) tooOld();
  // Under one rule an answer can only get stricter, so nobody can talk a held one free.
  await db(env).prepare(
    "INSERT INTO flash_checks (picture, verdict, general, red, area, share, rule, checked_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) " +
      "ON CONFLICT(picture) DO UPDATE SET verdict = excluded.verdict, general = excluded.general, red = excluded.red, area = excluded.area, " +
      "share = excluded.share, rule = excluded.rule, checked_at = excluded.checked_at, wrong_at = NULL " +
      "WHERE flash_checks.rule < excluded.rule OR (excluded.verdict = 'held' AND flash_checks.verdict <> 'held')",
  ).bind(key, body.verdict, amount(body.general, 1000), amount(body.red, 1000), Math.round(amount(body.area, 1e9)), amount(body.share, 1), RULE_VERSION, nowSeconds()).run();
  return json({ saved: true });
}

async function sayWrong(request, env) {
  const { key } = await startStaffWrite(request, env);
  const said = await db(env).prepare("UPDATE flash_checks SET wrong_at = ? WHERE picture = ? AND verdict = 'held' AND wrong_at IS NULL")
    .bind(nowSeconds(), key).run();
  return json({ saved: wroteRow(said) });
}

// ---- the staff list --------------------------------------------------------------------

// One picture can be on many posts and in the gallery. MIN() takes the same
// place for its name and its address: both sort the same way.
/** Every approved picture that can move, with its name in flash_checks. Waiting and reported ones are left alone. */
async function approvedSql(env) {
  const moving = "IN ('image/gif', 'image/png', 'image/webp')";
  const reported = "SELECT 1 FROM reports r WHERE r.status = 'open' AND r.post_id = a.post_id";
  const all =
    `SELECT 'attachment:' || a.id AS picture, ${attachmentKeySql("a")} AS key, '/api/attachments/' || a.id AS url, a.mime, a.created_at AS at ` +
      `FROM attachments a WHERE a.status = 'approved' AND a.mime ${moving} AND NOT EXISTS (${reported}) ` +
    `UNION ALL SELECT 'gif:' || id, hash, '/api/gifs/' || id, mime, created_at FROM gifs WHERE status = 'approved' AND mime ${moving} ` +
    `UNION ALL SELECT 'emoji:' || id, hash, '/api/emoji/i/' || id, mime, created_at FROM community_emoji WHERE status = 'approved' AND mime ${moving} ` +
    "UNION ALL SELECT 'avatar:' || id || ':' || avatar_version, 'avatar:' || id || ':' || avatar_version, '/api/avatars/' || id, avatar_mime, avatar_updated_at " +
      "FROM users WHERE avatar_mime " + moving + " AND avatar_version IS NOT NULL AND pending_avatar_mime IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM profile_reports r WHERE r.profile_user_id = users.id AND r.status = 'open')";
  const shutOut = ["revoked_attachment_hashes r WHERE r.hash", "ncii_hashes r WHERE r.hash",
    ...(await hasClockTables(env) ? ["removal_targets r WHERE r.image_key", "removal_suspects r WHERE r.image_key"] : [])]
    .map((where) => `NOT EXISTS (SELECT 1 FROM ${where} = p.key)`).join(" AND ");
  return `(SELECT p.* FROM (${all}) p WHERE ${shutOut})`;
}

async function list(request, env) {
  await requireStaff(request, env, false);
  if (!await hasFlashTable(env)) return json({ ready: false, left: 0, pictures: [], held: [], week: { held: 0, wrong: 0 } });
  const approved = await approvedSql(env);
  const unchecked = `FROM ${approved} p WHERE NOT EXISTS (SELECT 1 FROM flash_checks f WHERE f.picture = p.key AND f.rule = ${RULE_VERSION})`;
  const [left, next, held, week] = await db(env).batch([
    db(env).prepare(`SELECT COUNT(DISTINCT key) AS n ${unchecked}`),
    db(env).prepare(`SELECT MIN(picture) AS picture, MIN(url) AS url ${unchecked} GROUP BY key ORDER BY MAX(at) DESC LIMIT ${PAGE}`),
    db(env).prepare(
      "SELECT MIN(p.picture) AS picture, MIN(p.url) AS url, f.general, f.red, f.area, f.share, f.checked_at, f.wrong_at FROM flash_checks f " +
        `JOIN ${approved} p ON p.key = f.picture WHERE f.verdict = 'held' AND f.rule = ${RULE_VERSION} GROUP BY f.picture ORDER BY f.checked_at DESC LIMIT ${PAGE}`,
    ),
    db(env).prepare("SELECT COUNT(*) AS held, COUNT(wrong_at) AS wrong FROM flash_checks WHERE verdict = 'held' AND checked_at > ?").bind(nowSeconds() - WEEK),
  ]);
  return json({
    ready: true,
    left: Number(left.results[0].n),
    pictures: next.results.map(({ picture, url }) => ({ picture, url })),
    held: held.results.map(({ checked_at: checkedAt, wrong_at: wrongAt, ...row }) => ({ ...row, checkedAt: isoTime(checkedAt), wrong: wrongAt !== null })),
    week: { held: Number(week.results[0].held), wrong: Number(week.results[0].wrong) },
  });
}

export const handleFlashCheckRoutes = routesFrom([
  { path: /^\/api\/admin\/flash-checks$/, GET: list, POST: save, strict: true },
  { path: /^\/api\/admin\/flash-checks\/wrong$/, POST: sayWrong, strict: true },
]);
