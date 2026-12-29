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

// Wempo Chat moderation from the admin panel (owner ask, 2026-12-19: "wempo
// chat should be moderated via the admin panel at admin.wempos-forum.com").
// Staff-only pass-through to Wempo Chat's ForumMod entrypoint over the CHAT
// service binding (a named entrypoint, never on the public internet; the
// binding's props name this Worker). The forum proves itself with its own
// CHAT_MOD_KEY, separate from account linking, and says which forum role
// is acting; chat applies its own rank rule (an admin acts on members, the
// owner on members and chat admins).
//   GET    /api/admin/wempo-chat/reports                 open DM reports
//   GET    /api/admin/wempo-chat/reports/:id/messages    read a reported DM
//   POST   /api/admin/wempo-chat/reports/:id/resolve     close a report
//   GET    /api/admin/wempo-chat/lobby                   newest lobby page
//   DELETE /api/admin/wempo-chat/lobby/:id               remove a message
//   GET    /api/admin/wempo-chat/accounts?q=             find chat accounts
//   POST   /api/admin/wempo-chat/accounts {username, disabled}
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { HttpError, json } from "./core/http.ts";

const PREFIX = "/api/admin/wempo-chat/";
const ROUTES: ReadonlyArray<readonly [string, RegExp]> = [
  ["GET", /^reports$/],
  ["GET", /^reports\/[0-9]{1,15}\/messages$/],
  ["POST", /^reports\/[0-9]{1,15}\/resolve$/],
  ["GET", /^lobby$/],
  ["DELETE", /^lobby\/[0-9]{1,15}$/],
  ["GET", /^accounts$/],
  ["POST", /^accounts$/],
];
const PASS_PARAMS = ["q", "before", "after"];
const BODY_MAX_BYTES = 4096;
const DEFAULT_CHAT_ORIGIN = "https://chat.wempos-forum.com";

function chatTarget(env: Env, rest: string, url: URL): URL {
  const target = new URL(`/api/forum-mod/${rest}`, env.CHAT_ORIGIN || DEFAULT_CHAT_ORIGIN);
  for (const name of PASS_PARAMS) {
    const value = url.searchParams.get(name);
    if (value !== null) target.searchParams.set(name, value.slice(0, 64));
  }
  return target;
}

async function forwardBody(request: Request): Promise<string | null> {
  if (request.method !== "POST") return null;
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) throw new HttpError(413, "that's too much to send.");
  return text || "{}";
}

export async function handleWempoChatModRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (!path.startsWith(PREFIX)) return null;
  const rest = path.slice(PREFIX.length);
  if (!ROUTES.some(([verb, pattern]) => verb === method && pattern.test(rest))) return null;
  const writes = method !== "GET";
  const session = await requireStaff(request, env, writes);
  if (writes) await assertNotBanned(env, session.user.id);
  const chat = env.CHAT;
  const key = env.CHAT_MOD_KEY;
  if (!chat || typeof chat.fetch !== "function" || !key) {
    throw new HttpError(503, "Wempo Chat isn't hooked up to this forum yet.");
  }
  const response = await chat.fetch(new Request(chatTarget(env, rest, url), {
    method,
    headers: {
      "content-type": "application/json",
      "x-chat-mod-key": key,
      "x-forum-role": session.user.role,
    },
    body: await forwardBody(request),
  }));
  const body = await response.json().catch(() => ({ error: "bad_gateway" }));
  if (writes) {
    // Who did what, for the record (Workers Logs). No message text, no tokens.
    console.log(JSON.stringify({ event: "wempo_chat_mod", actor: session.user.username, action: `${method} ${rest}`, status: response.status }));
  }
  return json(body, response.ok ? response.status : (response.status >= 500 ? 502 : response.status));
}
