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

// A forum's first day: nothing is painted and nobody gets in before there's an
// owner, the owner's name and language count at once, and a setup secret that's
// easy to guess doesn't count. On a forum of its own, because the usual one
// has had its first day. This one also has a program of a member's with a key
// to the assistants' door, which the usual one hasn't.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { isValidSetupSecret } from "../../api/core/passwords.js";
import { startForum } from "./server.js";
import { BASE_URL, PASSWORD, closeBrowser, openBrowser, visitor } from "./visitor.js";

const EASY = {
  "only six different characters": "k72tx9t2k97x2tk9x7t2xk97t2k9x2t7xk97t2xk",
  "the same words with a number after them": "frogsjumphigh1frogsjumphigh2frogsjumphigh3",
  "along the keyboard": "qwertyuiopasdfghjklzxcvbnm1234567890",
  "a short code over and over": "73a91b58".repeat(5),
  "counting up": "0123456789abcdefghijklmnopqrstuvwxyz",
};
const TOKEN = randomBytes(24).toString("hex");
const AGENT_TOKENS = JSON.stringify({ [createHash("sha256").update(TOKEN).digest("hex")]: "on_time" });
let forum;
before(async () => {
  forum = await startForum({ AGENT_TOKENS, ADMIN_ORIGIN: "https://admin.example.org" });
  await openBrowser(forum);
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});

test("before there's an owner nothing is painted and nobody signs up; then the name and the language are there at once", async () => {
  const [owner, early] = [await visitor(), await visitor()];
  // Robots get a bare page, and a name like node's reads as one.
  const headers = { Accept: "text/html", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0" };
  const read = async (path) => (await fetch(BASE_URL + path, { headers })).text();
  for (const path of ["/", "/signin"]) assert.doesNotMatch(await read(path), /class="first-screen"/, `${path} of an empty forum looks finished`);
  assert.deepEqual((await owner.get("/api/setup/status")), { required: true, secretConfigured: true, passwordSecurityConfigured: true, selfHosted: false });
  const newcomer = { username: "too_early", password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true } };
  const no = await early.expectStatus(403, "POST", "/api/auth/register", newcomer);
  assert.match(no.error, /isn't open yet/);
  const setup = { username: "e2eowner", password: PASSWORD, setupKey: forum.setupSecret, siteName: "Frog Pond", locale: "de" };
  await owner.expectStatus(403, "POST", "/api/setup", { ...setup, setupKey: "not the secret" });
  await owner.expectStatus(201, "POST", "/api/setup", setup);
  const page = await read("/");
  assert.match(await read("/signin"), /class="first-screen"/);
  assert.match(page, /<title>Frog Pond/, "its name");
  assert.match(page, /&quot;default_locale&quot;:&quot;de&quot;|"default_locale":"de"/, "its language");
  assert.equal((await owner.get("/api/branding")).name, "Frog Pond");
  await early.expectStatus(409, "POST", "/api/setup", setup);
  // A forum always has an owner, whoever asks nicely.
  assert.match((await owner.expectStatus(409, "POST", "/api/me/delete", { currentPassword: PASSWORD })).error, /you own this forum/);
  assert.equal((await owner.get("/api/session")).user.role, "owner");
  await early.expectStatus(201, "POST", "/api/auth/register", { ...newcomer, username: "on_time" });

  // Now the program of whoever came on time: who mentions them, and a reply to nothing.
  const tool = async (name, args) => {
    const answer = await fetch(`${BASE_URL}/mcp`, {
      method: "POST", headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const { result, error } = await answer.json();
    assert.ok(result, `${name}: ${JSON.stringify(error)}`);
    return { isError: Boolean(result.isError), text: result.content[0].text };
  };
  const friend = await visitor();
  const { user } = await friend.expectStatus(201, "POST", "/api/auth/register", { ...newcomer, username: "a_friend" });
  const { id } = await friend.expectStatus(201, "POST", "/api/posts", { body: "hey @on_time, frogs!", board: "general" });
  const mentioned = async () => JSON.parse((await tool("list_mentions", {})).text).mentions.map(({ post_id: post }) => post);
  assert.deepEqual(await mentioned(), [id]);
  await early.expectStatus(200, "POST", `/api/users/${user.id}/block`);
  assert.deepEqual(await mentioned(), [], "somebody you blocked still turns up");
  for (const target of [undefined, null, 0, "1", { id }]) {
    const { isError, text } = await tool("reply", { post_id: target, body: "hello?" });
    assert.ok(isError);
    assert.match(text, /couldn't find|not found|post_not_found/i, `a reply to ${JSON.stringify(target)}: ${text}`);
  }
  for (const person of [owner, early, friend]) await person.close();
});

test("a setup secret that's easy to guess doesn't count as one", () => {
  for (const [what, secret] of Object.entries(EASY)) assert.equal(isValidSetupSecret(secret), false, what);
  assert.equal(isValidSetupSecret(forum.setupSecret), true);
});

test("a forum on your own computer keeps its desk, whatever address the real one has", async () => {
  const { status, headers } = await fetch(`${BASE_URL}/admin/reports`, { redirect: "manual" });
  assert.deepEqual([status, headers.get("location")], [200, null]);
});

test("a forum that takes itself down says so to people and programs, and comes back by itself", async () => {
  const takeDown = (isDown) => fetch(`${BASE_URL}/e2e-rows`, {
    method: "POST", headers: { "X-E2E-Secret": forum.setupSecret },
    body: JSON.stringify([["UPDATE automatic_maintenance_state SET active = ? WHERE id = 1", Number(isDown)]]),
  });
  const look = async (path, headers = {}) => {
    const answer = await fetch(BASE_URL + path, { headers });
    return { status: answer.status, type: answer.headers.get("content-type"), wait: answer.headers.get("retry-after"), robots: answer.headers.get("x-robots-tag"), text: await answer.text() };
  };
  // The forum looks at that row once every few seconds.
  const becomes = async (status) => {
    const until = Date.now() + 10_000;
    let seen;
    do seen = (await look("/api/version")).status; while (seen !== status && Date.now() < until);
    assert.equal(seen, status);
  };
  assert.equal((await takeDown(true)).status, 200);
  await becomes(503);
  const page = await look("/posts/1");
  assert.deepEqual([page.status, page.wait, page.robots], [503, "300", "noindex, nofollow"]);
  assert.match(page.text, /data-scene="upkeep"/);
  const plain = await look("/api/posts");
  assert.deepEqual([plain.status, plain.type.split(";")[0], JSON.parse(plain.text).code], [503, "application/json", "maintenance_mode"]);
  const problem = await look("/api/posts", { Accept: "application/problem+json" });
  assert.equal(problem.type.split(";")[0], "application/problem+json");
  const { status, code, retryable, retry_after: wait } = JSON.parse(problem.text);
  assert.deepEqual([status, code, retryable, wait], [503, "maintenance_mode", true, 300]);
  assert.equal(JSON.parse((await look("/mcp")).text).error.code, -32_000);
  assert.equal((await look("/maintenance.css")).status, 200, "what the page itself needs");
  assert.equal((await takeDown(false)).status, 200);
  await becomes(200);
  assert.equal((await look("/api/posts")).status, 200);
});
