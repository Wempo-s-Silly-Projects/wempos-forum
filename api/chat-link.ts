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

// Linking a Wempo Chat account to a forum account: the forum's half.
// Wempo Chat is its own app with its own accounts; a member can prove "this
// forum account is mine" so the chat can show them their old forum chats.
//
//   GET  /api/chat-link/start?state=…  (the member's browser, signed in here)
//        makes a one-time code and sends the browser back to the chat with it.
//   POST /api/chat-link/redeem {code, state}  (the chat's Worker, not a browser)
//        trades the code for { forumUserId, username }.
//
// Trust model: the chat made `state` for one signed-in chat account and only
// finishes for that same account, so a link somebody else sends you can't
// attach your forum account to their chat account. That check lives in Wempo
// Chat (src/accounts.mjs finishForumLink deletes the state only WHERE
// account_id is the browser's own chat account) and its test "forum link:
// start, come back with a code" pins it ("someone else can't spend alice's
// state"). A cross-site GET here is fine because of it: keep it if you touch
// either side. The code goes to the
// member's own browser, lives a minute, works once, and is useless without
// env.CHAT_LINK_TOKEN (a secret on BOTH workers, never in git; the
// constant-time compare below is the whole auth for redeem). Only ids and
// usernames ever leave: no email, no hash, no session.
import { wroteRow } from "./core/write-result.ts";
import { forumDb } from "./core/forum-db.ts";
import { requireAccountsV2 } from "./core/accounts-v2.ts";
import { assertNotBanned, readSession } from "./core/auth.ts";
import { equalConstantTime, nowSeconds, randomToken, sha256Hex } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";

const CODE_TTL_SECONDS = 60;
const STATE_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;
const CODE_SHAPE = /^[A-Za-z0-9_-]{32,64}$/;

// The one place the browser may be sent: the chat's own origin, from config.
function chatOrigin(env: Env) {
  try {
    const url = new URL(env.CHAT_ORIGIN ?? "");
    if (url.protocol === "https:" && url.origin === env.CHAT_ORIGIN) return url.origin;
  } catch {
    // not set, or not an origin: linking is off
  }
  throw new HttpError(503, "chat linking is not configured.");
}

function sendTo(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

async function startLink(request: Request, env: Env, url: URL) {
  const chat = chatOrigin(env);
  const state = url.searchParams.get("state") || "";
  if (!STATE_SHAPE.test(state)) throw new HttpError(400, "that link is not valid.");
  const session = await readSession(request, env);
  if (!session?.user) return sendTo(chat + "/?link=forum_signed_out");
  await rateLimit(request, env, "login", "chat-link:" + session.user.id);
  try {
    await assertNotBanned(env, session.user.id);
    await requireAccountsV2(env, session);
  } catch (error) {
    if (error instanceof HttpError && error.status === 403) return sendTo(chat + "/?link=forum_refused");
    throw error;
  }
  const code = randomToken(32);
  const now = nowSeconds();
  await forumDb(env).batch([
    forumDb(env).prepare("DELETE FROM chat_link_codes WHERE expires_at <= ? OR user_id = ?").bind(now, session.user.id),
    forumDb(env).prepare("INSERT INTO chat_link_codes (code_hash, state_hash, user_id, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex(code), await sha256Hex(state), session.user.id, now + CODE_TTL_SECONDS),
  ]);
  return sendTo(chat + "/api/link/forum/callback?code=" + code + "&state=" + state);
}

// A present-but-wrong token gets the same 403 as no token at all.
function requireChatLinkToken(request: Request, env: Env) {
  const expected = env.CHAT_LINK_TOKEN;
  if (!expected || typeof expected !== "string") throw new HttpError(503, "chat linking is not configured.");
  if (!equalConstantTime(request.headers.get("X-Chat-Link-Token") || "", expected)) {
    throw new HttpError(403, "chat link refused.");
  }
}

async function redeemLink(request: Request, env: Env) {
  requireChatLinkToken(request, env);
  const body = await readJson(request);
  const code = typeof body.code === "string" ? body.code : "";
  const state = typeof body.state === "string" ? body.state : "";
  const refused = new HttpError(400, "that code is not valid.");
  if (!CODE_SHAPE.test(code) || !STATE_SHAPE.test(state)) throw refused;
  const codeHash = await sha256Hex(code);
  const row = await forumDb(env).prepare(
    "SELECT c.user_id, u.username FROM chat_link_codes c JOIN users u ON u.id = c.user_id " +
      "WHERE c.code_hash = ? AND c.state_hash = ? AND c.expires_at > ? LIMIT 1",
  ).bind(codeHash, await sha256Hex(state), nowSeconds()).first();
  if (!row) throw refused;
  // Single use: whoever deletes the row wins; a second redeem finds nothing.
  const spent = await forumDb(env).prepare("DELETE FROM chat_link_codes WHERE code_hash = ?").bind(codeHash).run();
  if (!wroteRow(spent)) throw refused;
  try {
    await assertNotBanned(env, Number(row.user_id));
  } catch {
    throw refused;
  }
  return json({ forumUserId: Number(row.user_id), username: row.username });
}

export async function handleChatLinkRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/chat-link/start" && method === "GET") return startLink(request, env, url);
  if (path === "/api/chat-link/redeem" && method === "POST") return redeemLink(request, env);
  return null;
}
