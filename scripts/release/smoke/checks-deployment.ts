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

// Checks of the deployment itself: is it this build, does it have its
// secrets and its database schema, is it open, and does sign-in say no
// properly. None of them needs a token or an account.
import { randomBytes } from "node:crypto";
import { describe, errorCode, SmokeFailure } from "./http.ts";
import { expectBuild, expectJson, expectList, expectPage, fail } from "./judge.ts";
import { stampOf, type Check, type Context } from "./context.ts";

const NAMES_SHOWN = 5;

async function version(context: Context): Promise<string> {
  const { client, target } = context;
  const reply = await client.ask("/api/version");
  const { version: name, commit } = expectJson(reply);
  if (typeof commit !== "string" || !commit) fail(reply, "the build stamp is empty");
  expectBuild(reply, commit, target.commit, "another commit is answering");
  if (typeof name !== "string" || !name) fail(reply, "the version name is empty");
  context.build = `${name}@${commit}`;
  return "this commit is answering";
}

async function secrets({ client, empty }: Context): Promise<string> {
  const reply = await client.ask("/api/setup/status");
  const status = expectJson(reply);
  if (status.passwordSecurityConfigured !== true) fail(reply, "the password secret is missing or invalid");
  if (empty && status.required === true) return "the password secret is set; this empty forum has no owner yet";
  if (status.required !== false) fail(reply, "the forum has no owner, so this is the wrong or an empty database");
  return "the password secret is set and the forum has its owner";
}

// Without RELAY_TOKEN this answers 503; with it, a caller that sends no token
// gets a 403 before anything is read.
async function relay({ client }: Context): Promise<string> {
  const reply = await client.ask("/api/relay/password-verify", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  if (reply.status === 503 && !errorCode(reply)) fail(reply, "503, the relay secret is missing");
  expectJson(reply, 403);
  return "refuses a caller without the relay secret";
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

async function signInPage(context: Context): Promise<string> {
  expectPage(await context.client.ask("/signin", { headers: { Accept: "text/html" } }), stampOf(context));
  return "the sign-in page loads";
}

// The one thing here that leaves a row: a guest session, as every visitor's
// first page view makes. The name is random, so no member's account is tried.
async function badSignIn({ client }: Context): Promise<string> {
  const opened = await client.ask("/api/session");
  const session = expectJson(opened);
  if (session.user !== null) fail(opened, "a new guest is signed in as someone");
  if (typeof session.csrfToken !== "string" || !session.csrfToken) fail(opened, "no security token for the guest");
  const reply = await client.ask("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: client.origin, "X-CSRF-Token": session.csrfToken },
    body: JSON.stringify({ username: "smoke_" + randomBytes(8).toString("hex"), password: randomBytes(16).toString("hex") }),
  });
  expectJson(reply, 401);
  if (errorCode(reply) !== "bad_credentials") throw new SmokeFailure(`${describe(reply)} (wanted bad_credentials)`);
  return "a wrong name and password get a plain 401";
}

async function unknownEndpoint({ client }: Context): Promise<string> {
  expectJson(await client.ask("/api/release-smoke-no-such-endpoint"), 404);
  return "an unknown endpoint gets a JSON 404";
}

export const VERSION_CHECK: Check = { name: "version", light: true, run: version };

export const DEPLOYMENT_CHECKS: readonly Check[] = [
  { name: "secrets", run: secrets },
  { name: "relay secret", light: true, run: relay },
  { name: "migrations", run: migrations },
  { name: "sign-in page", run: signInPage },
  { name: "bad sign-in", run: badSignIn },
  { name: "unknown endpoint", run: unknownEndpoint },
];
