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

// What the rebuild can do so far, done from a real browser page against the
// real local D1 engine. The screens aren't rebuilt yet, so each step is the
// page's own fetch (real cookies, Origin and CSRF) instead of a button. When a
// screen lands, its steps move to clicks, and beta's posts spec comes back
// with the composer. Every step names the exact status it must get, so a
// write that worked but answered an error fails here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { totpAt } from "../../api/core/totp.js";
import { ROOT } from "./server.js";

const BASE_URL = process.env.E2E_BASE_URL;
const PASSWORD = "correct horse battery staple 42";
let browser;

before(async () => {
  assert.ok(BASE_URL, "run this with `pnpm e2e`");
  browser = await chromium.launch();
});
after(() => browser?.close());

// A member in their own browser context, so cookies never mix.
async function visitor() {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(BASE_URL + "/api/version");
  const send = async (method, path, body, upload) => page.evaluate(async (call) => {
    const session = await (await fetch("/api/session")).json();
    const headers = { "X-CSRF-Token": session.csrfToken };
    let payload;
    if (call.upload) {
      const bytes = Uint8Array.from(atob(call.upload.base64), (char) => char.charCodeAt(0));
      payload = new FormData();
      payload.append(call.upload.field, new File([bytes], "pic.png", { type: "image/png" }));
    } else if (call.body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(call.body);
    }
    const reply = await fetch(call.path, { method: call.method, headers, body: payload });
    const text = await reply.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // an empty or non-JSON answer
    }
    return { status: reply.status, data, text };
  }, { method, path, body, upload });
  const expectStatus = async (status, method, path, body, upload) => {
    const reply = await send(method, path, body, upload);
    assert.equal(reply.status, status, `${method} ${path} answered ${reply.status}: ${reply.text.slice(0, 300)}`);
    return reply.data;
  };
  const get = (path) => page.evaluate(async (where) => (await fetch(where)).json(), path);
  return { expectStatus, get, close: () => context.close() };
}

const codeFor = (secret) => totpAt(secret, Math.floor(Date.now() / 1000));

async function signUp(member, username) {
  const made = await member.expectStatus(201, "POST", "/api/auth/register", {
    username, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true },
  });
  assert.equal(made.user.username, username);
}

test("first-time setup makes one owner, and only with the right key", async () => {
  const owner = await visitor();
  assert.equal((await owner.get("/api/setup/status")).required, true);
  const setup = { username: "e2eowner", password: PASSWORD };
  await owner.expectStatus(403, "POST", "/api/setup", { ...setup, setupKey: "wrong" });
  await owner.expectStatus(201, "POST", "/api/setup", { ...setup, setupKey: process.env.E2E_SETUP_SECRET });
  assert.equal((await owner.get("/api/session")).user.username, "e2eowner");
  await owner.expectStatus(409, "POST", "/api/setup", { ...setup, setupKey: process.env.E2E_SETUP_SECRET });
  await owner.close();
});

test("a member signs up, edits their profile bits, and signs out and in", async () => {
  const member = await visitor();
  await signUp(member, "e2emember");
  const status = { text: "testing!", emoji: "", expiry: "never" };
  assert.equal((await member.expectStatus(200, "PUT", "/api/me/status", status)).status.text, "testing!");
  // Saving the same thing twice is fine, never an error.
  await member.expectStatus(200, "PUT", "/api/me/status", status);
  await member.expectStatus(200, "DELETE", "/api/me/status");
  await member.expectStatus(200, "PUT", "/api/me/pronouns", { pronouns: "they/them" });
  const picture = { field: "avatar", base64: readFileSync(join(ROOT, "tests", "e2e", "files", "pic.png")).toString("base64") };
  assert.equal((await member.expectStatus(200, "POST", "/api/me/avatar", undefined, picture)).avatarStatus, "pending");
  await member.expectStatus(204, "POST", "/api/auth/logout");
  assert.equal((await member.get("/api/session")).user, null);
  await member.expectStatus(401, "POST", "/api/auth/login", { username: "e2emember", password: "not the password" });
  await member.expectStatus(200, "POST", "/api/auth/login", { username: "e2emember", password: PASSWORD });
  await member.close();
});

test("two-factor sign-in works, and signing out everywhere else counts sessions", async () => {
  const [first, second] = [await visitor(), await visitor()];
  await signUp(first, "e2etwofactor");
  const { secret } = await first.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD });
  await first.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await codeFor(secret) });
  const asked = await second.expectStatus(200, "POST", "/api/auth/login", { username: "e2etwofactor", password: PASSWORD });
  assert.equal(asked.totpRequired, true);
  assert.equal((await second.get("/api/session")).user, null, "the password alone doesn't sign in");
  await second.expectStatus(200, "POST", "/api/auth/totp", { challenge: asked.challenge, code: await codeFor(secret) });
  assert.equal((await second.get("/api/session")).user.username, "e2etwofactor");
  await second.expectStatus(401, "POST", "/api/auth/totp", { challenge: asked.challenge, code: await codeFor(secret) });
  assert.equal((await first.get("/api/me/security")).otherSessions, 1);
  assert.equal((await first.expectStatus(200, "POST", "/api/me/sessions/sign-out-others")).signedOut, 1);
  assert.equal((await second.get("/api/session")).user, null);
  await Promise.all([first.close(), second.close()]);
});

test("a member edits their profile and theme, changes their password, and deletes the account", async () => {
  const [member, guest] = [await visitor(), await visitor()];
  await signUp(member, "e2eprofile");
  const edit = { bio: "hello from the browser check", profileAccent: "#4d8fc4", flair: "tester" };
  await member.expectStatus(200, "PATCH", "/api/me", edit);
  // The same save again changes nothing and must not say "banned".
  await member.expectStatus(200, "PATCH", "/api/me", edit);
  await member.expectStatus(200, "PUT", "/api/me/profile-header", { style: "dots" });
  const seen = await guest.get("/api/users/e2eprofile");
  assert.deepEqual([seen.bio, seen.flair, seen.profileHeader], [edit.bio, "tester", "dots"]);
  assert.equal((await member.expectStatus(200, "POST", "/api/me/css", ".profile-card { color: red; }")).serving, "none");
  await member.expectStatus(200, "DELETE", "/api/me/css");
  await guest.expectStatus(401, "PATCH", "/api/me", edit);
  const newPassword = PASSWORD + " and more";
  await member.expectStatus(401, "PATCH", "/api/me/password", { currentPassword: newPassword, newPassword });
  await member.expectStatus(200, "PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword });
  await guest.expectStatus(401, "POST", "/api/auth/login", { username: "e2eprofile", password: PASSWORD });
  await member.expectStatus(200, "POST", "/api/me/delete");
  await guest.expectStatus(404, "GET", "/api/users/e2eprofile");
  await guest.expectStatus(401, "POST", "/api/auth/login", { username: "e2eprofile", password: newPassword });
  await Promise.all([member.close(), guest.close()]);
});

test("two members meet: a wall note, a pin and a follow", async () => {
  const [host, friend] = [await visitor(), await visitor()];
  await signUp(host, "e2ehost");
  await signUp(friend, "e2efriend");
  const { id } = await friend.get("/api/users/e2ehost");
  const { wallPost } = await friend.expectStatus(201, "POST", `/api/users/${id}/wall`, { body: "nice place!" });
  await friend.expectStatus(403, "POST", `/api/wall/${wallPost.id}/pin`);
  await host.expectStatus(200, "POST", `/api/wall/${wallPost.id}/pin`);
  assert.ok((await friend.get(`/api/users/${id}/wall`)).wall[0].pinnedAt);
  await friend.expectStatus(200, "POST", "/api/users/e2ehost/follow");
  assert.deepEqual((await friend.get("/api/me/following")).following.map((row) => row.username), ["e2ehost"]);
  // Off until the owner turns the module on.
  await friend.expectStatus(404, "GET", "/api/user-card/e2ehost");
  // "Download my data" on the real database: their own note, and no recovery
  // email, because this server has no mail set up.
  const mine = await friend.get("/api/me/export");
  assert.deepEqual([mine.profile.username, mine.wallPosts.map(({ body }) => body), mine.recoveryEmail], ["e2efriend", ["nice place!"], null]);
  assert.deepEqual((await host.get("/api/me/export")).wallPosts, []);
  assert.equal((await friend.get("/api/auth/recovery")).available, false);
  await friend.expectStatus(503, "POST", "/api/auth/password/forgot", { identity: "e2ehost" });
  await Promise.all([host.close(), friend.close()]);
});
