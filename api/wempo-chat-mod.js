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

// Wempo Chat moderation from the admin panel. Staff requests under
// /api/admin/wempo-chat/ go on to the chat's own /api/forum-mod/ door over the
// CHAT service binding. The forum proves itself with CHAT_LINK_TOKEN and says
// which role is asking; the chat decides what that role may do.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { HttpError, json } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const BODY_MAX_CHARS = 4096;
const PARAM_MAX_CHARS = 64;
const PASSED_ON = Object.freeze(["q", "before", "after"]);

function chatAddress(env, request, rest) {
  const target = new URL("/api/forum-mod/" + rest, env.CHAT_ORIGIN || "https://chat.wempos-forum.com");
  const asked = new URL(request.url).searchParams;
  for (const name of PASSED_ON) {
    if (asked.has(name)) target.searchParams.set(name, asked.get(name).slice(0, PARAM_MAX_CHARS));
  }
  return target;
}

async function bodyToSend(request) {
  if (request.method !== "POST") return null;
  const text = await request.text();
  if (text.length > BODY_MAX_CHARS) throw new HttpError(413, "that's too much to send.");
  return text || "{}";
}

async function passOn(request, env, ctx, rest) {
  const isWrite = request.method !== "GET";
  const { user } = await requireStaff(request, env, isWrite);
  if (isWrite) await assertNotBanned(env, user.id);
  if (typeof env.CHAT?.fetch !== "function" || !env.CHAT_LINK_TOKEN) {
    throw new HttpError(503, "Wempo Chat isn't hooked up to this forum yet.");
  }
  const reply = await env.CHAT.fetch(new Request(chatAddress(env, request, rest), {
    method: request.method,
    headers: { "content-type": "application/json", "x-chat-mod-token": env.CHAT_LINK_TOKEN, "x-forum-role": user.role },
    body: await bodyToSend(request),
  }));
  // Who did what, for the record: no message text.
  if (isWrite) console.log(JSON.stringify({ event: "wempo_chat_mod", actor: user.username, action: `${request.method} ${rest}`, status: reply.status }));
  return json(await reply.json().catch(() => ({ error: "bad_gateway" })), reply.status >= 500 ? 502 : reply.status);
}

const at = (rest) => new RegExp(`^/api/admin/wempo-chat/(${rest})$`);
export const handleWempoChatModRoutes = routesFrom([
  { path: at("reports"), GET: passOn },
  { path: at("reports/[0-9]{1,15}/messages"), GET: passOn },
  { path: at("reports/[0-9]{1,15}/resolve"), POST: passOn },
  { path: at("lobby"), GET: passOn },
  { path: at("lobby/[0-9]{1,15}"), DELETE: passOn },
  { path: at("accounts"), GET: passOn, POST: passOn },
]);
