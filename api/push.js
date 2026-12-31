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

// Phone notifications (Web Push), for members who turn them on in Settings.
// The owner's guide is docs/push-notifications.md, the tables are in
// migration 0134.
//
//   GET    /api/me/push                    is it set up, my choices, my devices
//   PUT    /api/me/push/prefs              { reply, mention }
//   POST   /api/me/push/subscriptions      { endpoint, keys, label?, replaces? }
//   DELETE /api/me/push/subscriptions/:id  one of my devices
//   POST   /api/me/push/unsubscribe        { endpoint }: this browser turned it off
//   POST   /api/me/push/test               a test to all my devices
//   POST   /api/me/push/opened             { type, at }: someone tapped one
//   GET    /api/admin/push-stats?days=7|30 staff: totals, never who
//
// Without the owner's VAPID secrets nothing here sends anything, and neither
// does it before the migration is in: then it just isn't set up yet.
//
// A push follows the notifications the post just made, so everything that
// mutes those mutes this. Who may see the post is asked again right before
// sending, and staff get no more than a member: a phone on a table shows it to
// anyone. One post costs two trips to the database and MOST_SENDS requests.
import { assertNotBanned, requireSignedInRead, requireStaff, requireUser } from "./core/auth.js";
import { RETENTION_DAYS, utcDay } from "./core/daily-counts.js";
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { routesFrom } from "./core/routes.js";
import { ACTIVE_BAN_SQL, viewablePostSql } from "./core/visibility.js";
import { isPushEndpoint, pushSender, vapidKeysFrom } from "./core/web-push.js";
import { MENTIONED_BY } from "./post-pings.js";

export const MOST_DEVICES = 10;
// Each one is encrypted and signed, and the free plan gives a request 10 ms
// of CPU and 50 trips out for everything it does.
export const MOST_SENDS = 5;
const TAP_COUNTS_SECONDS = 3600;
const MOST_LABEL_CHARS = 60;
const MOST_ENDPOINT_CHARS = 1024;
const COUNTED = Object.freeze(["reply", "mention", "thread"]);
const ALL_ON = Object.freeze({ reply: true, mention: true });
const NOT_SET_UP = "phone notifications aren't set up on this forum yet.";
const BAD_DEVICE = "that push device info doesn't look right.";

// Only while the sign-in it was turned on in is good: nobody keeps getting
// notifications of an account they were signed out of.
const SIGNED_IN_SQL = "JOIN sessions live ON live.token_hash = s.session_hash AND live.user_id = s.user_id " +
  "AND live.expires_at > CAST(strftime('%s','now') AS INTEGER)";

// ---- sending ----------------------------------------------------------------------

const wasTaken = ({ status }) => status >= 200 && status < 300;
// The browser threw this one away.
const isGone = ({ status }) => status === 404 || status === 410;

function countStatements(database, results) {
  return COUNTED.flatMap((kind) => {
    const ofKind = results.filter(({ type }) => type === kind);
    if (!ofKind.length) return [];
    const [sent, gone] = [ofKind.filter(wasTaken).length, ofKind.filter(isGone).length];
    return [database.prepare(
      "INSERT INTO push_daily (day, kind, sent, failed, gone) VALUES (?, ?, ?, ?, ?) ON CONFLICT(day, kind) DO UPDATE SET " +
        "sent = sent + excluded.sent, failed = failed + excluded.failed, gone = gone + excluded.gone",
    ).bind(utcDay(), kind, sent, ofKind.length - sent - gone, gone)];
  });
}

/** Sends every device its message, then keeps score. */
async function deliver(env, keys, devices, messageFor) {
  if (!devices.length) return { sent: 0, removed: 0 };
  const now = nowSeconds();
  const send = pushSender(keys, { fetcher: env.PUSH_FETCH, now });
  const results = await Promise.all(devices.map(async (device) => {
    const message = messageFor(device);
    return { id: Number(device.id), type: message.type, status: await send(device, { ...message, at: now }) };
  }));
  const idsOf = (test) => JSON.stringify(results.filter(test).map(({ id }) => id));
  const database = db(env);
  await database.batch([
    ...countStatements(database, results),
    database.prepare("DELETE FROM push_subscriptions WHERE id IN (SELECT value FROM json_each(?))").bind(idsOf(isGone)),
    database.prepare("UPDATE push_subscriptions SET last_success_at = ? WHERE id IN (SELECT value FROM json_each(?))").bind(now, idsOf(wasTaken)),
  ]);
  return { sent: results.filter(wasTaken).length, removed: results.filter(isGone).length };
}

// Everyone's newest device goes before anyone's second one, and who the post
// is about before who only follows it. Binds: post, author, limit.
const POST_DEVICES_SQL =
  "SELECT s.id, s.endpoint, s.p256dh, s.auth, n.target_post_id, " +
    "CASE WHEN n.label IS NOT NULL THEN 'mention' " +
    "WHEN EXISTS (SELECT 1 FROM posts own WHERE own.id = n.target_post_id AND own.author_id = n.user_id) THEN 'reply' ELSE 'thread' END AS kind, " +
    "ROW_NUMBER() OVER (PARTITION BY s.user_id ORDER BY s.id DESC) AS turn " +
  `FROM notifications n JOIN push_subscriptions s ON s.user_id = n.user_id ${SIGNED_IN_SQL} LEFT JOIN push_prefs pp ON pp.user_id = n.user_id ` +
  "WHERE n.reply_id = ?1 AND n.user_id <> ?2 AND n.read_at IS NULL " +
    `AND CASE WHEN n.label IS NULL THEN COALESCE(pp.reply, 1) WHEN n.label LIKE '${MENTIONED_BY}%' THEN COALESCE(pp.mention, 1) ELSE 0 END = 1 ` +
    `AND NOT ${ACTIVE_BAN_SQL("s.user_id")} AND ${viewablePostSql("n.reply_id", "n.user_id")} ` +
  "ORDER BY turn, CASE kind WHEN 'mention' THEN 0 WHEN 'reply' THEN 1 ELSE 2 END, s.id LIMIT ?3";

// The code can be live before its tables are.
const isTableMissing = (error) => /no such table: (?:main\.)?push_(?:subscriptions|prefs|daily)\b/.test(String(error?.message ?? error));

/** Phones of whoever just got a notification about this post. Call it after those are stored. */
export async function pushAboutPost(env, { postId, author }) {
  const keys = vapidKeysFrom(env);
  if (!keys) return;
  try {
    const devices = await rows(db(env).prepare(POST_DEVICES_SQL).bind(postId, author.id, MOST_SENDS));
    await deliver(env, keys, devices, ({ kind, target_post_id: target }) =>
      ({ type: kind, actor: author.username, url: `/posts/${Number(target)}`, tag: `post-${postId}` }));
  } catch (error) {
    if (!isTableMissing(error)) throw error;
  }
}

// ---- a member's devices -----------------------------------------------------------

// The address and the keys stay here: whoever has them can push to that phone.
const devicesStatement = (env, userId) => db(env).prepare(
  `SELECT s.id, s.label, s.created_at, s.last_success_at FROM push_subscriptions s ${SIGNED_IN_SQL} WHERE s.user_id = ? ORDER BY s.id LIMIT ${MOST_DEVICES}`,
).bind(userId);
const deviceFrom = (row) => ({ id: Number(row.id), label: row.label, createdAt: isoTime(row.created_at), lastSuccessAt: isoTime(row.last_success_at) });

const prefsStatement = (env, userId) => db(env).prepare("SELECT reply, mention FROM push_prefs WHERE user_id = ?").bind(userId);
const prefsFrom = (row) => (row ? { reply: Number(row.reply) === 1, mention: Number(row.mention) === 1 } : ALL_ON);

const deviceList = async (env, userId) => ({ devices: (await rows(devicesStatement(env, userId))).map(deviceFrom) });

async function storedFor(env, userId) {
  const [prefs, devices] = await db(env).batch([prefsStatement(env, userId), devicesStatement(env, userId)]);
  return { prefs: prefsFrom(prefs.results[0]), devices: devices.results.map(deviceFrom) };
}

/** { prefs, devices } for the member's download, empty while the tables aren't there. */
export const pushForExport = (env, userId) => storedFor(env, userId).catch((error) => {
  if (!isTableMissing(error)) throw error;
  return { prefs: ALL_ON, devices: [] };
});

async function readMine(request, env) {
  const { user } = await requireSignedInRead(request, env);
  try {
    const stored = await storedFor(env, user.id);
    const publicKey = vapidKeysFrom(env)?.publicKey ?? null;
    return json({ configured: publicKey !== null, publicKey, ...stored });
  } catch (error) {
    if (!isTableMissing(error)) throw error;
    return json({ configured: false, publicKey: null, prefs: ALL_ON, devices: [] });
  }
}

async function startWrite(request, env) {
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", `push:${session.user.id}`);
  return { userId: Number(session.user.id), sessionHash: session.tokenHash };
}

function mustBeSetUp(env) {
  const keys = vapidKeysFrom(env);
  if (!keys) throw new HttpError(503, NOT_SET_UP);
  return keys;
}

const BROWSER_KEY = /^[A-Za-z0-9_-]{87}={0,2}$/;
const BROWSER_SECRET = /^[A-Za-z0-9_-]{22}={0,2}$/;
const fits = (shape, value) => typeof value === "string" && shape.test(value);
const withoutPadding = (value) => value.replace(/=+$/, "");
// eslint-disable-next-line no-control-regex -- a device's name is one line of text
const cleanLabel = (value) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MOST_LABEL_CHARS) : "");
const isAddress = (value) => typeof value === "string" && value.length <= MOST_ENDPOINT_CHARS;

function readDevice({ endpoint, keys, label, replaces }) {
  if (!isPushEndpoint(endpoint) || !fits(BROWSER_KEY, keys?.p256dh) || !fits(BROWSER_SECRET, keys?.auth)) throw new HttpError(400, BAD_DEVICE);
  return {
    endpoint, p256dh: withoutPadding(keys.p256dh), auth: withoutPadding(keys.auth), label: cleanLabel(label),
    // The browser swapped it by itself; the new one keeps the old one's name.
    replaces: isAddress(replaces) && replaces !== endpoint ? replaces : null,
  };
}

/** A device belongs to whoever turned it on in that browser last. */
async function addDevice(request, env) {
  const { userId, sessionHash } = await startWrite(request, env);
  await assertNotBanned(env, userId);
  mustBeSetUp(env);
  const device = readDevice(await readJson(request));
  const database = db(env);
  const old = device.replaces && await database.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ? RETURNING label")
    .bind(device.replaces, userId).first();
  await database.batch([
    database.prepare(
      "INSERT INTO push_subscriptions (user_id, session_hash, endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, session_hash = excluded.session_hash, p256dh = excluded.p256dh, " +
        "auth = excluded.auth, label = excluded.label, created_at = excluded.created_at, last_success_at = NULL",
    ).bind(userId, sessionHash, device.endpoint, device.p256dh, device.auth, device.label || (old?.label ?? ""), nowSeconds()),
    // Never the one that just came in: it can have an older id than the rest.
    database.prepare(
      "DELETE FROM push_subscriptions WHERE user_id = ?1 AND id NOT IN " +
        `(SELECT id FROM push_subscriptions WHERE user_id = ?1 ORDER BY endpoint = ?2 DESC, created_at DESC, id DESC LIMIT ${MOST_DEVICES})`,
    ).bind(userId, device.endpoint),
  ]);
  return json(await deviceList(env, userId), 201);
}

// Taking a device off works for banned members too.
async function removeDevice(request, env, ctx, id) {
  const { userId } = await startWrite(request, env);
  await db(env).prepare("DELETE FROM push_subscriptions WHERE id = ? AND user_id = ?").bind(Number(id), userId).run();
  return json(await deviceList(env, userId));
}

async function removeThisBrowser(request, env) {
  const { userId } = await startWrite(request, env);
  const { endpoint } = await readJson(request);
  if (!isAddress(endpoint)) throw new HttpError(400, BAD_DEVICE);
  await db(env).prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?").bind(endpoint, userId).run();
  return json(await deviceList(env, userId));
}

async function savePrefs(request, env) {
  const { userId } = await startWrite(request, env);
  await assertNotBanned(env, userId);
  const { reply, mention } = await readJson(request);
  if (typeof reply !== "boolean" || typeof mention !== "boolean") throw new HttpError(400, "send reply and mention as true or false.");
  await db(env).prepare(
    "INSERT INTO push_prefs (user_id, reply, mention, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET reply = excluded.reply, mention = excluded.mention, updated_at = excluded.updated_at",
  ).bind(userId, Number(reply), Number(mention), nowSeconds()).run();
  return json({ prefs: { reply, mention } });
}

async function sendTest(request, env) {
  const { userId } = await startWrite(request, env);
  await assertNotBanned(env, userId);
  const keys = mustBeSetUp(env);
  const devices = await rows(db(env).prepare(
    `SELECT s.id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s ${SIGNED_IN_SQL} WHERE s.user_id = ? ORDER BY s.id LIMIT ${MOST_SENDS}`,
  ).bind(userId));
  const result = await deliver(env, keys, devices, () => ({ type: "test", url: "/?settings", tag: "test" }));
  return json({ ...result, ...await deviceList(env, userId) });
}

// ---- how well it works ------------------------------------------------------------

/** One more tap in that day's total, never more than were sent. Who tapped isn't kept. */
async function countTap(request, env) {
  await startWrite(request, env);
  const { type, at } = await readJson(request);
  const now = nowSeconds();
  if (!COUNTED.includes(type) || !Number.isSafeInteger(at) || at > now || at < now - TAP_COUNTS_SECONDS) {
    throw new HttpError(400, "send the type and time of a notification from the last hour.");
  }
  await db(env).prepare("UPDATE push_daily SET opened = MIN(opened + 1, sent) WHERE day = ? AND kind = ?")
    .bind(new Date(at * 1000).toISOString().slice(0, 10), type).run();
  return json({ ok: true });
}

async function readTotals(env, days) {
  const database = db(env);
  const [, daily, on, signedIn] = await database.batch([
    database.prepare("DELETE FROM push_daily WHERE day < ?").bind(utcDay(RETENTION_DAYS)),
    database.prepare("SELECT day, SUM(sent) AS sent, SUM(failed + gone) AS failed, SUM(opened) AS opened FROM push_daily WHERE day >= ? GROUP BY day ORDER BY day")
      .bind(utcDay(days - 1)),
    database.prepare(`SELECT COUNT(DISTINCT s.user_id) AS members FROM push_subscriptions s ${SIGNED_IN_SQL}`),
    database.prepare("SELECT COUNT(DISTINCT user_id) AS members FROM sessions WHERE user_id IS NOT NULL AND expires_at > ?").bind(nowSeconds()),
  ]);
  return {
    configured: vapidKeysFrom(env) !== null,
    membersOn: Number(on.results[0].members),
    membersSignedIn: Number(signedIn.results[0].members),
    daily: daily.results.map(({ day, sent, failed, opened }) => ({ day, sent: Number(sent), failed: Number(failed), opened: Number(opened) })),
  };
}

async function readStats(request, env) {
  await requireStaff(request, env, false);
  const asked = new URL(request.url).searchParams.get("days") ?? "7";
  if (asked !== "7" && asked !== "30") throw new HttpError(400, "pick 7 or 30 days.");
  const days = Number(asked);
  try {
    return json({ days, ...await readTotals(env, days) });
  } catch (error) {
    if (!isTableMissing(error)) throw error;
    return json({ days, configured: false, membersOn: 0, membersSignedIn: 0, daily: [] });
  }
}

/** A write before the tables are there says that it isn't set up yet. */
const needsTables = (handler) => async (...given) => {
  try {
    return await handler(...given);
  } catch (error) {
    if (isTableMissing(error)) throw new HttpError(503, NOT_SET_UP);
    throw error;
  }
};

export const handlePushRoutes = routesFrom([
  { path: /^\/api\/me\/push$/, GET: readMine, strict: true },
  { path: /^\/api\/me\/push\/prefs$/, PUT: needsTables(savePrefs), strict: true },
  { path: /^\/api\/me\/push\/subscriptions$/, POST: needsTables(addDevice), strict: true },
  { path: /^\/api\/me\/push\/subscriptions\/([0-9]{1,15})$/, DELETE: needsTables(removeDevice), strict: true },
  { path: /^\/api\/me\/push\/unsubscribe$/, POST: needsTables(removeThisBrowser), strict: true },
  { path: /^\/api\/me\/push\/test$/, POST: needsTables(sendTest), strict: true },
  { path: /^\/api\/me\/push\/opened$/, POST: needsTables(countTap), strict: true },
  { path: /^\/api\/admin\/push-stats$/, GET: readStats },
]);
