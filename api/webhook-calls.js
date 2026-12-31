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

// Webhooks: the forum calls a member's address when something happens. This
// file sends the calls, api/webhooks.js is the settings page's side.
//
// The call goes out right after the write, once the member has their answer.
// When it doesn't arrive it's kept, and tried again by the minute job: after
// 1, 4 and 16 minutes, then never. An address that keeps failing is switched
// off, and one that never answered a test isn't on yet: the forum doesn't call
// a stranger's site because a member typed it in.
//
// A call holds ids, a board, a name and a time, never the words of a post, so
// a post that is hidden or edited later was never handed out. Whether the
// webhook's owner may know about the post is asked again for every try, and a
// webhook is always a plain member, the owner's too. Only current admins hear
// about reports. Nobody hears about what they did themselves: a bot can't
// answer itself in a circle.
//
// Signed the Standard Webhooks way (https://www.standardwebhooks.com). A member
// picks the address, so it goes through the same checks as a link preview, and
// a redirect is a failure.
//
// The free plan allows 50 outgoing requests per run, six at a time. One call can
// take three (two at once to look the name up), so MOST_WEBHOOKS calls and
// MOST_SENDS phone notifications (push.js) fit together, and they go AT_ONCE at
// a time: a slow address must not use up the time of the one behind it. In the
// minute job the import tool wants most of the 50, so MOST_RETRIES is small.
// Every failure is a few rows of the day's 100,000, so few tries are kept.
import { inBackground } from "./core/background.js";
import { GENERAL_BOARD } from "./core/boards.js";
import { hmacBase64, webhookKey } from "./core/webhook-secret.js";
import { db, isoTime, nowSeconds, rows, unlessTableMissing, wroteRow } from "./core/db.js";
import { MEMBER_APPROVAL_MODULE } from "./core/auth.js";
import { isModuleOn } from "./core/modules.js";
import { unlistedFilterSql } from "./core/post-flags.js";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.js";
import { ACTIVE_BAN_SQL, viewablePostSql } from "./core/visibility.js";
import { isPublicHost, previewAddress } from "./link-preview.js";
import { mentionedNames } from "./mentions.js";
import { mutedKindSql, mutedThreadSql } from "./notifications.js";

export const WEBHOOKS_MODULE = "webhooks";
/** On the whole forum. */
export const MOST_WEBHOOKS = 12;
export const MOST_ATTEMPTS = 4;
export const MOST_RETRIES = 3;
/** What those can ask of the minute's 50 (api/import/tick.js leaves them). */
export const RETRY_REQUESTS = MOST_RETRIES * 3;
const AT_ONCE = 3;
export const OFF_AFTER_FAILURES = 20;
const MOST_WAITING = 10;
/** So many failures in a row and an address gets no second tries, only new calls. */
const NO_RETRY_AFTER = 5;
const PING_EVERY_SECONDS = 10;
const TIMEOUT_MS = 5000;
const NOTE_EVERY_SECONDS = 600;
const GONE = 410;

const POST = "post.created";
const REPLY = "reply.created";
const MENTION = "mention.created";
const REPORT = "report.created";
// A report about a profile counts in its own table, so it needs its own type.
const PROFILE_REPORT = "report.created:profile";
/** What everybody can pick, and what only admins can. */
export const MEMBER_EVENTS = Object.freeze([POST, REPLY, MENTION]);
export const STAFF_EVENTS = Object.freeze([...MEMBER_EVENTS, REPORT]);
export const PING = "ping";

// ---- one call -----------------------------------------------------------------------

/** The answer's status, or 0 when there was none. */
async function call(env, hook, { id, type, at, data }) {
  const url = previewAddress(hook.url);
  if (!url) return 0;
  const fetcher = env.WEBHOOK_FETCH ?? ((...sent) => fetch(...sent));
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    if (!(await isPublicHost(url.hostname, { fetcher, signal }))) return 0;
    const body = JSON.stringify({ type, timestamp: isoTime(at), data });
    const sentAt = String(nowSeconds());
    const signature = await hmacBase64(await webhookKey(env, hook.salt), `${id}.${sentAt}.${body}`);
    const reply = await fetcher(url.href, {
      method: "POST", redirect: "manual", signal, body,
      headers: {
        "Content-Type": "application/json", "User-Agent": "WemposForumWebhooks/1.0",
        "webhook-id": id, "webhook-timestamp": sentAt, "webhook-signature": `v1,${signature}`,
      },
    });
    await reply.body?.cancel();
    return reply.status;
  } catch (error) {
    console.warn("a webhook call didn't arrive:", hook.id, error instanceof Error ? error.name : "unknown");
    return 0;
  }
}

const arrived = (status) => status >= 200 && status < 300;

/** What a try leaves behind. A call that arrives costs a write only every ten minutes. */
function afterCall(database, hook, status, now) {
  if (arrived(status)) {
    const isFresh = Number(hook.last_status) === status && Number(hook.last_sent_at) > now - NOTE_EVERY_SECONDS && Number(hook.failures) === 0;
    return isFresh ? [] : [database.prepare("UPDATE webhooks SET failures = 0, last_status = ?, last_sent_at = ? WHERE id = ?").bind(status, now, hook.id)];
  }
  return [
    database.prepare(
      "UPDATE webhooks SET failures = failures + 1, last_status = ?1, last_sent_at = ?2, " +
        "off_at = CASE WHEN ?1 = ?3 OR failures + 1 >= ?4 THEN ?2 ELSE off_at END WHERE id = ?5",
    ).bind(status, now, GONE, OFF_AFTER_FAILURES, hook.id),
    database.prepare("DELETE FROM webhook_calls WHERE webhook_id = ? AND EXISTS (SELECT 1 FROM webhooks WHERE id = webhook_id AND off_at IS NOT NULL)").bind(hook.id),
  ];
}

const keepForLater = (database, { hook, type, subject }, now) => database.prepare(
  "INSERT OR IGNORE INTO webhook_calls (webhook_id, type, subject_id, attempts, next_at) SELECT id, ?2, ?3, 1, ?4 FROM webhooks " +
    `WHERE id = ?1 AND off_at IS NULL AND failures < ${NO_RETRY_AFTER} AND (SELECT COUNT(*) FROM webhook_calls WHERE webhook_id = ?1) < ${MOST_WAITING}`,
).bind(hook.id, type, subject, now + 60);

// The same for every try, so whoever gets a call twice can tell.
const messageId = ({ hook, type, subject }) => `msg_${hook.id}_${type.replace(/[^a-z]+/g, "_")}_${subject}`;

const sendOne = (env, item) => call(env, item.hook, { id: messageId(item), type: item.type.split(":")[0], at: item.at, data: item.data });

/** Sends all of them, a few at a time, and answers their statuses. */
async function sendAll(env, items) {
  const statuses = [];
  for (let from = 0; from < items.length; from += AT_ONCE) {
    statuses.push(...await Promise.all(items.slice(from, from + AT_ONCE).map((item) => sendOne(env, item))));
  }
  return statuses;
}

// Only what is on counts, so nobody can keep a place with an address that's dead.
const HAS_ROOM = `(SELECT COUNT(*) FROM webhooks o WHERE o.off_at IS NULL AND o.id <> ?1 AND NOT ${ACTIVE_BAN_SQL("o.user_id")}) < ${MOST_WEBHOOKS}`;

/**
 * Tells one address that it works. A 2xx switches it on, when the forum has
 * room for one more. Null: it was tested a moment ago.
 */
export async function sendPing(env, hook) {
  const now = nowSeconds();
  const taken = await db(env).prepare("UPDATE webhooks SET last_sent_at = ?1 WHERE id = ?2 AND (last_sent_at IS NULL OR last_sent_at <= ?1 - ?3)")
    .bind(now, hook.id, PING_EVERY_SECONDS).run();
  if (!wroteRow(taken)) return null;
  const status = await call(env, hook, { id: `msg_${hook.id}_ping_${now}`, type: PING, at: now, data: {} });
  if (!arrived(status)) return { ok: false, status, isFull: false };
  const on = await db(env).prepare(`UPDATE webhooks SET failures = 0, off_at = NULL, last_status = ?2 WHERE id = ?1 AND ${HAS_ROOM}`).bind(hook.id, status).run();
  return { ok: true, status, isFull: !wroteRow(on) };
}

// ---- who hears about what ------------------------------------------------------------

const HOOK_COLUMNS = "w.id, w.url, w.salt, w.events, w.failures, w.last_status, w.last_sent_at";
const PARENT = "(SELECT up.parent_id FROM posts up WHERE up.id = p.parent_id)";
const ROOT = `COALESCE(${PARENT}, p.parent_id, p.id)`;

// ?1: the subject. ?2: one webhook, or null for all. ?3: 1 while an admin has to approve accounts.
const LIVE_HOOK = `w.off_at IS NULL AND (?2 IS NULL OR w.id = ?2) AND NOT ${ACTIVE_BAN_SQL("w.user_id")} ` +
  "AND NOT EXISTS (SELECT 1 FROM kid_accounts kid WHERE kid.user_id = w.user_id) " +
  "AND (?3 = 0 OR NOT EXISTS (SELECT 1 FROM user_approvals ap WHERE ap.user_id = w.user_id AND ap.status IN ('pending', 'rejected')))";
const POST_SQL = `SELECT ${HOOK_COLUMNS}, p.id AS post_id, p.parent_id, ${ROOT} AS root_id, p.board, p.created_at, a.username AS author, ` +
  `p.body, o.username_key AS owner_key, (${mutedKindSql("w.user_id", "mention")} OR ${mutedThreadSql("w.user_id", "p.id")}) AS mentions_muted ` +
  `FROM posts p JOIN users a ON a.id = p.author_id JOIN webhooks w ON w.user_id <> p.author_id JOIN users o ON o.id = w.user_id WHERE p.id = ?1 AND ${LIVE_HOOK} ` +
  `AND ${viewablePostSql("p.id", "w.user_id")}${unlistedFilterSql(ROOT)} ORDER BY w.id LIMIT ${MOST_WEBHOOKS}`;
const reportSql = (table) => `SELECT ${HOOK_COLUMNS}, r.id AS report_id, r.created_at FROM ${table} r JOIN webhooks w ON w.user_id <> r.reporter_id ` +
  `JOIN users u ON u.id = w.user_id WHERE r.id = ?1 AND r.status = 'open' AND ${LIVE_HOOK} ` +
  `AND u.role IN ('${ROLE_OWNER_DB}', '${ROLE_ADMIN_DB}') AND u.totp_enabled = 1 ORDER BY w.id LIMIT ${MOST_WEBHOOKS}`;
const REPORT_SQL = Object.freeze({ [REPORT]: reportSql("reports"), [PROFILE_REPORT]: reportSql("profile_reports") });

// Asked of the text itself: a reply to you that mentions you too leaves only the reply's notification.
const isMentioned = (row) => Number(row.mentions_muted) !== 1 && mentionedNames(row.body).includes(row.owner_key);
const wants = (row, event) => String(row.events).split(",").includes(event);

const postCall = (row, type) => ({
  hook: row, type, subject: Number(row.post_id), at: row.created_at,
  data: {
    id: Number(row.post_id), threadId: Number(row.root_id), parentId: row.parent_id === null ? null : Number(row.parent_id),
    board: row.board || GENERAL_BOARD, author: row.author, path: `/posts/${Number(row.post_id)}`,
  },
});

const reportCall = (row, type) => ({
  hook: row, type, subject: Number(row.report_id), at: row.created_at,
  data: { id: Number(row.report_id), about: type === REPORT ? "post" : "profile" },
});

/** Every call about one post or report, or only those of one webhook. */
async function callsAbout(env, { type, subject, hookId = null }) {
  const mustApprove = (await isModuleOn(env, MEMBER_APPROVAL_MODULE)) ? 1 : 0;
  const found = (sql) => rows(db(env).prepare(sql).bind(subject, hookId, mustApprove));
  if (REPORT_SQL[type]) return (await found(REPORT_SQL[type])).filter((row) => wants(row, REPORT)).map((row) => reportCall(row, type));
  return (await found(POST_SQL)).flatMap((row) => [
    ...(wants(row, MENTION) && isMentioned(row) ? [postCall(row, MENTION)] : []),
    ...(wants(row, row.parent_id === null ? POST : REPLY) ? [postCall(row, row.parent_id === null ? POST : REPLY)] : []),
  ]);
}

// The code can be live before its tables are.
const unlessMissing = (work) => unlessTableMissing("webhook", work);

async function sendNew(env, request, subject) {
  if (!(await isModuleOn(env, WEBHOOKS_MODULE, request))) return;
  // Somebody who follows replies and is mentioned in one gets two calls, but
  // the first MOST_WEBHOOKS go out now and the rest with the next minute.
  const calls = await callsAbout(env, subject);
  const now = nowSeconds();
  const statuses = await sendAll(env, calls.slice(0, MOST_WEBHOOKS));
  const database = db(env);
  const left = calls.flatMap((item, index) => {
    if (index >= MOST_WEBHOOKS) return [keepForLater(database, item, now - 60)];
    const after = afterCall(database, item.hook, statuses[index], now);
    return arrived(statuses[index]) ? after : [...after, keepForLater(database, item, now)];
  });
  if (left.length) await database.batch(left);
}

const tell = (env, request, ctx, subject) =>
  inBackground(ctx, "calling webhooks", () => unlessMissing(sendNew(env, request, subject)));

/** A post or reply is there for everybody to see. Call it after its notifications are stored. */
export const callAboutPost = (env, request, ctx, postId) => tell(env, request, ctx, { type: POST, subject: Number(postId) });
export const callAboutReport = (env, request, ctx, reportId) => tell(env, request, ctx, { type: REPORT, subject: Number(reportId) });
export const callAboutProfileReport = (env, request, ctx, reportId) => tell(env, request, ctx, { type: PROFILE_REPORT, subject: Number(reportId) });

// ---- the minute job -------------------------------------------------------------------

// Taking a call counts the try and sets the next one, so a run that dies, or
// two at once, can't send it again right away.
const TAKE_SQL = "UPDATE webhook_calls SET attempts = attempts + 1, next_at = ?1 + 60 * (1 << (2 * attempts)) WHERE (webhook_id, type, subject_id) IN " +
  `(SELECT webhook_id, type, subject_id FROM webhook_calls WHERE next_at <= ?1 ORDER BY next_at LIMIT ${MOST_RETRIES}) ` +
  "RETURNING webhook_id, type, subject_id, attempts";
const DROP_SQL = "DELETE FROM webhook_calls WHERE webhook_id = ? AND type = ? AND subject_id = ?";

async function retry(env, { webhook_id: hookId, type, subject_id: subject, attempts }, now) {
  const database = db(env);
  const drop = database.prepare(DROP_SQL).bind(hookId, type, subject);
  const item = (await callsAbout(env, { type, subject, hookId })).find((found) => found.type === type);
  // Nobody may know about it anymore, or nobody wants to.
  if (!item) return [drop];
  const status = await sendOne(env, item);
  const isDone = arrived(status) || Number(attempts) >= MOST_ATTEMPTS;
  return [...afterCall(database, item.hook, status, now), ...(isDone ? [drop] : [])];
}

async function sendWaiting(env) {
  if (!(await isModuleOn(env, WEBHOOKS_MODULE))) return;
  const now = nowSeconds();
  const due = await rows(db(env).prepare(TAKE_SQL).bind(now));
  const statements = (await Promise.all(due.map((row) => retry(env, row, now)))).flat();
  if (statements.length) await db(env).batch(statements);
}

export const retryWebhooks = (env) => unlessMissing(sendWaiting(env));

/** A new password also ends the webhooks that somebody else may have made. */
export const removeWebhooksOf = (env, userId) => unlessMissing(db(env).prepare("DELETE FROM webhooks WHERE user_id = ?").bind(userId).run());
