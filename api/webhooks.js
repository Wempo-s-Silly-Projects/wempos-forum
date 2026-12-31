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

// A member's webhooks (the webhooks module), in Settings. The calls themselves
// are in webhook-calls.js.
//
//   GET    /api/webhooks           { webhooks, max, events }
//   POST   /api/webhooks           { url, events } -> 201 { id, secret }, the only time the secret shows
//   DELETE /api/webhooks/:id
//   POST   /api/webhooks/:id/test  sends a "ping" now -> { ok, status }; one that arrives switches it on
//
// A new one is off until its address has answered a test.
import { assertStaffTwoFactor, requireSignedInRead, requireUser } from "./core/auth.js";
import { randomToken } from "./core/crypto.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { configuredOrigin } from "./core/site.js";
import { isAdminOrOwner } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { canSignWebhooks, webhookSecret } from "./core/webhook-secret.js";
import { startMemberWrite } from "./core/writers.js";
import { isPublicHost, previewAddress } from "./link-preview.js";
import { MEMBER_EVENTS, MOST_WEBHOOKS, STAFF_EVENTS, sendPing } from "./webhook-calls.js";

const MOST_PER_MEMBER = 2;
const NO_STORE = Object.freeze({ "Cache-Control": "no-store" });

const eventsFor = (user) => (isAdminOrOwner(user.role) ? STAFF_EVENTS : MEMBER_EVENTS);

async function list(request, env) {
  const { user } = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const mine = await rows(db(env).prepare(
    "SELECT id, url, events, created_at, last_status, last_sent_at, off_at FROM webhooks WHERE user_id = ? ORDER BY id",
  ).bind(user.id));
  return json({
    webhooks: mine.map((row) => ({
      id: Number(row.id), url: row.url, events: String(row.events).split(","), createdAt: isoTime(row.created_at),
      lastStatus: row.last_status === null ? null : Number(row.last_status), lastSentAt: isoTime(row.last_sent_at), isOff: row.off_at !== null,
    })),
    max: MOST_PER_MEMBER,
    events: eventsFor(user),
  }, 200, NO_STORE);
}

/** The forum never calls itself. */
function isOwnHost(host, request, env) {
  const own = [request.url, configuredOrigin(env.SITE_ORIGIN)].filter((origin) => origin && URL.canParse(origin)).map((origin) => new URL(origin).hostname);
  return own.some((name) => host === name || host.endsWith(`.${name}`) || name.endsWith(`.${host}`));
}

async function readAddress(request, env, sent) {
  const url = previewAddress(sent);
  if (!url || isOwnHost(url.hostname.replace(/\.$/, ""), request, env)) throw new HttpError(400, "that has to be an https:// address on the internet, and not this forum's.");
  const fetcher = env.WEBHOOK_FETCH ?? ((...args) => fetch(...args));
  const isPublic = await isPublicHost(url.hostname, { fetcher, signal: AbortSignal.timeout(5000) }).catch(() => false);
  if (!isPublic) throw new HttpError(400, "couldn't find that address on the internet. check it for typos.");
  return url.href;
}

function readEvents(sent, offered) {
  if (!Array.isArray(sent) || !sent.length || !sent.every((event) => offered.includes(event))) {
    throw new HttpError(400, "pick at least one of the listed things to hear about.");
  }
  return offered.filter((event) => sent.includes(event));
}

async function create(request, env) {
  const user = await startMemberWrite(request, env, "webhooks:");
  await assertNotKidAccount(env, user.id);
  if (isAdminOrOwner(user.role)) assertStaffTwoFactor(user);
  if (!canSignWebhooks(env)) throw new HttpError(503, "webhooks aren't set up on this forum yet.");
  // Looking the name up is a request of ours to an address of theirs.
  await rateLimit(request, env, "link-preview", String(user.id));
  const { url: sentUrl, events: sentEvents } = await readJson(request);
  const events = readEvents(sentEvents, eventsFor(user));
  const url = await readAddress(request, env, sentUrl);
  const salt = randomToken(32);
  // The limit is in the statement, so two tabs can't both take the last place.
  const made = await db(env).prepare(
    "INSERT INTO webhooks (user_id, url, events, salt, created_at, off_at) SELECT ?1, ?2, ?3, ?4, ?5, ?5 " +
      `WHERE (SELECT COUNT(*) FROM webhooks WHERE user_id = ?1) < ${MOST_PER_MEMBER} RETURNING id`,
  ).bind(user.id, url, events.join(","), salt, nowSeconds()).first();
  if (!made) throw new HttpError(409, `you can have ${MOST_PER_MEMBER} webhooks. delete one first.`);
  return json({ id: Number(made.id), secret: await webhookSecret(env, salt) }, 201, NO_STORE);
}

async function remove(request, env, ctx, id) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", `webhooks:${user.id}`);
  if (!wroteRow(await db(env).prepare("DELETE FROM webhooks WHERE id = ? AND user_id = ?").bind(Number(id), user.id).run())) fail(404, "not_found");
  return json({ ok: true });
}

async function test(request, env, ctx, id) {
  const user = await startMemberWrite(request, env, "webhooks:");
  await assertNotKidAccount(env, user.id);
  await rateLimit(request, env, "link-preview", String(user.id));
  const hook = await db(env).prepare("SELECT id, url, salt FROM webhooks WHERE id = ? AND user_id = ?").bind(Number(id), user.id).first();
  if (!hook) fail(404, "not_found");
  const answer = await sendPing(env, hook);
  if (!answer) throw new HttpError(429, "that one was called a moment ago. wait 10 seconds and test it again.", { headers: { "Retry-After": "10" } });
  if (answer.isFull) throw new HttpError(409, `it arrived, but the forum already calls ${MOST_WEBHOOKS} addresses and that's the most it can. it stays off for now.`);
  return json({ ok: answer.ok, status: answer.status });
}

export const handleWebhookRoutes = routesFrom([
  { path: /^\/api\/webhooks$/, GET: list, POST: create, strict: true },
  { path: /^\/api\/webhooks\/([0-9]{1,15})$/, DELETE: remove, strict: true },
  { path: /^\/api\/webhooks\/([0-9]{1,15})\/test$/, POST: test, strict: true },
]);
