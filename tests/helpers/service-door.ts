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

// Drives the forum's named service entrypoints (api/internal-entrypoints.ts)
// the way a bound Worker would: a Request plus ctx.props.caller.
import { SignInRelay, ChatLink } from "../../worker.ts";
import { TEST_CHAT_LINK_KEY, TEST_RELAY_KEY, type TestEnv } from "./d1.ts";

export interface DoorCall {
  readonly caller?: string | null;
  readonly key?: string | null;
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

type Door = { fetch(request: Request, env: Env, ctx: unknown): Promise<Response> };

function doorRequest(header: string, defaultKey: string, path: string, body: unknown, options: DoorCall): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...options.headers };
  const key = options.key === undefined ? defaultKey : options.key;
  if (key !== null) headers[header] = key;
  const method = options.method ?? "POST";
  return new Request("https://forum.internal" + path, {
    method,
    headers,
    ...(method === "GET" || method === "HEAD" ? {} : { body: JSON.stringify(body ?? {}) }),
  });
}

function ctxFor(caller: string | null | undefined, fallback: string) {
  const name = caller === undefined ? fallback : caller;
  return { props: name === null ? {} : { caller: name }, waitUntil() {}, passThroughOnException() {} };
}

async function callDoor(door: Door, env: TestEnv, request: Request, ctx: unknown): Promise<Response> {
  return door.fetch(request, env, ctx);
}

// SignInRelay as Wempo Accounts calls it (caller accounts, its key).
export function relayCall(env: TestEnv, path: string, body: unknown, options: DoorCall = {}): Promise<Response> {
  return callDoor(SignInRelay, env, doorRequest("X-Relay-Key", TEST_RELAY_KEY, path, body, options), ctxFor(options.caller, "accounts"));
}

// ChatLink as Wempo Chat calls it (caller chat, its key).
export function chatLinkCall(env: TestEnv, path: string, body: unknown, options: DoorCall = {}): Promise<Response> {
  return callDoor(ChatLink, env, doorRequest("X-Chat-Link-Key", TEST_CHAT_LINK_KEY, path, body, options), ctxFor(options.caller, "chat"));
}
