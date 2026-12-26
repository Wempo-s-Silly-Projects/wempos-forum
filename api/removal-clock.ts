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

// The 48-hour removal clock: what happens to a removal request (47 USC 223a)
// between arriving and being decided. docs/take-it-down-runbook.md is the
// owner's side of this file.
//
// - Filing (form, email or a beta drill) works out which posts and pictures
//   the links name, starts the copy search, rings everybody inside the forum
//   and sends the first alert outside it straight away.
// - Alerts repeat, closer together near the deadline, until somebody
//   decides. "i'm on it" quiets the ones before 24 hours, never the rest.
// - At 24 hours without a decision the reported posts and pictures (and
//   near-certain copies) are hidden by the forum itself. Nothing is deleted,
//   declining puts everything back, and a person still has to decide. The law
//   protects taking something down in good faith (223a(a)(4)).
//
// The minute cron drives it. Alerts come first and the picture work last, so
// a tick that runs out of CPU can't lose an alert.
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { nowSeconds } from "./core/crypto.ts";
import { configuredOrigin } from "./core/site.ts";
import { notifyStatement } from "./notifications.ts";
import { executionContextFor, syncSearchPosts } from "./search-index.ts";
import { postStatements, settleClockPosts, TAKE_IT_DOWN_LAW } from "./core/statements.ts";
import { pictureWork, revokeStatements, targetStatements, unrevokeStatements } from "./image-copies.ts";
import { removalPeople, responderUrl, sendAlert, type RemovalPerson } from "./removal-people.ts";

type Row = Readonly<Record<string, unknown>>;
const MINUTE = 60;
const HOUR = 60 * MINUTE;
export const TAKE_IT_DOWN_DEADLINE_SECONDS = 48 * HOUR;
export const SAFETY_HIDE_SECONDS = 24 * HOUR;
export const MAX_REMOVE_POSTS = 20;
// Label-only notification; the client says it in their language.
export const OWNER_NOTICE_LABEL = "takeitdown:new";
export const REMINDER_LABEL = "takeitdown:waiting";

// ---- filing ----------------------------------------------------------------

export type MissingPart = "locations" | "good_faith" | "signature";
export interface RemovalFiling {
  readonly locations: string;
  readonly details: string;
  readonly actingFor: "self" | "behalf";
  readonly signature: string | null;
  readonly contact: string;
  readonly source: "form" | "email";
  readonly missing: readonly MissingPart[];
  readonly mailKey: string | null;
  readonly drill: boolean;
}
export interface Filed { readonly id: number; readonly dueAt: number; readonly duplicate: boolean }

export interface NamedPlaces {
  readonly posts: readonly number[];
  readonly attachments: readonly string[];
  readonly gifs: readonly string[];
  readonly messages: readonly string[];
  readonly emoji: readonly number[];
  readonly avatars: readonly number[];
  readonly names: readonly string[];
}

// A site name only starts at the start of a word. Without that check, a long
// "a.a.a.a" is read again from every letter, and the CPU limit is gone.
const LINK = /(?:https?:\/\/)?((?<![a-z0-9-]|[a-z0-9-]\.)(?:[a-z0-9-]+\.)+[a-z]{2,24}(?::[0-9]{1,5})?|localhost(?::[0-9]{1,5})?)?(\/(?:posts|users|api\/attachments|api\/gifs|api\/dm\/images|api\/emoji\/i|api\/avatars)\/[^\s<>"')\]]+)/gi;
const unique = <T>(values: readonly T[], limit: number): T[] => [...new Set(values)].slice(0, limit);
const numbers = (paths: readonly string[], pattern: RegExp): number[] =>
  unique(paths.flatMap((path) => pattern.exec(path)?.[1] ?? []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0), MAX_REMOVE_POSTS);
const words = (paths: readonly string[], pattern: RegExp): string[] => unique(paths.flatMap((path) => pattern.exec(path)?.[1] ?? []), MAX_REMOVE_POSTS);
const UUID = "([0-9a-f-]{36})(?![0-9a-f-])";

// The forum's own links in free text. A link to another site is skipped, and
// a #reply-<id> link means that reply, not the thread it's in.
export function readPlaces(text: string, siteOrigin: string): NamedPlaces {
  const home = siteOrigin ? new URL(siteOrigin).host : "";
  const paths = [...String(text).matchAll(LINK)].flatMap((match) => {
    const host = (match[1] ?? "").toLowerCase().replace(/^www\./, "");
    return !host || !home || host === home || host === `admin.${home}` ? [match[2] ?? ""] : [];
  });
  const posts = numbers(paths.map((path) => {
    const reply = /^\/posts\/[0-9]+[^#]*#reply-([0-9]{1,15})/.exec(path)?.[1];
    return reply ? `/posts/${reply}` : path;
  }), /^\/posts\/([0-9]{1,15})(?![0-9])/);
  return {
    posts,
    attachments: words(paths, new RegExp(`^/api/attachments/${UUID}`, "i")),
    gifs: words(paths, new RegExp(`^/api/gifs/${UUID}`, "i")),
    messages: words(paths, new RegExp(`^/api/dm/images/${UUID}`, "i")),
    emoji: numbers(paths, /^\/api\/emoji\/i\/([0-9]{1,12})(?![0-9])/),
    avatars: numbers(paths, /^\/api\/avatars\/([0-9]{1,15})(?![0-9])/),
    names: words(paths, /^\/users\/([^/?#\s]{1,64})/).map((name) => {
      try { return decodeURIComponent(name).toLowerCase(); } catch { return name.toLowerCase(); }
    }),
  };
}

export interface NamedPictures { readonly postIds: readonly number[]; readonly keys: readonly string[] }

// Which posts exist and which pictures the links mean: everything on a named
// post, a picture linked by itself, and a named member's profile picture.
export async function namedPictures(db: ForumDb, places: NamedPlaces): Promise<NamedPictures> {
  const list = (values: readonly unknown[]) => JSON.stringify(values);
  // Two queries: D1 allows five parts in one UNION.
  const answers = await db.batch<Row>([
    db.prepare(
      "SELECT 'post' AS kind, id AS value FROM posts WHERE id IN (SELECT value FROM json_each(?1)) " +
        "UNION SELECT 'post', post_id FROM attachments WHERE id IN (SELECT value FROM json_each(?2)) " +
        "UNION SELECT 'key', hash FROM attachments WHERE hash <> '' AND (post_id IN (SELECT value FROM json_each(?1)) OR id IN (SELECT value FROM json_each(?2))) LIMIT 200",
    ).bind(list(places.posts), list(places.attachments)),
    db.prepare(
      "SELECT 'key' AS kind, hash AS value FROM gifs WHERE id IN (SELECT value FROM json_each(?1)) " +
        "UNION SELECT 'key', hash FROM dm_images WHERE id IN (SELECT value FROM json_each(?2)) " +
        "UNION SELECT 'key', hash FROM community_emoji WHERE id IN (SELECT value FROM json_each(?3)) " +
        "UNION SELECT 'key', 'avatar:' || id || ':' || avatar_version FROM users WHERE avatar_version IS NOT NULL " +
        "AND (id IN (SELECT value FROM json_each(?4)) OR username_key IN (SELECT value FROM json_each(?5))) LIMIT 100",
    ).bind(list(places.gifs), list(places.messages), list(places.emoji), list(places.avatars), list(places.names)),
  ]);
  const results = answers.flatMap((answer) => answer.results ?? []);
  return {
    postIds: results.flatMap((row) => (row.kind === "post" ? [Number(row.value)] : [])).slice(0, MAX_REMOVE_POSTS),
    keys: results.flatMap((row) => (row.kind === "key" ? [String(row.value)] : [])),
  };
}

export const placesOf = (env: Env, locations: unknown): NamedPlaces => readPlaces(String(locations ?? ""), configuredOrigin(env.SITE_ORIGIN));

// Stores a request, starts its clock and sends the first alert. The forum
// notifications ride in the same transaction; the alerts outside the forum
// run after the answer, and the minute cron sends them if that didn't happen.
export async function fileRemovalRequest(env: Env, request: Request | null, filing: RemovalFiling, now: number = nowSeconds()): Promise<Filed> {
  const db = forumDb(env);
  // The same mail delivered twice is one request, and rings nobody again.
  if (filing.mailKey && await db.prepare("SELECT 1 FROM ncii_requests WHERE mail_key = ? LIMIT 1").bind(filing.mailKey).first()) {
    return { id: 0, dueAt: 0, duplicate: true };
  }
  const people = await removalPeople(db);
  const [inserted] = await db.batch<Row>([
    db.prepare(
      "INSERT INTO ncii_requests (locations, details, acting_for, good_faith, signature, contact, created_at, due_at, source, missing, mail_key, drill, next_alert_at, hide_after) " +
        "VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id",
    ).bind(filing.locations, filing.details, filing.actingFor, filing.signature, filing.contact, now, now + TAKE_IT_DOWN_DEADLINE_SECONDS,
      filing.source, filing.missing.join(","), filing.mailKey, filing.drill ? 1 : 0, now, filing.missing.length ? null : now + SAFETY_HIDE_SECONDS),
    ...people.map((person) => notifyStatement(db, person.userId, OWNER_NOTICE_LABEL)),
  ]);
  const id = Number(inserted?.results?.[0]?.id);
  if (!id) return { id: 0, dueAt: 0, duplicate: true };
  try {
    const { keys } = await namedPictures(db, placesOf(env, filing.locations));
    if (keys.length) await db.batch(targetStatements(db, id, keys, now));
  } catch (error) {
    // The request itself is safe; the panel works the links out again.
    console.error("removal request pictures failed", error instanceof Error ? error.message : "unknown");
  }
  const alerting = alertDue(env, now).catch((error: unknown) => {
    console.error("removal alert failed", error instanceof Error ? error.message : "unknown");
  });
  const context = request ? executionContextFor(request) : undefined;
  if (context) context.waitUntil(alerting);
  else await alerting;
  return { id, dueAt: now + TAKE_IT_DOWN_DEADLINE_SECONDS, duplicate: false };
}

// ---- alerts ----------------------------------------------------------------

// Hours after filing when an alert goes out. Past the deadline: every 2 hours.
export const ALERT_HOURS = Object.freeze([0, 1, 4, 12, 20, 24, 30, 36, 42, 45, 46, 47, 48]);
const OVERDUE_EVERY = 2 * HOUR;
const COPY_REMINDER = 12 * HOUR;
export const FAILED_ALERT_RETRY = 10 * MINUTE;
const BUSY_ALERTS_PER_HOUR = 6;
const BUSY_GAP = 10 * MINUTE;
// Requests one alert is written down for; in a flood the log stays small.
const MAX_LOGGED = 20;

export function nextAlertAt(createdAt: number, now: number, acked: boolean): number {
  const next = ALERT_HOURS.map((hours) => createdAt + hours * HOUR)
    .find((at) => at > now && (!acked || at >= createdAt + SAFETY_HIDE_SECONDS));
  if (next !== undefined) return next;
  const deadline = createdAt + TAKE_IT_DOWN_DEADLINE_SECONDS;
  return deadline + (Math.floor((now - deadline) / OVERDUE_EVERY) + 1) * OVERDUE_EVERY;
}

const hoursLeft = (seconds: number): string => {
  const hours = Math.floor(seconds / HOUR);
  if (hours >= 2) return `${hours} hours`;
  return `${Math.max(1, Math.floor(seconds / MINUTE))} minutes`;
};

// No names, links or details from the request: this shows on lock screens.
export function alertWords(rows: readonly { readonly open: boolean; readonly dueAt: number; readonly held: boolean }[], now: number): { title: string; text: string } {
  const open = rows.filter((row) => row.open);
  if (!open.length) return { title: "A possible copy of a removed picture turned up", text: "Someone has to look and say if it's a copy." };
  const dueAt = Math.min(...open.map((row) => row.dueAt));
  const many = open.length > 1 ? `${open.length} picture removal requests need` : "A picture removal request needs";
  const held = open.some((row) => row.held) ? " The reported posts are hidden for now, but a person still has to decide." : "";
  if (dueAt <= now) return { title: "OVERDUE: a picture removal request", text: `${many} an answer. The 48 hours are over.${held}` };
  return { title: `Removal request: ${hoursLeft(dueAt - now)} left`, text: `${many} an answer. The law gives us 48 hours, and ${hoursLeft(dueAt - now)} are left.${held}` };
}

// A flood of requests becomes one alert every 10 minutes, not one each.
async function tooBusy(db: ForumDb, now: number): Promise<boolean> {
  const row = await db.prepare(
    "SELECT COUNT(DISTINCT created_at) AS n, MAX(created_at) AS latest FROM (SELECT created_at FROM removal_alerts WHERE channel <> 'forum' ORDER BY id DESC LIMIT 200) WHERE created_at > ?",
  ).bind(now - HOUR).first<Row>();
  return Number(row?.n) >= BUSY_ALERTS_PER_HOUR && now - Number(row?.latest) < BUSY_GAP;
}

interface Due { readonly id: number; readonly open: boolean; readonly dueAt: number; readonly held: boolean; readonly step: number }

// Marks due requests as alerted first, so two runs can't send twice.
async function claimDue(db: ForumDb, now: number): Promise<Due[]> {
  const { results = [] } = await db.prepare(
    // All of them at once: the alert has to name the closest deadline, and
    // junk must not make a real request wait its turn.
    "SELECT r.id, r.status, r.created_at, r.due_at, r.acked_at, r.held_at, r.alert_step, r.next_alert_at, " +
      "EXISTS (SELECT 1 FROM removal_suspects s WHERE s.request_id = r.id AND s.state = 'open') AS copies " +
      "FROM ncii_requests r WHERE r.next_alert_at IS NOT NULL AND r.next_alert_at <= ? ORDER BY r.next_alert_at LIMIT 500",
  ).bind(now).all<Row>();
  if (!results.length) return [];
  const wanted = (row: Row) => row.status === "open" || (row.status === "removed" && Number(row.copies) === 1);
  const next = (row: Row): number | null => {
    if (!wanted(row)) return null;
    return row.status === "open" ? nextAlertAt(Number(row.created_at), now, row.acked_at !== null) : now + COPY_REMINDER;
  };
  const claimed = await db.prepare(
    "UPDATE ncii_requests SET next_alert_at = c.value ->> 'next', alert_step = alert_step + 1 FROM json_each(?) c " +
      "WHERE ncii_requests.id = c.value ->> 'id' AND next_alert_at = c.value ->> 'at' RETURNING ncii_requests.id AS id",
  ).bind(JSON.stringify(results.map((row) => ({ id: row.id, at: row.next_alert_at, next: next(row) })))).all<Row>();
  const ours = new Set((claimed.results ?? []).map((row) => Number(row.id)));
  return results.filter((row) => wanted(row) && ours.has(Number(row.id))).map((row) => ({
    id: Number(row.id), open: row.status === "open", dueAt: Number(row.due_at), held: row.held_at !== null, step: Number(row.alert_step),
  }));
}

function logStatements(db: ForumDb, due: readonly Due[], people: readonly RemovalPerson[], results: Awaited<ReturnType<typeof sendAlert>>, now: number): ForumStatement[] {
  const soonest = due.toSorted((a, b) => a.dueAt - b.dueAt).slice(0, MAX_LOGGED);
  const ids = JSON.stringify(soonest.map((row) => ({ id: row.id, step: row.step })));
  const bells = due.every((row) => row.step === 0) ? [] : people.map((person) => ({ user: person.userId, way: "forum", ok: 1 }));
  const rows = JSON.stringify([...bells, ...results.map((result) => ({ user: result.userId, way: result.channel, ok: result.ok ? 1 : 0 }))]);
  return [
    ...(bells.length ? people.map((person) => notifyStatement(db, person.userId, REMINDER_LABEL)) : []),
    db.prepare(
      "INSERT INTO removal_alerts (request_id, step, user_id, channel, ok, created_at) " +
        "SELECT q.value ->> 'id', q.value ->> 'step', a.value ->> 'user', a.value ->> 'way', a.value ->> 'ok', ? FROM json_each(?) q, json_each(?) a",
    ).bind(now, ids, rows),
  ];
}

export async function alertDue(env: Env, now: number = nowSeconds()): Promise<number> {
  const db = forumDb(env);
  const waiting = await db.prepare("SELECT 1 FROM ncii_requests WHERE next_alert_at IS NOT NULL AND next_alert_at <= ? LIMIT 1").bind(now).first();
  if (!waiting || await tooBusy(db, now)) return 0;
  const due = await claimDue(db, now);
  if (!due.length) return 0;
  const people = await removalPeople(db);
  const results = await sendAlert(env, people, { ...alertWords(due, now), url: responderUrl(env) });
  const ids = JSON.stringify(due.map((row) => row.id));
  const reached = results.some((result) => result.ok);
  await db.batch([
    ...logStatements(db, due, people, results, now),
    ...(reached ? [db.prepare("UPDATE ncii_requests SET first_alert_at = ? WHERE first_alert_at IS NULL AND id IN (SELECT value FROM json_each(?))").bind(now, ids)] : []),
    // Tried and refused everywhere: again in 10 minutes, not at the next step.
    ...(results.length && !reached
      ? [db.prepare("UPDATE ncii_requests SET next_alert_at = MIN(next_alert_at, ?) WHERE next_alert_at IS NOT NULL AND id IN (SELECT value FROM json_each(?))").bind(now + FAILED_ALERT_RETRY, ids)]
      : []),
  ]);
  return due.length;
}

// ---- the 24-hour safety hide -----------------------------------------------

// The clock's own mod hold: 'automod' with a holder id per request, so it
// never mixes with another hold and exactly this one can be lifted again.
export const clockHolderId = (requestId: number): number => -(1000 + requestId);
// Posts and pictures the clock may take down in a day without a person.
// Requests about a few things have their own share, so a handful of huge ones
// can't use up the room of somebody asking about one picture.
export const MAX_HIDES_PER_DAY = 60;
const SMALL_REQUEST = 3;
const HIDE_RETRY = HOUR;
const HIDES_PER_TICK = 2;
const WIDELY_USED = 5;
// How long one decision (a person's or the clock's) keeps others out.
const CLAIM_SECONDS = MINUTE;

export function holdPostStatements(db: ForumDb, requestId: number, postIds: readonly number[], now: number): ForumStatement[] {
  if (!postIds.length) return [];
  const list = JSON.stringify(postIds);
  const holder = clockHolderId(requestId);
  return [
    // A public post that could carry a picture, or one somebody else already
    // hid (so lifting theirs doesn't bring it back while this is open).
    db.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
        "SELECT CASE WHEN p.parent_id IS NULL THEN 'post' ELSE 'reply' END, p.id, NULL, 'automod', ?, ? FROM posts p " +
        "WHERE p.id IN (SELECT value FROM json_each(?)) AND p.staged_at IS NULL AND ((p.visibility = 'public' AND (p.body LIKE '%http%' " +
        "OR EXISTS (SELECT 1 FROM attachments a WHERE a.post_id = p.id))) OR (p.visibility = 'hidden' AND EXISTS (SELECT 1 FROM mod_holds h " +
        "WHERE h.target_kind IN ('post', 'reply') AND h.target_id = p.id AND h.released_at IS NULL)))",
    ).bind(holder, now, list),
    ...postStatements(db, "removal_clock_hide", postIds, { law: TAKE_IT_DOWN_LAW, now }, "public", {
      sql: "EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') AND h.target_id = p.id AND h.holder_kind = 'automod' AND h.holder_id = ? AND h.released_at IS NULL)",
      binds: [holder],
    }),
    db.prepare(
      "UPDATE posts SET visibility = 'hidden' WHERE id IN (SELECT value FROM json_each(?)) AND visibility = 'public' AND EXISTS (SELECT 1 FROM mod_holds h " +
        "WHERE h.target_kind IN ('post', 'reply') AND h.target_id = posts.id AND h.holder_kind = 'automod' AND h.holder_id = ? AND h.released_at IS NULL)",
    ).bind(list, holder),
  ];
}

// Lift this request's holds, except on `keepHidden`, and show again whatever
// nobody else holds.
export function releasePostStatements(db: ForumDb, requestId: number, keepHidden: readonly number[], actorId: number, now: number): ForumStatement[] {
  const holder = clockHolderId(requestId);
  const kept = JSON.stringify(keepHidden);
  return [
    db.prepare(
      "UPDATE posts SET visibility = 'public' WHERE visibility = 'hidden' AND staged_at IS NULL AND id NOT IN (SELECT value FROM json_each(?2)) " +
        "AND id IN (SELECT target_id FROM mod_holds WHERE holder_kind = 'automod' AND holder_id = ?1 AND target_kind IN ('post', 'reply') AND released_at IS NULL) " +
        "AND NOT EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') AND h.target_id = posts.id AND h.released_at IS NULL " +
        "AND NOT (h.holder_kind = 'automod' AND h.holder_id = ?1))",
    ).bind(holder, kept),
    settleClockPosts(db, holder, keepHidden, now),
    db.prepare(
      "UPDATE mod_holds SET released_at = ?, released_by = ?, release_reason = 'removal request decided' " +
        "WHERE holder_kind = 'automod' AND holder_id = ? AND released_at IS NULL",
    ).bind(now, actorId, holder),
  ];
}

export async function foundKeys(db: ForumDb, requestId: number): Promise<{ targets: string[]; copies: string[]; suspects: string[] }> {
  const { results = [] } = await db.prepare(
    "SELECT 'target' AS kind, image_key FROM removal_targets WHERE request_id = ?1 " +
      "UNION ALL SELECT verdict, image_key FROM removal_suspects WHERE request_id = ?1 AND state = 'open' LIMIT 500",
  ).bind(requestId).all<Row>();
  const of = (kind: string) => results.flatMap((row) => (row.kind === kind ? [String(row.image_key)] : []));
  return { targets: of("target"), copies: of("copy"), suspects: [...of("copy"), ...of("maybe")] };
}

// One decision at a time. Without this a remove and a decline that cross each
// other would both do their work, and deleted pictures don't come back.
// null when it wasn't free; `held` says if the clock had hidden things by then.
export async function claimRequest(db: ForumDb, requestId: number, now: number): Promise<{ readonly held: boolean } | null> {
  const row = await db.prepare(
    "UPDATE ncii_requests SET deciding_at = ?1 WHERE id = ?2 AND status = 'open' AND (deciding_at IS NULL OR deciding_at <= ?1 - ?3) RETURNING held_at",
  ).bind(now, requestId, CLAIM_SECONDS).first<Row>();
  return row && { held: row.held_at !== null };
}

// An emoji, or a library GIF many posts use, only goes when a person says so:
// one link in a request would take it away from everybody.
async function sharedKeys(db: ForumDb, keys: readonly string[]): Promise<ReadonlySet<string>> {
  if (!keys.length) return new Set();
  const { results = [] } = await db.prepare(
    "SELECT hash FROM community_emoji WHERE hash IN (SELECT value FROM json_each(?1)) UNION " +
      "SELECT hash FROM attachments WHERE source_kind = 'gif' AND hash IN (SELECT value FROM json_each(?1)) GROUP BY hash HAVING COUNT(DISTINCT post_id) > ?2 LIMIT 500",
  ).bind(JSON.stringify(keys), WIDELY_USED).all<Row>();
  return new Set(results.map((row) => String(row.hash)));
}

interface Room { readonly small: number; readonly large: number }
async function hideRoom(db: ForumDb, now: number): Promise<Room> {
  const used = await db.prepare(
    "SELECT SUM(CASE WHEN held_count <= ?1 THEN held_count END) AS small, SUM(CASE WHEN held_count > ?1 THEN held_count END) AS large FROM ncii_requests WHERE held_at > ?2",
  ).bind(SMALL_REQUEST, now - 24 * HOUR).first<Row>();
  return { small: MAX_HIDES_PER_DAY - (Number(used?.small) || 0), large: MAX_HIDES_PER_DAY - (Number(used?.large) || 0) };
}

const hideLater = (db: ForumDb, requestId: number, at: number | null): Promise<unknown> =>
  db.prepare("UPDATE ncii_requests SET hide_after = ?, deciding_at = NULL WHERE id = ?").bind(at, requestId).run();

async function hideOne(env: Env, row: Row, now: number): Promise<boolean> {
  const db = forumDb(env);
  const requestId = Number(row.id);
  const [{ postIds }, { targets, copies }] = await Promise.all([namedPictures(db, placesOf(env, row.locations)), foundKeys(db, requestId)]);
  const shared = await sharedKeys(db, [...targets, ...copies]);
  const mine = targets.filter((key) => !shared.has(key));
  const theirs = copies.filter((key) => !shared.has(key));
  const count = postIds.length + mine.length + theirs.length;
  if (!await claimRequest(db, requestId, now)) return false;
  // Nothing on this forum to hide: a person has to read it. Alerts go on.
  if (!count) {
    await hideLater(db, requestId, null);
    return false;
  }
  const room = await hideRoom(db, now);
  if (count > (count <= SMALL_REQUEST ? room.small : room.large)) {
    console.warn("removal clock: daily hide limit reached, a person has to decide", requestId);
    await hideLater(db, requestId, now + HIDE_RETRY);
    return false;
  }
  await db.batch([
    ...holdPostStatements(db, requestId, postIds, now),
    ...revokeStatements(db, "removal_targets", requestId, mine, now),
    ...revokeStatements(db, "removal_suspects", requestId, theirs, now),
    db.prepare("UPDATE ncii_requests SET held_at = ?, held_count = ?, hide_after = NULL, deciding_at = NULL WHERE id = ? AND status = 'open'").bind(now, count, requestId),
  ]);
  if (postIds.length) await syncSearchPosts(env, null, [...postIds]);
  return true;
}

// Requests older than 24 hours nobody decided. Emailed ones that miss
// something the law asks for are never hidden by themselves; their alerts go on.
export async function hideWaiting(env: Env, now: number = nowSeconds()): Promise<number[]> {
  const db = forumDb(env);
  const { results = [] } = await db.prepare(
    `SELECT id, locations FROM ncii_requests WHERE hide_after IS NOT NULL AND hide_after <= ? AND status = 'open' AND held_at IS NULL ORDER BY hide_after LIMIT ${HIDES_PER_TICK}`,
  ).bind(now).all<Row>();
  const hidden: number[] = [];
  for (const row of results) {
    if (await hideOne(env, row, now)) hidden.push(Number(row.id));
  }
  return hidden;
}

// Undo the clock's own work when a person decides (all of it on a decline).
export async function undoClockStatements(
  db: ForumDb, requestId: number, keep: { readonly postIds: readonly number[]; readonly keys: readonly string[] }, actorId: number, now: number,
): Promise<ForumStatement[]> {
  const { targets, suspects } = await foundKeys(db, requestId);
  const back = (keys: readonly string[]) => keys.filter((key) => !keep.keys.includes(key));
  return [
    ...releasePostStatements(db, requestId, keep.postIds, actorId, now),
    ...unrevokeStatements(db, "removal_targets", requestId, back(targets), now),
    ...unrevokeStatements(db, "removal_suspects", requestId, back(suspects), now),
  ];
}

// ---- the minute tick -------------------------------------------------------

async function guarded(name: string, step: () => Promise<unknown>): Promise<void> {
  try {
    await step();
  } catch (error) {
    console.error("removal clock failed:", name, error instanceof Error ? error.message : "unknown");
  }
}

// First thing in the tick: whatever runs later can't cost anybody an alert.
export async function runRemovalClock(env: Env, now: number = nowSeconds()): Promise<void> {
  await guarded("alerts", () => alertDue(env, now));
  await guarded("hide", () => hideWaiting(env, now));
}

// Last thing in the tick: the heaviest work, and it can always wait a minute.
export async function runPictureSearch(env: Env, now: number = nowSeconds()): Promise<void> {
  await guarded("pictures", () => pictureWork(env, now));
}
