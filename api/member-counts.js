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

// How much every member wrote and got: the numbers behind the leaderboard, the
// member directory and the about page. Only what a guest could find counts:
// the whole chain public, no banned authors, nothing in an unlisted thread.
//
// Counting reads every post and every reaction. A small forum does that when
// somebody asks, and shares the result for five minutes. On a big one (100,000
// posts) a few of those counts use up D1's free daily allowance, so there the
// scheduled job counts once in a while and stores the numbers in
// site_settings. The bigger the forum, the older they may get.
//
// Only the numbers get old. Who may be on a list (bans, hidden profiles, kid
// accounts, blocks) is asked every time, with membersShownTo.
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, nowSeconds, rows } from "./core/db.js";
import { EDGE_TEXT_TTL_SECONDS, edgeCachedJson, edgeCachedText } from "./core/edge-cache.js";
import { NOT_KID_SQL } from "./core/kid-limits.js";
import { hiddenProfileSql } from "./core/post-flags.js";
import { isStaffViewer } from "./core/roles.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { packedTotals } from "./packed/lists.js";
import { hasPackedForums } from "./packed/store.js";
import { publicFaceSql } from "./user-summary.js";

const DAY = 86_400;
export const PERIOD_SECONDS = Object.freeze({ all: 0, year: 365 * DAY, month: 30 * DAY, week: 7 * DAY });
const PERIODS = Object.keys(PERIOD_SECONDS);
/** A like is a reaction, but your own likes on your own posts aren't likes here. Their order is the stored order. */
const NUMBERS = Object.freeze(["threads", "replies", "reactions", "likes_received", "likes_given"]);

// What the job stores in site_settings: when it counted, everybody's numbers
// (one row for each thousand member ids, so none gets near D1's 2 MB), and for
// each period the members near the top of any order.
const PREFIX = "member_counts.";
const STAMP_KEY = PREFIX + "at";
const PART_PREFIX = PREFIX + "part.";
const TOP_PREFIX = PREFIX + "top.";
const MEMBERS_PER_PART = 1000;
/** This many of every order can be had without reading everybody (`top`). */
export const TOP_MEMBERS = 501;
// "/" is the character right after ".".
const under = (prefix) => `key >= '${prefix}' AND key < '${prefix.slice(0, -1)}/'`;

// How old the numbers may get, per post or reaction there is: 750 of them are
// good for the five minutes of an ordinary copy, 250,000 for about 28 hours.
const SECONDS_PER_ROW = 0.4;

const IS_LIKE = "r.value = 'like' AND r.user_id <> p.author_id";
const countIf = (condition, start, at) => `COUNT(CASE WHEN ${condition} AND ${at} >= ${start} THEN 1 END)`;
const NOT_BANNED = `NOT ${ACTIVE_BAN_SQL("r.user_id")}`;

/**
 * (uid, n0, n1, ...) for every member, those who did nothing too, with NUMBERS
 * once for each start (the oldest start first).
 *
 * Every row a query touches is billed, so this walks over the posts and their
 * reactions once, grouped by author (a post with three reactions comes by three
 * times, hence DISTINCT). Who gave the likes is kept on the way as a list of
 * numbers, member id times the starts plus the latest start the like is in, and
 * added up by giver after. D1 holds a list of about 280,000 likes for one author.
 */
function countSql(starts) {
  const latest = `CASE ${starts.map((start, i) => `WHEN r.created_at >= ${start} THEN ${i}`).toReversed().join(" ")} END`;
  const written = starts.flatMap((start) => [
    `COUNT(DISTINCT CASE WHEN p.parent_id IS NULL AND p.created_at >= ${start} THEN p.id END)`,
    `COUNT(DISTINCT CASE WHEN p.parent_id IS NOT NULL AND p.created_at >= ${start} THEN p.id END)`,
    countIf("r.user_id IS NOT NULL", start, "r.created_at"), countIf(IS_LIKE, start, "r.created_at"), "0",
  ]);
  const names = written.map((_, i) => `n${i}`);
  const given = starts.map((_, i) => `0, 0, 0, 0, SUM(g.value % ${starts.length} >= ${i})`).join(", ");
  return `WITH walk AS MATERIALIZED (SELECT p.author_id AS uid, ${written.map((sum, i) => `${sum} AS n${i}`).join(", ")}, ` +
      `json_group_array(r.user_id * ${starts.length} + ${latest}) FILTER (WHERE ${IS_LIKE} AND r.created_at >= ${starts[0]}) AS likes ` +
      `FROM posts p LEFT JOIN reactions r ON r.post_id = p.id AND ${NOT_BANNED} WHERE ${publicFaceSql("p")} GROUP BY p.author_id) ` +
    `SELECT uid, ${names.map((name) => `SUM(${name}) AS ${name}`).join(", ")} FROM (SELECT uid, ${names.join(", ")} FROM walk ` +
      `UNION ALL SELECT g.value / ${starts.length}, ${given} FROM walk, json_each(walk.likes) g GROUP BY 1 ` +
      `UNION ALL SELECT id, ${names.map(() => 0).join(", ")} FROM users) GROUP BY uid`;
}

// One stored member (m) is [id, then NUMBERS for each of PERIODS]; at the top it's [id, then NUMBERS].
const membersIn = (where) => `(SELECT value FROM site_settings WHERE ${where}) s, json_each(s.value) m`;
const STORED_MEMBERS = membersIn(under(PART_PREFIX));
const field = (i) => `json_extract(m.value, '$[${i}]')`;
const stored = (period, number) => field(1 + PERIODS.indexOf(period) * NUMBERS.length + NUMBERS.indexOf(number));

// The about page's numbers, and where each comes from.
const TOTALS = Object.freeze([
  ["topics", "all", "threads"], ["topicsWeek", "week", "threads"], ["replies", "all", "replies"], ["repliesWeek", "week", "replies"],
]);
const MEMBERS_SQL = `(SELECT COUNT(*) FROM users u WHERE u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")})`;

const startOf = (period, now) => (PERIOD_SECONDS[period] ? now - PERIOD_SECONDS[period] : 0);

// ---- the scheduled job -----------------------------------------------------------

const SIZE_SQL = "SELECT (SELECT COALESCE(MAX(id), 0) FROM posts) + (SELECT COALESCE(MAX(rowid), 0) FROM reactions) AS size, " +
  "(SELECT value FROM site_settings WHERE key = ?) AS stamp";

const readStamp = (text) => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
};

const numbersOf = (period) => `SELECT ${field(0)} AS uid, ${NUMBERS.map((name) => `${stored(period, name)} AS ${name}`).join(", ")} FROM ${STORED_MEMBERS}`;

// Sorting everybody by each number would touch every member a dozen times.
// Instead one look finds, for each number, the highest of these bars that enough
// members reach, and a second look keeps whoever reaches one. A few too many
// are fine, the pages sort them.
const didSomething = (table = "") => ["threads", "replies", "likes_received", "likes_given"].map((name) => table + name).join(" + ") + " > 0";
/** Who a list for a period is about. */
export const DID_SOMETHING = didSomething();
const BARS = Object.freeze([1000, 500, 200, 100, 70, 50, 35, 25, 18, 13, 10, 8, 6, 5, 4, 3, 2]);

function topSql(period) {
  const all = period === "all";
  const columns = NUMBERS.map((name) => "c." + name).join(", ");
  const bar = (name) => `CASE ${BARS.map((n) => `WHEN SUM(${name} >= ${n}) >= ${TOP_MEMBERS} THEN ${n}`).join(" ")} ELSE 1 END AS ${name}`;
  // When not enough members have any, the ones with zero follow by id, so the
  // lowest ids are in too: twice as many, because the others may be among them.
  // In a period only who did something is listed, so there it's their ids.
  const low = `(SELECT uid FROM (${numbersOf(period)})${all ? "" : ` WHERE ${DID_SOMETHING}`} ORDER BY uid LIMIT 1 OFFSET ${2 * TOP_MEMBERS})`;
  const newest = `c.uid IN (SELECT id FROM users ORDER BY created_at DESC, id LIMIT ${TOP_MEMBERS})`;
  return `INSERT INTO site_settings (key, value, updated_at) SELECT '${TOP_PREFIX}${period}', json_group_array(json_array(c.uid, ${columns})), ? ` +
    `FROM (SELECT ${NUMBERS.map(bar).join(", ")}, COALESCE(${low}, (SELECT MAX(id) FROM users)) AS low FROM (${numbersOf(period)})) bars ` +
    `CROSS JOIN (${numbersOf(period)}) c WHERE ${NUMBERS.map((name) => `c.${name} >= bars.${name}`).join(" OR ")} OR ` +
    (all ? `c.uid <= bars.low OR ${newest}` : `(c.uid <= bars.low AND ${didSomething("c.")})`);
}

/** Counts everybody again when the stored numbers are too old for this forum's size. Says whether it did. */
export async function refreshMemberCounts(env, now = nowSeconds()) {
  const database = db(env);
  const { size, stamp } = await database.prepare(SIZE_SQL).bind(STAMP_KEY).first();
  const maxAge = Number(size) * SECONDS_PER_ROW;
  const drop = database.prepare(`DELETE FROM site_settings WHERE ${under(PREFIX)}`);
  if (maxAge <= EDGE_TEXT_TTL_SECONDS) {
    if (stamp) await drop.run();
    return false;
  }
  if (now - Number(readStamp(stamp)?.at ?? 0) < maxAge) return false;
  const starts = PERIODS.map((period) => startOf(period, now));
  const numbers = Array.from({ length: starts.length * NUMBERS.length }, (_, i) => `n${i}`).join(", ");
  const totals = [
    ...TOTALS.map(([name, period, number]) => `'${name}', SUM(${stored(period, number)})`), `'members', ${MEMBERS_SQL}`,
  ].join(", ");
  // One batch, so nobody reads half of it, and nobody who joins right now is in twice.
  await database.batch([
    drop,
    database.prepare(
      `INSERT INTO site_settings (key, value, updated_at) SELECT '${PART_PREFIX}' || (uid / ${MEMBERS_PER_PART}), ` +
        `json_group_array(json_array(uid, ${numbers})), ? FROM (${countSql(starts)}) GROUP BY uid / ${MEMBERS_PER_PART}`,
    ).bind(now),
    ...PERIODS.map((period) => database.prepare(topSql(period)).bind(now)),
    database.prepare(
      "INSERT INTO site_settings (key, value, updated_at) " +
        `SELECT ?1, json_object('at', ?2, 'lastId', (SELECT MAX(id) FROM users), 'totals', json_object(${totals})), ?2 FROM ${STORED_MEMBERS}`,
    ).bind(STAMP_KEY, now),
  ]);
  return true;
}

// ---- reading ---------------------------------------------------------------------

const NOTHING = NUMBERS.map((name) => `0 AS ${name}`).join(", ");

/** The stored numbers, and zeros for whoever joined since. */
const storedSql = (period, lastId, top) =>
  (top
    ? `SELECT ${field(0)} AS uid, ${NUMBERS.map((name, i) => `${field(1 + i)} AS ${name}`).join(", ")} FROM ${membersIn(`key = '${TOP_PREFIX}${period}'`)}`
    : numbersOf(period)) + ` UNION ALL SELECT id, ${NOTHING} FROM users WHERE id > ${Number(lastId)}`;

const liveSql = (period, now) =>
  `SELECT uid, ${NUMBERS.map((name, i) => `n${i} AS ${name}`).join(", ")} FROM (${countSql([startOf(period, now)])})`;

const storedStamp = async (env) =>
  readStamp((await db(env).prepare("SELECT value FROM site_settings WHERE key = ?").bind(STAMP_KEY).first())?.value);

/**
 * Asks `sql(counts)` about everybody's numbers, where `counts` is a select of
 * (uid, threads, replies, reactions, likes_received, likes_given). The rows are
 * shared between visitors, so they're for the pages to filter, never an answer
 * by themselves. `key` must name every input of `sql`, `binds` too. With `top`
 * only the first TOP_MEMBERS by each number have to be in there (for a period,
 * of those who did something; for "all", also the newest). `maxAge` is for a
 * list where somebody new matters.
 */
export async function askMemberCounts(request, env, { period = "all", key, sql, binds = [], top = false, maxAge = DAY }) {
  const stamp = await storedStamp(env);
  const ask = async (counts) => rows(db(env).prepare(sql(counts)).bind(...binds));
  const path = `/member-counts/${period}/${key}`;
  if (!stamp) return edgeCachedJson(request, env, path, () => ask(liveSql(period, nowSeconds())), EDGE_TEXT_TTL_SECONDS);
  // A new count has a new stamp, so this copy can stay.
  return JSON.parse(await edgeCachedText(request, `/${stamp.at}${path}`, async () => JSON.stringify(await ask(storedSql(period, stamp.lastId, top))), maxAge));
}

/** Who of these this viewer may see on a list of members: a map from id to the member's row. */
export async function membersShownTo(env, viewer, ids) {
  const hidden = hiddenProfileSql("u.id");
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  const profiles = isStaffViewer(viewer) ? "" : ` AND (u.id = ? OR NOT ${hidden})`;
  const found = await rows(db(env).prepare(
    "SELECT u.id, u.username, u.username_key, u.created_at FROM users u WHERE u.id IN (SELECT value FROM json_each(?)) " +
      `AND u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")} AND ${NOT_KID_SQL("u")}${profiles}${blocks}`,
  ).bind(JSON.stringify(ids), ...(profiles ? [viewer?.id ?? 0] : []), ...(blocks ? [viewer.id, viewer.id] : [])));
  return new Map(found.map((row) => [Number(row.id), row]));
}

/** What the whole forum has: { topics, topicsWeek, replies, repliesWeek, members }. The same for everyone. */
export async function readForumTotals(request, env) {
  const totals = await countedTotals(request, env);
  if (!(await hasPackedForums(env))) return totals;
  const packed = await edgeCachedJson(request, env, "/packed/totals", () => packedTotals(env), EDGE_TEXT_TTL_SECONDS);
  return { ...totals, topics: totals.topics + packed.topics, replies: totals.replies + packed.replies };
}

async function countedTotals(request, env) {
  const totals = (await storedStamp(env))?.totals;
  if (totals) return totals;
  return edgeCachedJson(request, env, "/member-counts/totals", async () => {
    const periods = ["all", "week"];
    const now = nowSeconds();
    const sum = ([name, period, number]) => `COALESCE(SUM(n${periods.indexOf(period) * NUMBERS.length + NUMBERS.indexOf(number)}), 0) AS ${name}`;
    const row = await db(env).prepare(
      `SELECT ${TOTALS.map(sum).join(", ")}, ${MEMBERS_SQL} AS members FROM (${countSql(periods.map((period) => startOf(period, now)))})`,
    ).first();
    return Object.fromEntries(Object.entries(row).map(([name, value]) => [name, Number(value)]));
  }, EDGE_TEXT_TTL_SECONDS);
}
