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

// Phone notifications (Web Push) for members who turn them on in Settings.
// docs/push-notifications.md is the owner's guide; migration 0134 the tables.
//
//   GET    /api/me/push                    set up? the public key, my prefs, my devices
//   PUT    /api/me/push/prefs              {reply, mention, dm, dmPreview}
//   POST   /api/me/push/subscriptions      {endpoint, keys: {p256dh, auth}, label}
//   DELETE /api/me/push/subscriptions/:id  remove one of my devices
//   POST   /api/me/push/unsubscribe        {endpoint} (this browser turned it off)
//   POST   /api/me/push/test               a test buzz to my devices
//   POST   /api/me/push/opened             {type, at}: a tap within the hour (a daily total)
//   GET    /api/admin/push-stats?days=7    staff: totals per day, how many turned it on
//
// Inert without the owner's VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY /
// VAPID_SUBJECT Worker secrets: GET says configured:false, subscribing is a
// 503, and the senders return before touching the database.
//
// Sending is detached (ctx.waitUntil) and never blocks or fails the write
// that caused it. Each event costs at most 2 database calls (one SELECT, one
// batch for cleanup + last-success) and MAX_PUSH_SENDS_PER_EVENT fetches,
// well inside the free plan's per-invocation limits.
//
// Who gets a buzz (checked again at send time, in the SELECT):
// - replies/mentions ride the notification rows the write just made, so the
//   recipient's notification mutes, thread mutes and blocks already apply;
//   on top, the post must pass the visibility law for that recipient (public
//   chain, unbanned authors, no block pair) — staff included, so a hidden
//   post never buzzes anyone's lock screen;
// - private messages: the other member(s) of the conversation, never across
//   a block pair, never from an actively banned sender.
// - either way, only to a browser whose own sign-in is still good (the row
//   goes with its session, migration 0134) and never to a banned member.
// Lock-screen privacy: a private message shows no sender and no text unless
// the member picked "who it's from" or "who and the text" (dm_preview).
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { assertNotBanned, requireSignedInRead, requireStaff, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { maskedExcerpt } from "./core/spoilers.ts";
import { ACTIVE_BAN_SQL, viewablePostForViewerSql } from "./core/visibility.ts";
import { isAllowedPushEndpoint, sendWebPush, vapidKeysFrom, type VapidKeys } from "./core/web-push.ts";
import { ANALYTICS_WINDOWS, RETENTION_DAYS, utcDay } from "./analytics.ts";
import { executionContextFor } from "./search-index.ts";

export const MAX_PUSH_DEVICES_PER_MEMBER = 10;
// Free plan: 50 subrequests per invocation, shared with the request itself.
export const MAX_PUSH_SENDS_PER_EVENT = 10;
export const DM_PREVIEW_CHARS = 100;
export const DM_PREVIEWS: readonly string[] = Object.freeze(["none", "sender", "text"]);
// A tap counts as "came back because of it" for this long after the push.
export const OPENED_WINDOW_SECONDS = 3600;
const LABEL_MAX = 60;
const MENTION_LABEL_PREFIX = "You were mentioned by ";
const TABLE = "push_subscriptions";

type Row = Readonly<Record<string, unknown>>;
export interface PushPayload {
  readonly type: "reply" | "mention" | "thread" | "dm" | "test";
  readonly actor?: string;
  readonly text?: string;
  readonly picture?: boolean;
  readonly url: string;
  readonly tag: string;
}
type CountedKind = "reply" | "mention" | "thread" | "dm";
const COUNTED_KINDS: readonly CountedKind[] = Object.freeze(["reply", "mention", "thread", "dm"]);
const isCountedKind = (value: unknown): value is CountedKind => COUNTED_KINDS.some((kind) => kind === value);
interface SendResult { readonly id: number; readonly type: PushPayload["type"]; readonly status: number }
const isGone = ({ status }: SendResult): boolean => status === 404 || status === 410;
const isSent = ({ status }: SendResult): boolean => status >= 200 && status < 300;

export const pushKeys = (env: Env): VapidKeys | null => vapidKeysFrom(env);

// ---- sending ----------------------------------------------------------------

// One upsert per kind: today's totals. Tests aren't counted.
function dailyCountStatements(db: ForumDb, results: readonly SendResult[]): ForumStatement[] {
  return COUNTED_KINDS.flatMap((kind) => {
    const ofKind = results.filter((r) => r.type === kind);
    if (ofKind.length === 0) return [];
    const sent = ofKind.filter(isSent).length;
    const gone = ofKind.filter(isGone).length;
    return [db.prepare(
      "INSERT INTO push_daily (day, kind, sent, failed, gone) VALUES (?, ?, ?, ?, ?) ON CONFLICT(day, kind) DO UPDATE SET " +
      "sent = sent + excluded.sent, failed = failed + excluded.failed, gone = gone + excluded.gone",
    ).bind(utcDay(), kind, sent, ofKind.length - sent - gone, gone)];
  });
}

async function deliver(env: Env, keys: VapidKeys, rows: readonly Row[], payloadFor: (row: Row) => PushPayload,
  options: { urgency?: "normal" | "high"; topic?: string } = {}): Promise<{ sent: number; removed: number }> {
  const fetchFn = env.PUSH_FETCH ?? fetch;
  const at = nowSeconds();
  const results: SendResult[] = await Promise.all(rows.slice(0, MAX_PUSH_SENDS_PER_EVENT).map(async (row) => {
    const payload = payloadFor(row);
    return {
      id: Number(row.id),
      type: payload.type,
      status: await sendWebPush(
        { endpoint: String(row.endpoint), p256dh: String(row.p256dh), auth: String(row.auth) },
        { ...payload, at }, keys, { fetchFn, urgency: options.urgency ?? "normal", ...(options.topic ? { topic: options.topic } : {}) },
      ),
    };
  }));
  // 404/410 = the browser dropped this device: forget it.
  const gone = results.filter(isGone).map((r) => r.id);
  const ok = results.filter(isSent).map((r) => r.id);
  const db = forumDb(env);
  const statements: ForumStatement[] = dailyCountStatements(db, results);
  if (gone.length > 0) {
    statements.push(db.prepare("DELETE FROM " + TABLE + " WHERE id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify(gone)));
  }
  if (ok.length > 0) {
    statements.push(db.prepare("UPDATE " + TABLE + " SET last_success_at = ? WHERE id IN (SELECT value FROM json_each(?))")
      .bind(nowSeconds(), JSON.stringify(ok)));
  }
  if (statements.length > 0) await db.batch(statements);
  return { sent: ok.length, removed: gone.length };
}

// Runs `work` detached on the request's ExecutionContext. Returns the task
// (always resolves) so tests can await it; callers must not await it.
function detach(request: Request | null, label: string, work: () => Promise<unknown>): Promise<void> {
  const task = Promise.resolve().then(work).then(() => undefined, (error: unknown) => {
    console.error("Push " + label + " failed (the write itself succeeded):", error);
  });
  try {
    executionContextFor(request)?.waitUntil?.(task);
  } catch (error) {
    console.error("Push " + label + " could not be scheduled:", error);
  }
  return task;
}

// Only a device whose own sign-in is still good, and never a banned member's.
// Everyone's newest device goes before anyone's second one, so one person's
// ten devices can't use up an event's sends.
const LIVE_DEVICE_SQL = "JOIN sessions live ON live.token_hash = s.session_hash AND live.user_id = s.user_id " +
  "AND live.expires_at > CAST(strftime('%s','now') AS INTEGER) ";
const NOT_BANNED_SQL = "NOT " + ACTIVE_BAN_SQL("s.user_id");
const DEVICE_TURN_SQL = "ROW_NUMBER() OVER (PARTITION BY s.user_id ORDER BY s.id DESC) AS turn";

// The notification rows a new post/reply just made, joined to the
// recipients' devices, re-checked against the visibility law per recipient.
// Binds: post id, actor id, limit.
export const POST_PUSH_SQL =
  "SELECT s.id, s.endpoint, s.p256dh, s.auth, n.target_post_id, " +
  "CASE WHEN n.label IS NOT NULL THEN 'mention' " +
  "WHEN EXISTS (SELECT 1 FROM posts tp WHERE tp.id = n.target_post_id AND tp.author_id = n.user_id) THEN 'reply' " +
  "ELSE 'thread' END AS kind, " + DEVICE_TURN_SQL + " " +
  "FROM notifications n JOIN " + TABLE + " s ON s.user_id = n.user_id " + LIVE_DEVICE_SQL +
  "LEFT JOIN push_prefs pp ON pp.user_id = n.user_id " +
  "WHERE n.reply_id = ?1 AND n.user_id <> ?2 AND n.read_at IS NULL AND (" +
  "(n.label IS NULL AND COALESCE(pp.reply, 1) = 1) OR " +
  "(n.label LIKE '" + MENTION_LABEL_PREFIX + "%' AND COALESCE(pp.mention, 1) = 1)) AND " +
  NOT_BANNED_SQL + " AND " + viewablePostForViewerSql("n.reply_id", "n.user_id") +
  // Then the people it's about first: mentioned, replied to, following.
  " ORDER BY turn, CASE kind WHEN 'mention' THEN 0 WHEN 'reply' THEN 1 ELSE 2 END, s.id LIMIT ?3";

// After a new public post or reply and its notification fan-out.
export function schedulePostPush(env: Env, request: Request | null,
  { postId, actorId, actorUsername }: { postId: number; actorId: number; actorUsername: unknown }): Promise<void> {
  const keys = pushKeys(env);
  if (!keys || !Number.isSafeInteger(postId) || postId < 1) return Promise.resolve();
  return detach(request, "post", async () => {
    const rows = (await forumDb(env).prepare(POST_PUSH_SQL)
      .bind(postId, actorId, MAX_PUSH_SENDS_PER_EVENT).all<Row>()).results || [];
    if (rows.length === 0) return;
    await deliver(env, keys, rows, (row) => ({
      type: row.kind === "mention" ? "mention" : row.kind === "reply" ? "reply" : "thread",
      actor: String(actorUsername ?? ""),
      url: "/posts/" + Number(row.target_post_id),
      tag: "post-" + postId,
    }));
  });
}

const DM_SENDER_OK_SQL = (senderExpr: string, recipientExpr: string): string =>
  "NOT " + ACTIVE_BAN_SQL(senderExpr) + " AND NOT EXISTS (SELECT 1 FROM blocks bk WHERE " +
  "(bk.blocker_id = " + senderExpr + " AND bk.blocked_id = " + recipientExpr + ") OR " +
  "(bk.blocked_id = " + senderExpr + " AND bk.blocker_id = " + recipientExpr + "))";
const DM_SELECT = "SELECT s.id, s.endpoint, s.p256dh, s.auth, COALESCE(pp.dm_preview, 'none') AS preview, " + DEVICE_TURN_SQL + " " +
  "FROM " + TABLE + " s " + LIVE_DEVICE_SQL + "LEFT JOIN push_prefs pp ON pp.user_id = s.user_id WHERE COALESCE(pp.dm, 1) = 1 AND " +
  NOT_BANNED_SQL + " AND ";
// Binds: sender, thread id, limit.
export const DM_THREAD_PUSH_SQL = DM_SELECT +
  "s.user_id = (SELECT CASE WHEN t.user_a = ?1 THEN t.user_b ELSE t.user_a END FROM dm_threads t " +
  "WHERE t.id = ?2 AND (t.user_a = ?1 OR t.user_b = ?1)) AND " + DM_SENDER_OK_SQL("?1", "s.user_id") +
  " ORDER BY turn, s.id LIMIT ?3";
// Binds: sender, group id, limit.
export const DM_GROUP_PUSH_SQL = DM_SELECT +
  "s.user_id IN (SELECT gm.user_id FROM dm_group_members gm WHERE gm.group_id = ?2 AND gm.user_id <> ?1) " +
  "AND EXISTS (SELECT 1 FROM dm_group_members me WHERE me.group_id = ?2 AND me.user_id = ?1) AND " +
  DM_SENDER_OK_SQL("?1", "s.user_id") + " ORDER BY turn, s.id LIMIT ?3";

const IMAGE_BODY = /^\[img:[0-9a-f-]{36}\]$/i;

// What a private message may show on the lock screen, per the member's pick.
export function dmPayload(preview: unknown, senderName: string, body: string, tag: string): PushPayload {
  const base = { type: "dm" as const, url: "/", tag };
  if (preview === "sender") return { ...base, actor: senderName };
  if (preview === "text") {
    if (IMAGE_BODY.test(body.trim())) return { ...base, actor: senderName, picture: true };
    return { ...base, actor: senderName, text: maskedExcerpt(body, DM_PREVIEW_CHARS) };
  }
  return base; // 'none' and anything unexpected: no sender, no text.
}

export interface DmPushEvent {
  readonly senderId: number;
  readonly senderUsername: unknown;
  readonly threadId?: number | null;
  readonly groupId?: number | null;
  readonly body: string;
}

// After a private message (1:1 thread or group) was stored.
export function scheduleDmPush(env: Env, request: Request | null, event: DmPushEvent): Promise<void> {
  const keys = pushKeys(env);
  const threadId = event.threadId ?? null;
  const groupId = event.groupId ?? null;
  if (!keys || (threadId === null) === (groupId === null)) return Promise.resolve();
  return detach(request, "dm", async () => {
    const sql = threadId !== null ? DM_THREAD_PUSH_SQL : DM_GROUP_PUSH_SQL;
    const rows = (await forumDb(env).prepare(sql)
      .bind(event.senderId, threadId ?? groupId, MAX_PUSH_SENDS_PER_EVENT).all<Row>()).results || [];
    if (rows.length === 0) return;
    const tag = threadId !== null ? "dm-" + threadId : "dmg-" + String(groupId);
    await deliver(env, keys, rows, (row) => dmPayload(row.preview, String(event.senderUsername ?? ""), event.body, tag),
      { urgency: "high", topic: tag });
  });
}

// ---- routes -----------------------------------------------------------------

const NOT_SET_UP = "phone notifications aren't set up on this forum yet.";
const BAD_DEVICE = "that push device info doesn't look right.";
const isoOrNull = (seconds: unknown): string | null =>
  seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString();

async function readPushPrefs(env: Env, userId: number) {
  const row = await forumDb(env).prepare("SELECT reply, mention, dm, dm_preview FROM push_prefs WHERE user_id = ? LIMIT 1")
    .bind(userId).first<Row>();
  return {
    reply: row ? Number(row.reply) === 1 : true,
    mention: row ? Number(row.mention) === 1 : true,
    dm: row ? Number(row.dm) === 1 : true,
    dmPreview: row && DM_PREVIEWS.includes(String(row.dm_preview)) ? String(row.dm_preview) : "none",
  };
}

// The member's devices: label and times only (never the endpoint or keys).
export async function readPushDevices(env: Env, userId: number) {
  const rows = (await forumDb(env).prepare(
    "SELECT s.id, s.label, s.created_at, s.last_success_at FROM " + TABLE + " s " + LIVE_DEVICE_SQL + "WHERE s.user_id = ? ORDER BY s.id LIMIT ?",
  ).bind(userId, MAX_PUSH_DEVICES_PER_MEMBER).all<Row>()).results || [];
  return rows.map((row) => ({
    id: Number(row.id), label: String(row.label ?? ""),
    createdAt: isoOrNull(row.created_at), lastSuccessAt: isoOrNull(row.last_success_at),
  }));
}

const cleanLabel = (value: unknown): string =>
  // eslint-disable-next-line no-control-regex -- strip control characters from a device label
  (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "").slice(0, LABEL_MAX);

function readDevice(body: Readonly<Record<string, unknown>>) {
  const endpoint = body.endpoint;
  const keys = body.keys && typeof body.keys === "object" ? body.keys as Record<string, unknown> : null;
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (!isAllowedPushEndpoint(endpoint) || typeof p256dh !== "string" || typeof auth !== "string" ||
    !/^[A-Za-z0-9_-]{86,88}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22,24}={0,2}$/.test(auth)) {
    throw new HttpError(400, BAD_DEVICE);
  }
  return {
    endpoint: String(endpoint), p256dh: p256dh.replace(/=+$/, ""), auth: auth.replace(/=+$/, ""),
    label: cleanLabel(body.label),
    // The browser swapped its subscription by itself: the old one goes, and
    // the new row keeps its name.
    replaces: typeof body.replaces === "string" && body.replaces.length <= 1024 && body.replaces !== endpoint
      ? body.replaces : null,
  };
}

function readPrefsBody(body: Readonly<Record<string, unknown>>) {
  const { reply, mention, dm, dmPreview } = body;
  if (typeof reply !== "boolean" || typeof mention !== "boolean" || typeof dm !== "boolean" ||
    typeof dmPreview !== "string" || !DM_PREVIEWS.includes(dmPreview)) {
    throw new HttpError(400, "send reply, mention and dm as true/false and a dmPreview.");
  }
  return { reply, mention, dm, dmPreview };
}

async function handleAddDevice(request: Request, env: Env, userId: number, sessionHash: string) {
  if (!pushKeys(env)) throw new HttpError(503, NOT_SET_UP);
  const device = readDevice(await readJson(request));
  const db = forumDb(env);
  const replaced = device.replaces === null ? null : await db.prepare(
    "DELETE FROM " + TABLE + " WHERE endpoint = ? AND user_id = ? RETURNING label",
  ).bind(device.replaces, userId).first<Row>();
  const label = device.label || cleanLabel(replaced?.label);
  // Upsert on the endpoint (the device follows the account that said yes
  // last), then keep only this member's newest MAX devices.
  await db.batch([
    db.prepare(
      "INSERT INTO " + TABLE + " (user_id, session_hash, endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, session_hash = excluded.session_hash, p256dh = excluded.p256dh, auth = excluded.auth, " +
      "label = excluded.label, created_at = excluded.created_at, last_success_at = NULL",
    ).bind(userId, sessionHash, device.endpoint, device.p256dh, device.auth, label, nowSeconds()),
    db.prepare(
      "DELETE FROM " + TABLE + " WHERE user_id = ? AND id NOT IN (" +
      "SELECT id FROM " + TABLE + " WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT " + MAX_PUSH_DEVICES_PER_MEMBER + ")",
    ).bind(userId, userId),
  ]);
  return json({ devices: await readPushDevices(env, userId) }, 201);
}

async function handleTest(env: Env, userId: number) {
  const keys = pushKeys(env);
  if (!keys) throw new HttpError(503, NOT_SET_UP);
  const rows = (await forumDb(env).prepare(
    "SELECT s.id, s.endpoint, s.p256dh, s.auth FROM " + TABLE + " s " + LIVE_DEVICE_SQL + "WHERE s.user_id = ? ORDER BY s.id LIMIT ?",
  ).bind(userId, MAX_PUSH_SENDS_PER_EVENT).all<Row>()).results || [];
  const result = await deliver(env, keys, rows, () => ({ type: "test", url: "/?settings", tag: "test" }));
  return json({ ...result, devices: await readPushDevices(env, userId) });
}

// A tap on a notification sent in the last hour adds one to that day's total
// (never more than were sent). Nothing about who tapped is kept.
async function handleOpened(request: Request, env: Env) {
  const { type, at } = await readJson(request);
  const now = nowSeconds();
  if (!isCountedKind(type) || typeof at !== "number" || !Number.isSafeInteger(at) || at > now || at < now - OPENED_WINDOW_SECONDS) {
    throw new HttpError(400, "send the type and time of a notification from the last hour.");
  }
  await forumDb(env).prepare("UPDATE push_daily SET opened = MIN(opened + 1, sent) WHERE day = ? AND kind = ?")
    .bind(utcDay(0, at * 1000), type).run();
  return json({ ok: true });
}

// Staff: totals per day, and how many signed-in members turned it on.
async function handleStats(request: Request, env: Env, url: URL) {
  await requireStaff(request, env, false);
  const raw = url.searchParams.get("days") ?? "7";
  if (!Object.hasOwn(ANALYTICS_WINDOWS, raw)) throw new HttpError(400, "pick 7 or 30 days.");
  const days = Number(raw);
  const db = forumDb(env);
  const [, daily, on, signedIn] = await db.batch<Row>([
    db.prepare("DELETE FROM push_daily WHERE day < ?").bind(utcDay(RETENTION_DAYS)),
    db.prepare("SELECT day, SUM(sent) AS sent, SUM(failed + gone) AS failed, SUM(opened) AS opened FROM push_daily " +
      "WHERE day >= ? GROUP BY day ORDER BY day LIMIT ?").bind(utcDay(days - 1), days + 1),
    db.prepare("SELECT COUNT(DISTINCT s.user_id) AS n FROM " + TABLE + " s " + LIVE_DEVICE_SQL),
    db.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE user_id IS NOT NULL AND expires_at > ?").bind(nowSeconds()),
  ]);
  return json({
    configured: Boolean(pushKeys(env)),
    days,
    membersOn: Number(on?.results?.[0]?.n ?? 0),
    membersSignedIn: Number(signedIn?.results?.[0]?.n ?? 0),
    daily: (daily?.results ?? []).map((row) => ({
      day: String(row.day), sent: Number(row.sent), failed: Number(row.failed), opened: Number(row.opened),
    })),
  });
}

async function handleGet(request: Request, env: Env) {
  const { user } = await requireSignedInRead(request, env);
  const keys = pushKeys(env);
  return json({
    configured: Boolean(keys),
    // Private messages live on Wempo Chat while the forum's own are off.
    privateMessages: await isModuleOn(env, "chat", request),
    publicKey: keys ? keys.publicKey : null,
    prefs: await readPushPrefs(env, Number(user.id)),
    devices: await readPushDevices(env, Number(user.id)),
  });
}

const WRITE_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  "/api/me/push/prefs": "PUT",
  "/api/me/push/subscriptions": "POST",
  "/api/me/push/unsubscribe": "POST",
  "/api/me/push/test": "POST",
  "/api/me/push/opened": "POST",
});

async function handlePushRoute(request: Request, env: Env, path: string, method: string): Promise<Response | null> {
  if (path === "/api/me/push") {
    if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
    return handleGet(request, env);
  }
  const deleteOne = path.match(/^\/api\/me\/push\/subscriptions\/([0-9]{1,15})$/);
  const expected = deleteOne ? "DELETE" : Object.hasOwn(WRITE_ROUTES, path) ? WRITE_ROUTES[path] : null;
  if (!expected) return null;
  if (method !== expected) throw new HttpError(405, "that method isn't supported.");
  // requireUser = signed in + Origin + CSRF, like every other write.
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await rateLimit(request, env, "write", String(userId));
  const db = forumDb(env);
  // Removing your own device always works (banned members too).
  if (deleteOne) {
    await db.prepare("DELETE FROM " + TABLE + " WHERE id = ? AND user_id = ?").bind(Number(deleteOne[1]), userId).run();
    return json({ devices: await readPushDevices(env, userId) });
  }
  if (path === "/api/me/push/unsubscribe") {
    const endpoint = (await readJson(request)).endpoint;
    if (typeof endpoint !== "string" || endpoint.length > 1024) throw new HttpError(400, BAD_DEVICE);
    await db.prepare("DELETE FROM " + TABLE + " WHERE endpoint = ? AND user_id = ?").bind(endpoint, userId).run();
    return json({ devices: await readPushDevices(env, userId) });
  }
  if (path === "/api/me/push/opened") return handleOpened(request, env);
  await assertNotBanned(env, userId);
  if (path === "/api/me/push/subscriptions") return handleAddDevice(request, env, userId, session.tokenHash);
  if (path === "/api/me/push/test") return handleTest(env, userId);
  const prefs = readPrefsBody(await readJson(request));
  await db.prepare(
    "INSERT INTO push_prefs (user_id, reply, mention, dm, dm_preview, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(user_id) DO UPDATE SET reply = excluded.reply, mention = excluded.mention, dm = excluded.dm, " +
    "dm_preview = excluded.dm_preview, updated_at = excluded.updated_at",
  ).bind(userId, prefs.reply ? 1 : 0, prefs.mention ? 1 : 0, prefs.dm ? 1 : 0, prefs.dmPreview, nowSeconds()).run();
  return json({ prefs });
}

// The code may be live before migration 0134 is: then notifications are simply
// not set up yet. (A session or users error still surfaces as itself.)
const isTableMissing = (error: unknown): boolean =>
  /no such table: (?:main\.)?push_(?:subscriptions|prefs|daily)\b/.test(String((error as Error)?.message ?? error));

const PREFS_WITHOUT_A_ROW = Object.freeze({ reply: true, mention: true, dm: true, dmPreview: "none" });

export async function handlePushRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const stats = path === "/api/admin/push-stats" && method === "GET";
  if (!stats && path !== "/api/me/push" && !path.startsWith("/api/me/push/")) return null;
  try {
    return stats ? await handleStats(request, env, url) : await handlePushRoute(request, env, path, method);
  } catch (error) {
    if (!isTableMissing(error)) throw error;
    // Reads got past their sign-in or staff check before touching the tables.
    if (stats) return json({ configured: false, days: Number(url.searchParams.get("days") ?? "7"), membersOn: 0, membersSignedIn: 0, daily: [] });
    if (path === "/api/me/push") {
      return json({ configured: false, privateMessages: false, publicKey: null, prefs: PREFS_WITHOUT_A_ROW, devices: [] });
    }
    throw new HttpError(503, NOT_SET_UP);
  }
}
