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

// login_required (Discourse-parity E1): off by default; when on, guests get
// only the sign-in pages. Pins the two Discourse advisories it was built
// against: GHSA-v3h7-c287-pfg9 (homepage leaked topics to guests) and
// GHSA-5f4f-35fx-gqhq (global notice shown to logged-out visitors).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { guestApiAllowed } from "../api/core/login-required.ts";
import { GUEST_ROUTES, guestMustSignIn } from "#client/site-settings.js";

const SECRET = "zz-members-only-secret-body";

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "lrowner", role: "admin" });
  const owner = forgeSession(env.__sqlite, ownerId);
  const memberId = await seedUser(env.__sqlite, { username: "lrmember", role: "member" });
  const member = forgeSession(env.__sqlite, memberId);
  const postId = seedPost(env.__sqlite, { authorId: memberId, body: SECRET });
  const notice = await call(env, "/api/admin/settings",
    { method: "PUT", session: owner, body: { key: "global_notice", value: "staff-only notice text" } });
  assert.equal(notice.status, 200);
  if (on) {
    const saved = await call(env, "/api/admin/settings",
      { method: "PUT", session: owner, body: { key: "login_required", value: true } });
    assert.equal(saved.status, 200);
  }
  return { env, owner, member, postId };
}

const page = (env: TestEnv, path: string, headers: HeadersInit = {}) =>
  worker.fetch(new Request("https://wempos-forum.com" + path, { headers, redirect: "manual" }), env, { waitUntil() {} } as unknown as ExecutionContext);

test("off by default: guests read posts, feeds and pages as before", async () => {
  const { env, postId } = await setup({ on: false });
  assert.equal((await call(env, "/api/posts")).status, 200);
  assert.equal((await page(env, "/feed.xml")).status, 200);
  const home = await page(env, "/posts/" + postId);
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /staff-only notice text/, "notice rides the shell while the switch is off");
  assert.match(html, new RegExp(SECRET), "the post's text is in its shell while the switch is off");
});

test("on: every content API refuses a guest with the coded 403", async () => {
  const { env, postId } = await setup();
  for (const path of ["/api/posts", "/api/posts/" + postId, "/api/site", "/api/users/lrmember", "/api/leaderboard"]) {
    const reply = await call(env, path);
    assert.equal(reply.status, 403, path);
    const body = await reply.json<{ code: string }>();
    assert.equal(body.code, "sign_in_required", path);
    assert.doesNotMatch(JSON.stringify(body), new RegExp(SECRET), path);
  }
});

test("on: the sign-in endpoints stay open to guests", async () => {
  const { env } = await setup();
  for (const path of ["/api/session", "/api/setup/status", "/api/version", "/api/branding"]) {
    assert.equal((await call(env, path)).status, 200, path);
  }
  const login = await call(env, "/api/auth/login",
    { method: "POST", body: { username: "lrmember", password: "wrong password here" },
      headers: { Origin: "https://wempos-forum.com" } });
  assert.notEqual((await login.clone().json<{ code?: string }>()).code, "sign_in_required", "login is never walled");
  assert.ok(guestApiAllowed("/api/auth/passkey/options"));
  assert.ok(!guestApiAllowed("/api/relay/password-verify"), "the relay is an entrypoint now, not a public path");
  assert.ok(guestApiAllowed("/api/chat-link/start"));
  assert.ok(guestApiAllowed("/api/automod/queue"));
  assert.ok(!guestApiAllowed("/api/posts"));
  assert.ok(!guestApiAllowed("/api/authx"), "prefix needs the slash");
});

test("on: MCP, feeds, llms.txt, sitemap and markdown-for-agents refuse guests", async () => {
  const { env } = await setup();
  for (const path of ["/mcp", "/feed.xml", "/c/general/feed.xml", "/llms.txt", "/sitemap.xml"]) {
    const reply = await page(env, path);
    assert.equal(reply.status, 403, path);
    assert.doesNotMatch(await reply.text(), new RegExp(SECRET), path);
  }
  const markdown = await page(env, "/", { Accept: "text/markdown" });
  assert.equal(markdown.status, 403);
});

test("on: guest page loads go to /signin; the sign-in shell carries no post data and no notice", async () => {
  const { env, postId } = await setup();
  for (const path of ["/", "/posts/" + postId, "/users/lrmember", "/c/general", "/login"]) {
    const reply = await page(env, path);
    assert.equal(reply.status, 302, path);
    assert.equal(reply.headers.get("Location"), "/signin", path);
  }
  const signin = await page(env, "/signin");
  assert.equal(signin.status, 200);
  assert.match(signin.headers.get("X-Robots-Tag") ?? "", /noindex/);
  const html = await signin.text();
  assert.doesNotMatch(html, new RegExp(SECRET), "GHSA-v3h7: no post text for guests");
  assert.doesNotMatch(html, /staff-only notice text/, "GHSA-5f4f: no global notice for guests");
  const meta = html.match(/<meta name="site-settings" content="([^"]*)">/);
  assert.ok(meta);
  assert.equal(String(meta[1]).replaceAll("&quot;", '"'), '{"login_required":true}');
  assert.equal((await page(env, "/join")).status, 200, "invite links still open");
});

test("on: the sign-in shell still tells guests the sign-up rules the owner set", async () => {
  const { env, owner } = await setup();
  for (const [key, value] of [["min_password_length", 20], ["min_username_length", 5]] as const) {
    const saved = await call(env, "/api/admin/settings", { method: "PUT", session: owner, body: { key, value } });
    assert.equal(saved.status, 200, key);
  }
  const html = await (await page(env, "/signin")).text();
  const meta = JSON.parse(String(html.match(/<meta name="site-settings" content="([^"]*)">/)?.[1]).replaceAll("&quot;", '"'));
  assert.equal(meta.login_required, true);
  assert.equal(meta.min_password_length, 20, "the form must ask for the real password length");
  assert.equal(meta.min_username_length, 5, "the form must ask for the real username length");
  assert.doesNotMatch(html, /staff-only notice text/, "still no global notice");
});

test("on: a signed-in member sees everything as usual", async () => {
  const { env, member, postId } = await setup();
  assert.equal((await call(env, "/api/posts", { session: member })).status, 200);
  const site = await (await call(env, "/api/site", { session: member })).json<{ settings: Record<string, unknown> }>();
  assert.equal(site.settings.login_required, true);
  assert.equal(site.settings.global_notice, "staff-only notice text");
  const reply = await page(env, "/posts/" + postId, { Cookie: member.cookie });
  assert.equal(reply.status, 200);
  assert.match(await reply.text(), /staff-only notice text/);
  assert.equal((await page(env, "/feed.xml", { Cookie: member.cookie })).status, 200);
});

test("on: a forged or expired cookie counts as a guest", async () => {
  const { env } = await setup();
  const fake = { cookie: "__Host-wempo_session=" + "A".repeat(44), csrf: "x" };
  assert.equal((await call(env, "/api/posts", { session: fake })).status, 403);
});

test("guestMustSignIn: only guests, only while the switch is on, never on the sign-in pages", () => {
  const doc = (settings: Record<string, unknown>) => makeFakeDocument({
    querySelector: (selector: string) => (selector === 'meta[name="site-settings"]'
      ? { getAttribute: () => JSON.stringify(settings) } : null),
  });
  const on = doc({ login_required: true });
  assert.equal(guestMustSignIn("home", { user: null }, on), true);
  assert.equal(guestMustSignIn("post", {}, on), true);
  for (const name of GUEST_ROUTES) assert.equal(guestMustSignIn(name, { user: null }, on), false, name);
  assert.equal(guestMustSignIn("home", { user: { id: 1 } }, on), false);
  assert.equal(guestMustSignIn("home", { user: null }, doc({})), false);
  assert.equal(guestMustSignIn("home", { user: null }, doc({ login_required: "yes" })), false, "wrong type = default");
});

test("on: an MCP agent with a valid bearer token still gets in; a bad token does not", async () => {
  const { env } = await setup();
  const { createHash } = await import("node:crypto");
  const token = "agent-token-" + "x".repeat(40);
  Reflect.set(env, "AGENT_TOKENS", JSON.stringify({ [createHash("sha256").update(token).digest("hex")]: "lrmember" }));
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const ask = (auth: string) => worker.fetch(new Request("https://wempos-forum.com/mcp", {
    method: "POST", body,
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: auth },
  }), env, { waitUntil() {} } as unknown as ExecutionContext);
  assert.notEqual((await ask("Bearer " + token)).status, 403);
  assert.equal((await ask("Bearer nope-" + "y".repeat(40))).status, 403);
});

// Security audit #30: while the switch is on, a member's copy of a feed or
// the sitemap must not be cacheable by a shared cache a guest could hit.
test("on: a member's feed and sitemap are private and vary on Cookie", async () => {
  const { env, member } = await setup();
  for (const path of ["/feed.xml", "/sitemap.xml"]) {
    const reply = await call(env, path, { session: member });
    assert.equal(reply.status, 200, path);
    const cache = reply.headers.get("Cache-Control") || "";
    assert.match(cache, /\bprivate\b/, path);
    assert.doesNotMatch(cache, /\bpublic\b|s-maxage/, path);
    assert.match(reply.headers.get("Vary") || "", /Cookie/i, path);
  }
});

test("off: feeds keep their public cache headers", async () => {
  const { env } = await setup({ on: false });
  const reply = await page(env, "/feed.xml");
  assert.match(reply.headers.get("Cache-Control") || "", /\bpublic\b/);
});

test("on: a guest's page isn't told about features that would only answer 403", async () => {
  const { env, owner, member } = await setup();
  for (const id of ["site-texts", "banner", "custom-sidebar-sections", "user-fields"]) {
    const saved = await call(env, "/api/admin/modules", { method: "PUT", session: owner, body: { id, enabled: true } });
    assert.equal(saved.status, 200, id);
  }
  const live = { ...env, LIVE_HUB: {} } as unknown as TestEnv;
  const guest = await (await page(live, "/signin")).text();
  assert.match(guest, /<meta name="site-modules-on" content="user-fields">/, "the sign-up form still needs this one");
  assert.doesNotMatch(guest, /live-connection/);
  const signedIn = await (await page(live, "/signin", { Cookie: member.cookie })).text();
  assert.match(signedIn, /site-modules-on" content="[^"]*banner/);
  assert.match(signedIn, /name="live-connection" content="1"/);
});
