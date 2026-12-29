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

// Who handles removal requests (47 USC 223a) and how alerts reach them.
//
// The owner always can. The owner can also name second responders: admins
// (already allowed to see hidden posts) who say they're 18 or older. They can
// see, answer and decide requests. Naming responders, legal holds and the
// report packet stay with the owner.
//
// Alerts leave the forum two ways, because an in-forum bell only works for
// somebody who is already looking:
// - push, to phones and browsers the person signed up (tables and keys from
//   the push notifications feature; quietly none until those exist);
// - email, through the ALERT_EMAIL binding (Email Routing: free, but only to
//   addresses verified in our own Cloudflare account,
//   https://developers.cloudflare.com/email-service/platform/pricing/, read
//   2026-12-26), else through the recovery mailer when that's set up.
// The text never carries anything from the request itself.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { HttpError, json, readJson } from "./core/http.ts";
import { requireAdmin, requireSignedInRead, requireUser, type SignedInSession } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { mailConfigured, sendMail } from "./core/mailer.ts";
import { ROLE_ADMIN_DB, ROLE_OWNER_DB } from "./core/roles.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";
import { sendWebPush, vapidKeysFrom } from "./core/web-push.ts";
import { wroteRow } from "./core/write-result.ts";

type Row = Readonly<Record<string, unknown>>;
export const MAX_RESPONDERS = 5;
const MAX_DEVICES = 5;
const PANEL_PATH = "/take-it-down";
const EMAIL_SHAPE = /^[^\s@<>"',;:]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/i;

export interface RemovalPerson { readonly userId: number; readonly email: string | null }
export type AlertChannel = "push" | "email";
export interface AlertText { readonly title: string; readonly text: string; readonly url: string }
export interface AlertResult { readonly userId: number; readonly channel: AlertChannel; readonly ok: boolean }

// The owner(s) and every second responder who can act right now.
export async function removalPeople(db: ForumDb): Promise<RemovalPerson[]> {
  const { results = [] } = await db.prepare(
    // The few candidates first, by index: starting from users would read every member.
    `WITH candidates AS (SELECT id FROM users WHERE role = '${ROLE_OWNER_DB}' UNION SELECT user_id FROM removal_responders) ` +
      "SELECT u.id, r.alert_email FROM candidates c CROSS JOIN users u ON u.id = c.id LEFT JOIN removal_responders r ON r.user_id = u.id " +
      `WHERE (u.role = '${ROLE_OWNER_DB}' OR (r.user_id IS NOT NULL AND u.role = '${ROLE_ADMIN_DB}')) AND NOT ${ACTIVE_BAN_SQL("u.id")} ` +
      // The same rule as when they were added, in case the account changed since.
      `AND (u.role = '${ROLE_OWNER_DB}' OR (EXISTS (SELECT 1 FROM member_facts f WHERE f.user_id = u.id AND f.age_bracket = '18+') ` +
      "AND NOT EXISTS (SELECT 1 FROM kid_accounts k WHERE k.user_id = u.id))) ORDER BY u.id LIMIT 10",
  ).all<Row>();
  return results.map((row) => ({ userId: Number(row.id), email: typeof row.alert_email === "string" ? row.alert_email : null }));
}

// The owner, or a named second responder who is still an admin.
export async function requireResponder(request: Request, env: Env, mutating = true): Promise<SignedInSession> {
  const session = mutating ? await requireUser(request, env) : await requireSignedInRead(request, env);
  const allowed = (await removalPeople(forumDb(env))).some((person) => person.userId === Number(session.user.id));
  if (!allowed) throw new HttpError(403, "only the owner and their second responders can do that.");
  return session;
}

// ---- sending ---------------------------------------------------------------

export const alertEmailReady = (env: Env): boolean =>
  (typeof env.ALERT_EMAIL?.send === "function" && Boolean(env.ALERT_MAIL_FROM)) || mailConfigured(env);

async function emailOne(env: Env, to: string, alert: AlertText): Promise<boolean> {
  const text = `${alert.text}\n\n${alert.url}\n`;
  if (typeof env.ALERT_EMAIL?.send === "function" && env.ALERT_MAIL_FROM) {
    try {
      await env.ALERT_EMAIL.send({ from: env.ALERT_MAIL_FROM, to, subject: alert.title, text });
      return true;
    } catch (error) {
      // The code only: the message can name the address.
      console.warn("alert email refused", (error as { code?: unknown } | null)?.code ?? "unknown");
    }
  }
  return sendMail(env, { to, subject: alert.title, text });
}

interface Device { readonly userId: number; readonly endpoint: string; readonly p256dh: string; readonly auth: string }

// Phones and browsers signed up for push. The table comes with the push
// feature's own migration; until then there simply are none.
async function devicesOf(db: ForumDb, people: readonly RemovalPerson[]): Promise<Device[]> {
  if (!people.length) return [];
  try {
    const { results = [] } = await db.prepare(
      `SELECT user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (${people.map(() => "?").join(", ")}) ORDER BY id DESC LIMIT 50`,
    ).bind(...people.map((person) => person.userId)).all<Row>();
    return people.flatMap((person) => results.filter((row) => Number(row.user_id) === person.userId).slice(0, MAX_DEVICES)
      .map((row) => ({ userId: person.userId, endpoint: String(row.endpoint), p256dh: String(row.p256dh), auth: String(row.auth) })));
  } catch (error) {
    if (/no such table/i.test(String(error))) return [];
    throw error;
  }
}

async function pushAll(env: Env, people: readonly RemovalPerson[], alert: AlertText): Promise<AlertResult[]> {
  const keys = vapidKeysFrom(env);
  if (!keys) return [];
  const options = { urgency: "high" as const, ttl: 6 * 60 * 60, topic: "removal-clock", ...(env.PUSH_FETCH ? { fetchFn: env.PUSH_FETCH } : {}) };
  const devices = await devicesOf(forumDb(env), people);
  const sent = await Promise.all(devices.map(async (device) => {
    const status = await sendWebPush(device, { type: "safety", title: alert.title, text: alert.text, url: PANEL_PATH, tag: "removal-clock" }, keys, options);
    return { userId: device.userId, ok: status >= 200 && status < 300 };
  }));
  return people.filter((person) => sent.some((push) => push.userId === person.userId))
    .map((person) => ({ userId: person.userId, channel: "push", ok: sent.some((push) => push.userId === person.userId && push.ok) }));
}

async function mailAll(env: Env, people: readonly RemovalPerson[], alert: AlertText): Promise<AlertResult[]> {
  if (!alertEmailReady(env)) return [];
  return Promise.all(people.flatMap((person) => (person.email ? [{ userId: person.userId, to: person.email }] : []))
    .map(async ({ userId, to }) => ({ userId, channel: "email" as const, ok: await emailOne(env, to, alert) })));
}

// Sends one alert to everybody, every way they have. One result per person
// and channel; `ok` means the push service or mail server took it.
export async function sendAlert(env: Env, people: readonly RemovalPerson[], alert: AlertText): Promise<AlertResult[]> {
  return (await Promise.all([pushAll(env, people, alert), mailAll(env, people, alert)])).flat();
}

// ---- managing responders ---------------------------------------------------

function readEmail(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const email = typeof raw === "string" ? raw.trim() : "";
  if (email.length > 254 || !EMAIL_SHAPE.test(email)) throw new HttpError(400, "that email address doesn't look right.");
  return email;
}

export interface ListedPerson { readonly userId: number; readonly username: string; readonly owner: boolean; readonly email: string | null; readonly devices: number }
export interface PeopleReport {
  readonly people: readonly ListedPerson[];
  readonly emailReady: boolean;
  readonly pushReady: boolean;
  // Nobody can be reached outside the forum: the panel shows this loudly.
  readonly unreachable: boolean;
}

// Alert addresses are the owner's to see; a responder sees only their own.
export async function peopleReport(env: Env, viewer: { readonly id: number; readonly owner: boolean }): Promise<PeopleReport> {
  const db = forumDb(env);
  const people = await removalPeople(db);
  const names = people.length
    ? (await db.prepare(`SELECT id, username, role FROM users WHERE id IN (${people.map(() => "?").join(", ")}) LIMIT 10`)
      .bind(...people.map((person) => person.userId)).all<Row>()).results ?? []
    : [];
  const pushReady = vapidKeysFrom(env) !== null;
  const emailReady = alertEmailReady(env);
  const devices = await devicesOf(db, people);
  const deviceCount = (userId: number) => devices.filter((device) => device.userId === userId).length;
  return {
    people: people.map((person) => {
      const user = names.find((row) => Number(row.id) === person.userId);
      return {
        userId: person.userId, username: String(user?.username ?? "?"), owner: user?.role === ROLE_OWNER_DB,
        email: viewer.owner || viewer.id === person.userId ? person.email : null, devices: deviceCount(person.userId),
      };
    }),
    emailReady,
    pushReady,
    unreachable: !people.some((person) => (person.email && emailReady) || (pushReady && deviceCount(person.userId) > 0)),
  };
}

async function addResponder(request: Request, env: Env): Promise<Response> {
  const session = await requireAdmin(request, env);
  const body = await readJson(request);
  const db = forumDb(env);
  const name = typeof body.username === "string" ? body.username.trim().replace(/^@/, "").toLowerCase() : "";
  const email = readEmail(body.email);
  const user = name ? await db.prepare(
    "SELECT u.id, u.role, f.age_bracket, EXISTS (SELECT 1 FROM kid_accounts k WHERE k.user_id = u.id) AS kid " +
      "FROM users u LEFT JOIN member_facts f ON f.user_id = u.id WHERE u.username_key = ? LIMIT 1",
  ).bind(name).first<Row>() : null;
  if (!user) throw new HttpError(404, ERROR_CODES.member_not_found);
  if (user.role !== ROLE_OWNER_DB) {
    if (user.role !== ROLE_ADMIN_DB) throw new HttpError(400, "make them an admin first: second responders have to be able to see hidden posts.");
    if (user.age_bracket !== "18+" || Number(user.kid)) throw new HttpError(400, "second responders have to be 18 or older, and this account doesn't say that.");
  }
  const others = Number((await db.prepare("SELECT COUNT(*) AS n FROM removal_responders WHERE user_id <> ?").bind(user.id).first<Row>())?.n);
  if (others >= MAX_RESPONDERS) throw new HttpError(400, `up to ${MAX_RESPONDERS} people can answer requests.`);
  await db.prepare(
    "INSERT INTO removal_responders (user_id, alert_email, added_by, created_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET alert_email = excluded.alert_email",
  ).bind(user.id, email, Number(session.user.id), nowSeconds()).run();
  return json({ added: true, ...(await peopleReport(env, { id: Number(session.user.id), owner: true })) }, 201);
}

async function dropResponder(request: Request, env: Env, userId: number): Promise<Response> {
  const session = await requireAdmin(request, env);
  const result = await forumDb(env).prepare("DELETE FROM removal_responders WHERE user_id = ?").bind(userId).run();
  if (!wroteRow(result)) throw new HttpError(404, ERROR_CODES.member_not_found);
  return json({ removed: true, ...(await peopleReport(env, { id: Number(session.user.id), owner: true })) });
}

export const responderUrl = (env: Env): string => `${String(env.SITE_ORIGIN ?? "").replace(/\/$/, "")}${PANEL_PATH}`;

// "Send me a test alert": proves the whole path before it matters.
async function testAlert(request: Request, env: Env): Promise<Response> {
  const session = await requireResponder(request, env);
  const me = (await removalPeople(forumDb(env))).filter((person) => person.userId === Number(session.user.id));
  const results = await sendAlert(env, me, {
    title: "Test alert from the forum", text: "This is a test of the removal request alerts. Nothing to do!", url: responderUrl(env),
  });
  return json({ results: results.map((result) => ({ channel: result.channel, ok: result.ok })) });
}

const RESPONDER_ROUTE = /^\/api\/admin\/removal-responders\/([0-9]{1,15})$/;

export async function handleRemovalPeopleRoutes(request: Request, env: Env, path: string, method: string): Promise<Response | null> {
  if (!path.startsWith("/api/admin/removal-responders")) return null;
  if (path === "/api/admin/removal-responders" && method === "POST") return addResponder(request, env);
  if (path === "/api/admin/removal-responders/test" && method === "POST") return testAlert(request, env);
  const one = RESPONDER_ROUTE.exec(path);
  if (one && method === "DELETE") return dropResponder(request, env, Number(one[1]));
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
