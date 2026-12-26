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

// The forum's service-binding doors. Each is a NAMED entrypoint exported from
// worker.ts: Cloudflare never routes a named entrypoint from the internet,
// only from a Worker bound to it, and the binding's props.caller names who
// is calling. Props live in the binding's configuration, which only someone
// who can ship Workers on the account can change; a request header never
// counts. The caller name is checked against the table below. On top of that each caller sends its own key,
// which this Worker accepts from a space-separated list so keys can rotate
// with no failed sign-ins (api/core/service-keys.ts).
//
// Plain objects with fetch(request, env, ctx) rather than a
// WorkerEntrypoint class: no cloudflare:workers import, so node tests load
// this module as is.
//
//   SignInRelay  caller accounts  X-Relay-Key      RELAY_KEYS_ACCOUNTS
//                /password-verify, /totp-verify, /sessions-end
//   ChatLink     caller chat      X-Chat-Link-Key  CHAT_LINK_KEYS_CHAT
//                /redeem
// Every other caller, key or path is refused before any handler runs.
import { withRequestDb } from "./core/forum-db.ts";
import { errorReply, json } from "./core/http.ts";
import { checkServiceCall, propsCaller, type ServiceDoor } from "./core/service-keys.ts";
import { relayPasswordVerify, relaySessionsEnd, relayTotpVerify } from "./relay.ts";
import { redeemLink } from "./chat-link.ts";

type DoorHandler = (request: Request, env: Env, caller: string) => Promise<Response>;

interface Door extends ServiceDoor {
  readonly handlers: Readonly<Record<string, DoorHandler>>;
}

// The scope table: the only callers and paths each door answers.
export const SIGN_IN_RELAY_DOOR: Door = {
  keyHeader: "X-Relay-Key",
  callers: {
    accounts: { keysEnv: "RELAY_KEYS_ACCOUNTS", paths: ["/password-verify", "/totp-verify", "/sessions-end"] },
  },
  handlers: {
    "/password-verify": (request, env) => relayPasswordVerify(request, env),
    "/totp-verify": (request, env) => relayTotpVerify(request, env),
    "/sessions-end": (request, env, caller) => relaySessionsEnd(request, env, caller),
  },
};

export const CHAT_LINK_DOOR: Door = {
  keyHeader: "X-Chat-Link-Key",
  callers: {
    chat: { keysEnv: "CHAT_LINK_KEYS_CHAT", paths: ["/redeem"] },
  },
  handlers: {
    "/redeem": (request, env, caller) => redeemLink(request, env, caller),
  },
};

// Every path any forum door answers: a known path outside a caller's scope
// is a 403, anything else a 404.
const FAMILY_PATHS: ReadonlySet<string> = new Set(
  [SIGN_IN_RELAY_DOOR, CHAT_LINK_DOOR].flatMap((door) => Object.keys(door.handlers)),
);

async function serveDoor(door: Door, request: Request, sharedEnv: Env, ctx: unknown): Promise<Response> {
  try {
    const env = withRequestDb(sharedEnv);
    const path = new URL(request.url).pathname;
    const caller = propsCaller(ctx);
    const refusal = checkServiceCall(door, FAMILY_PATHS, env, caller, request.headers.get(door.keyHeader), path);
    if (refusal) return json({ error: refusal.error }, refusal.status);
    if (request.method !== "POST") return json({ error: "use POST." }, 405, { Allow: "POST" });
    const handler = Object.hasOwn(door.handlers, path) ? door.handlers[path] : undefined;
    if (!handler) return json({ error: "not found." }, 404);
    return await handler(request, env, caller);
  } catch (error) {
    return errorReply(error, "service entrypoint failed:");
  }
}

export const SignInRelay = {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    return serveDoor(SIGN_IN_RELAY_DOOR, request, env, ctx);
  },
};

export const ChatLink = {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    return serveDoor(CHAT_LINK_DOOR, request, env, ctx);
  },
};
