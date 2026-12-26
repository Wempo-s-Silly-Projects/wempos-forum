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

// Accounts' API as a stranger sees it. Every request here is one that has to
// be refused, so nothing is written: no account, no session, no ticket. What
// matters is which refusal comes back. A missing table, a broken module or a
// lost binding turns the right 401 into a 500 or a 503.
import { randomBytes } from "node:crypto";
import type { Check, Context } from "../smoke/context.ts";
import { describe, SmokeFailure, type AskOptions, type Client } from "../smoke/http.ts";
import { expectJson, expectList, fail } from "../smoke/judge.ts";

const NAMES_SHOWN = 5;

// A session nobody has, in the shape Accounts gives out (constants.mjs and
// api/core/auth.mjs there): with anything else it answers before it looks in
// the database.
const strangersCookie = (): string => `wempo_account_session=${randomBytes(32).toString("base64url")}`;

function post({ origin }: Client, body: Readonly<Record<string, unknown>>, headers: AskOptions["headers"] = {}): AskOptions {
  return { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, ...headers }, body: JSON.stringify(body) };
}

// Reads wa_sso_sessions (with the column of migration 0002) and users.
async function sessionLookup({ client }: Context): Promise<string> {
  expectJson(await client.ask("/api/me", { headers: { Cookie: strangersCookie() } }), 401);
  return "the database answers, and a session nobody has gets a 401";
}

// Sign-in says "wrong password" when the forum can't be asked, so a lost
// token or binding only shows here.
async function relay({ client }: Context): Promise<string> {
  const reply = await client.ask("/api/version/relay");
  if (expectJson(reply).relay !== "ok") fail(reply, "the forum doesn't accept the relay secret");
  return "the forum accepts the relay secret";
}

async function migrations({ client, target }: Context): Promise<string> {
  if (!target.migrations.length) throw new SmokeFailure("no migration names were given to check for");
  const reply = await client.ask("/api/version/schema");
  const applied = new Set(expectList(reply, expectJson(reply), "migrations"));
  // Names from this build's own list, so they are safe to print.
  const missing = target.migrations.filter((name) => !applied.has(name));
  if (missing.length) {
    const more = missing.length > NAMES_SHOWN ? ` and ${missing.length - NAMES_SHOWN} more` : "";
    fail(reply, `not applied: ${missing.slice(0, NAMES_SHOWN).join(", ")}${more}`);
  }
  return `all ${target.migrations.length} migrations of this build are applied`;
}

// The whole way a real sign-in goes, up to "no". The name is random, so no
// member's account is tried.
async function badSignIn({ client }: Context): Promise<string> {
  const wrong = { username: "smoke_" + randomBytes(8).toString("hex"), password: randomBytes(16).toString("hex") };
  expectJson(await client.ask("/api/login", post(client, wrong)), 401);
  return "a wrong name and password get a plain 401";
}

// Refused for its shape. A name that could be taken would make an account, so
// the database half of registering is never tried.
async function badRegistration({ client }: Context): Promise<string> {
  expectJson(await client.ask("/api/register", post(client, { username: "!", password: "" })), 400);
  return "a name that isn't allowed gets a plain 400";
}

async function ssoRefusals({ client }: Context): Promise<string> {
  const ticket = post(client, { return: "https://wempos-forum.com" }, { Cookie: strangersCookie() });
  expectJson(await client.ask("/api/sso/ticket", ticket), 401);
  expectJson(await client.ask("/api/sso/redeem", post(client, {})), 401);
  return "no ticket without a session, and none redeemed without the relay secret";
}

async function accountRefusals({ client }: Context): Promise<string> {
  expectJson(await client.ask("/api/sessions", { headers: { Cookie: strangersCookie() } }), 401);
  for (const path of ["/api/logout", "/api/password/change"]) {
    expectJson(await client.ask(path, post(client, {}, { Cookie: strangersCookie() })), 401);
  }
  return "sessions, sign-out and password change want a session";
}

async function unknownEndpoint({ client }: Context): Promise<string> {
  const reply = await client.ask("/api/release-smoke-no-such-endpoint");
  if (reply.status !== 404) throw new SmokeFailure(`${describe(reply)} (wanted 404)`);
  expectJson(reply, 404);
  return "an unknown endpoint gets a JSON 404";
}

export const SESSION_CHECK: Check = { name: "session lookup", light: true, run: sessionLookup };

export const API_CHECKS: readonly Check[] = [
  { name: "relay secret", run: relay },
  { name: "migrations", run: migrations },
  { name: "bad sign-in", run: badSignIn },
  { name: "bad registration", run: badRegistration },
  { name: "single sign-on", run: ssoRefusals },
  { name: "account routes", run: accountRefusals },
  { name: "unknown endpoint", run: unknownEndpoint },
];
