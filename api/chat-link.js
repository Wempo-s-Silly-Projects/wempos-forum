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

// Linking a Wempo Chat account to a forum account, the forum's half. A member
// proves "this forum account is mine", so the chat can show their old chats.
//
//   GET  /api/chat-link/start?state=...  the member's browser, signed in here:
//        makes a one-time code and sends the browser back to the chat with it
//   POST /api/chat-link/redeem           the chat's Worker trades { code, state }
//        for { forumUserId, username }
//
// The chat makes `state` for one signed-in chat account and only finishes for
// that same account, so a link someone else sends you can't attach your forum
// account to theirs. That's why a GET from another site is fine here: keep the
// chat's check if you touch either side. The code lives a minute, works once
// and is worthless without CHAT_LINK_TOKEN, the secret both Workers hold.
import { requireAccountsV2 } from "./core/accounts-v2.js";
import { assertNotBanned, readSession } from "./core/auth.js";
import { equalConstantTime, randomToken, sha256Hex } from "./core/crypto.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const CODE_SECONDS = 60;
const STATE_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;
const CODE_SHAPE = /^[A-Za-z0-9_-]{32,64}$/;
const NOT_SET_UP = "chat linking is not configured.";

// The only place a browser is ever sent: the chat's own origin, from config.
function chatOrigin({ CHAT_ORIGIN }) {
  const url = URL.parse(CHAT_ORIGIN ?? "");
  if (url?.protocol !== "https:" || url.origin !== CHAT_ORIGIN) throw new HttpError(503, NOT_SET_UP);
  return url.origin;
}

const sendTo = (location) => new Response(null, {
  status: 302,
  headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
});

async function mayLink(env, session) {
  try {
    await assertNotBanned(env, session.user.id);
    await requireAccountsV2(env, session);
    return true;
  } catch (error) {
    if (error instanceof HttpError && error.status === 403) return false;
    throw error;
  }
}

async function start(request, env) {
  const chat = chatOrigin(env);
  const state = new URL(request.url).searchParams.get("state") ?? "";
  if (!STATE_SHAPE.test(state)) throw new HttpError(400, "that link is not valid.");
  const session = await readSession(request, env);
  if (!session?.user) return sendTo(chat + "/?link=forum_signed_out");
  const userId = session.user.id;
  await rateLimit(request, env, "login", "chat-link:" + userId);
  if (!(await mayLink(env, session))) return sendTo(chat + "/?link=forum_refused");
  const code = randomToken(32);
  const now = nowSeconds();
  await db(env).batch([
    db(env).prepare("DELETE FROM chat_link_codes WHERE expires_at <= ? OR user_id = ?").bind(now, userId),
    db(env).prepare("INSERT INTO chat_link_codes (code_hash, state_hash, user_id, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex(code), await sha256Hex(state), userId, now + CODE_SECONDS),
  ]);
  return sendTo(`${chat}/api/link/forum/callback?code=${code}&state=${state}`);
}

// A wrong token and a missing one get the same answer.
function requireChatToken(request, env) {
  if (!env.CHAT_LINK_TOKEN || typeof env.CHAT_LINK_TOKEN !== "string") throw new HttpError(503, NOT_SET_UP);
  if (!equalConstantTime(request.headers.get("X-Chat-Link-Token") ?? "", env.CHAT_LINK_TOKEN)) throw new HttpError(403, "chat link refused.");
}

/** Who the code belongs to, or null. Using it up is what makes it work once. */
async function spendCode(env, code, state) {
  if (!CODE_SHAPE.test(code) || !STATE_SHAPE.test(state)) return null;
  const codeHash = await sha256Hex(code);
  const member = await db(env).prepare(
    "SELECT u.id, u.username FROM chat_link_codes c JOIN users u ON u.id = c.user_id " +
      "WHERE c.code_hash = ? AND c.state_hash = ? AND c.expires_at > ?",
  ).bind(codeHash, await sha256Hex(state), nowSeconds()).first();
  if (!member) return null;
  const spent = await db(env).prepare("DELETE FROM chat_link_codes WHERE code_hash = ?").bind(codeHash).run();
  const isAllowed = wroteRow(spent) && await assertNotBanned(env, member.id).then(() => true, () => false);
  return isAllowed ? member : null;
}

async function redeem(request, env) {
  requireChatToken(request, env);
  const { code, state } = await readJson(request);
  const member = await spendCode(env, typeof code === "string" ? code : "", typeof state === "string" ? state : "");
  if (!member) throw new HttpError(400, "that code is not valid.");
  return json({ forumUserId: Number(member.id), username: member.username });
}

export const handleChatLinkRoutes = routesFrom([
  { path: /^\/api\/chat-link\/start$/, GET: start },
  { path: /^\/api\/chat-link\/redeem$/, POST: redeem },
]);
