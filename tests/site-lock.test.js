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

// The site lock (Wempo, 2026-12-26: "its a code to see the entire site"):
// beta shows nothing until a visitor types the shared code. These go through
// the whole Worker, so a new route can't end up in front of the lock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSession } from "../api/core/auth.js";
import worker from "../worker.js";
import { ADMIN, OWNER, forum } from "./helpers/forum.js";

const BETA = "https://beta.wempos-forum.com";
const BETA_ADMIN = "https://admin.beta.wempos-forum.com";
const LIVE = "https://wempos-forum.com";
const CODE = "purple-otter-42";
const COOKIE = "__Secure-wempo_site_lock";
const SECRET_POST = "only friends may read this";
const LOCK = "/site-lock";
const HTML = "<!doctype html><html><head></head><body></body></html>";

const setCookie = (reply) => reply.headers.getSetCookie().find((line) => line.startsWith(COOKIE + "=")) ?? "";
const passOf = (reply) => setCookie(reply).split(";")[0];
const form = (fields, headers = {}, origin = BETA) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin, ...headers },
  body: new URLSearchParams(fields).toString(),
});

/** A forum as beta runs it: ask(address, init), who(userId) for a signed-in member, save(member, code, pass) from the owner's form. */
async function beta(vars = {}) {
  const { env, run, post } = await forum();
  Object.assign(env, {
    SITE_ORIGIN: BETA, ADMIN_ORIGIN: BETA_ADMIN, VERSION: "6.0 Test", COMMIT_SHA: "abc1234", CAPTCHA: "off",
    PASSWORD_PEPPER: crypto.randomUUID().repeat(2),
    ASSETS: { fetch: async () => new Response(HTML, { headers: { "Content-Type": "text/html" } }) },
  }, vars);
  const ask = (address, init) => worker.fetch(new Request(new URL(address, BETA), init), env, { waitUntil() {} });
  const who = async (userId) => {
    const { setCookie: line, csrfToken } = await createSession(new Request(BETA), env, userId);
    return { cookie: line.split(";")[0], csrf: csrfToken };
  };
  const save = (member, code, pass = "", origin = BETA) =>
    ask(origin + LOCK, form({ action: "save", csrf: member.csrf, code }, { Cookie: [member.cookie, pass].filter(Boolean).join("; ") }, origin));
  const status = async (pass, address = "/api/version") => (await ask(address, { headers: { Cookie: pass } })).status;
  const stored = () => run("SELECT value FROM site_settings WHERE key = 'site_lock'")[0]?.value;
  return { env, run, post, ask, who, save, status, stored };
}

async function lockedBeta(vars) {
  const site = await beta(vars);
  const owner = await site.who(OWNER);
  site.post(100, OWNER, { body: SECRET_POST });
  const reply = await site.save(owner, CODE);
  assert.equal(reply.status, 200);
  return { ...site, owner, pass: passOf(reply) };
}

test("with no code set, beta is open and /setup works", async () => {
  const { ask } = await beta();
  for (const path of ["/api/setup/status", "/setup", "/api/version"]) assert.equal((await ask(path)).status, 200, path);
});

test("a locked beta gives a stranger nothing, on any kind of address", async () => {
  const { ask } = await lockedBeta();
  for (const path of [
    "/", "/signin", "/register", "/setup", "/posts/100", "/c/general", "/admin", "/feed.xml", "/c/general/feed.xml", "/sitemap.xml",
    "/robots.txt", "/llms.txt", "/openapi.json", "/.well-known/mcp/server-card.json", "/.well-known/security.txt", "/emoji.css", "/sw.js",
    "/offline.html", "/maintenance.html", "/.within.website/?redir=%2F", "/admin-handoff/issue?state=" + "a".repeat(32), "/nope",
  ]) {
    const reply = await ask(path);
    const body = await reply.text();
    assert.equal(reply.status, 403, path);
    assert.match(reply.headers.get("Content-Type"), /^text\/html/, path);
    assert.match(reply.headers.get("Cache-Control"), /no-store/, path);
    assert.match(reply.headers.get("X-Robots-Tag"), /noindex/, path);
    assert.ok(!body.includes(SECRET_POST), path);
    assert.match(body, /<meta name="site-lock" content="1"><meta name="app-build" content="6\.0 Test@abc1234">/, path);
  }
  for (const path of [
    "/api/posts", "/api/posts/100", "/api/version", "/api/session", "/api/setup/status", "/api/avatars/1", "/api/search?q=only", "/api/live",
    "/api/relay/password-verify", "/api/automod/queue", "/api/admin/settings", "/api/nope", "/mcp", "/a2a",
  ]) {
    for (const init of [{}, { method: "POST", body: "{}" }]) {
      const reply = await ask(path, init);
      assert.equal(reply.status, 403, path);
      assert.equal((await reply.json()).code, "site_locked", path);
      assert.match(reply.headers.get("Cache-Control"), /no-store/, path);
    }
  }
  assert.equal(await (await ask("/", { method: "HEAD" })).text(), "");
});

test("being signed in, even as the owner, is not a way around the lock", async () => {
  const { ask, owner, status, stored } = await lockedBeta();
  assert.equal(await status(owner.cookie, "/api/session"), 403);
  assert.equal(await status(owner.cookie, LOCK), 403);
  assert.equal((await ask(LOCK, form({ action: "off", csrf: owner.csrf }, { Cookie: owner.cookie }))).status, 403);
  assert.ok(stored(), "the code is still set");
});

test("the admin host is locked too, and one code opens both", async () => {
  const { ask, status } = await lockedBeta();
  assert.equal((await ask(BETA_ADMIN + "/admin")).status, 403);
  assert.equal((await ask(BETA_ADMIN + "/api/version")).status, 403);
  const opened = await ask(BETA_ADMIN + LOCK, form({ code: CODE, next: "/admin" }, {}, BETA_ADMIN));
  assert.equal(opened.headers.get("Location"), BETA_ADMIN + "/admin");
  assert.match(setCookie(opened), /Domain=beta\.wempos-forum\.com/);
  assert.equal(await status(passOf(opened)), 200);
});

test("the right code opens the page the visitor came for", async () => {
  const { ask } = await lockedBeta();
  const page = await (await ask("/posts/100?a=1&b=\"><script>")).text();
  assert.ok(page.includes('name="next" value="/posts/100?a=1&amp;b=%22%3E%3Cscript%3E"'));
  const opened = await ask(LOCK, form({ code: `  ${CODE} `, next: "/posts/100" }));
  assert.deepEqual([opened.status, opened.headers.get("Location")], [303, BETA + "/posts/100"]);
  for (const part of [/HttpOnly/, /Secure/, /SameSite=Lax/, /Path=\//]) assert.match(setCookie(opened), part);
  const headers = { Cookie: passOf(opened) };
  const feed = await ask("/api/posts", { headers });
  assert.equal(feed.status, 200);
  assert.ok((await feed.text()).includes(SECRET_POST));
  assert.equal((await ask(LOCK, { headers })).headers.get("Location"), BETA + "/", "nothing to unlock any more");
});

test("the way back never leaves the site", async () => {
  const { ask } = await lockedBeta();
  for (const next of ["https://evil.test/", "//evil.test/", "/\\evil.test/", "/.//evil.test/", "javascript:alert(1)", "", LOCK]) {
    const opened = await ask(LOCK, form({ code: CODE, next }));
    const to = opened.headers.get("Location");
    assert.equal(opened.status, 303, next);
    assert.ok(to.startsWith(BETA + "/") && new URL(to).origin === BETA && !to.includes("site-lock"), `${next} goes to ${to}`);
  }
});

test("a wrong code says so, opens nothing and is not shown back", async () => {
  const { ask } = await lockedBeta();
  for (const code of ["", "wrong-guess-77", CODE.toUpperCase(), "x".repeat(3000)]) {
    const reply = await ask(LOCK, form({ code, next: "/" }));
    const body = await reply.text();
    assert.deepEqual([reply.status, setCookie(reply)], [403, ""]);
    assert.match(body, /role="alert"/);
    assert.ok(!body.includes("wrong-guess-77"));
  }
  assert.equal((await ask(LOCK, form({ code: "x".repeat(9000) }))).status, 413);
});

test("guessing is limited, also across one IPv6 network", async () => {
  const tries = new Map();
  const limit = async ({ key }) => {
    tries.set(key, (tries.get(key) ?? 0) + 1);
    return { success: tries.get(key) <= 5 };
  };
  const { ask } = await lockedBeta({ SETUP_RATE_LIMITER: { limit } });
  const guess = (ip, code = "nope-nope-nope") => ask(LOCK, form({ code, next: "/c/general" }, { "CF-Connecting-IP": ip }));
  for (const last of [1, 2, 3, 4, 5]) assert.equal((await guess(`2001:db8:1:2::${last}`)).status, 403);
  const refused = await guess("2001:db8:1:2::99", CODE);
  assert.equal(refused.status, 429, "even the right code waits");
  assert.equal(refused.headers.get("Retry-After"), "60");
  assert.match(await refused.text(), /name="next" value="\/c\/general"/);
  assert.equal((await guess("2001:db8:9:9::1", CODE)).status, 303, "somebody else isn't slowed down");
});

test("changing the code locks everybody else out again", async () => {
  const { ask, owner, pass, save, status } = await lockedBeta();
  const friend = passOf(await ask(LOCK, form({ code: CODE })));
  const changed = await save(owner, "green-badger-77", pass);
  assert.equal(changed.status, 200);
  assert.equal(await status(friend), 403);
  assert.equal(await status(passOf(changed)), 200, "the owner stays in");
  assert.equal((await ask(LOCK, form({ code: CODE }))).status, 403);
  // The same code again is a new lock as well.
  const again = await save(owner, "green-badger-77", passOf(changed));
  assert.deepEqual([await status(passOf(changed)), await status(passOf(again))], [403, 200]);
});

test("a made-up, edited or expired cookie opens nothing", async (t) => {
  const { pass, status } = await lockedBeta();
  const value = pass.slice(COOKIE.length + 1);
  const [expires, signature] = value.split(".");
  for (const attempt of ["", "1", "x.y", value + "x", `${Number(expires) + 1}.${signature}`, `${expires}.`, `${expires}.${"A".repeat(signature.length)}`, `${expires}.%00`]) {
    assert.equal(await status(`${COOKIE}=${attempt}`), 403, attempt);
  }
  assert.equal(await status(pass), 200);
  t.mock.timers.enable({ apis: ["Date"], now: (Number(expires) + 1) * 1000 });
  assert.equal(await status(pass), 403);
});

test("only a hash of the code is stored", async () => {
  const { stored } = await lockedBeta();
  assert.ok(!stored().includes(CODE));
  assert.deepEqual(Object.keys(JSON.parse(stored())).sort(), ["hash", "salt", "version"]);
});

test("only the owner can set the code, and only from the site's own form", async () => {
  const { ask, stored, who } = await beta();
  const [boss, admin] = [await who(OWNER), await who(ADMIN)];
  const saving = (member, headers, origin) => form({ action: "save", csrf: member.csrf ?? "", code: CODE }, { ...(member.cookie && { Cookie: member.cookie }), ...headers }, origin);
  for (const [why, init] of [
    ["no session", saving({})],
    ["an admin", saving(admin)],
    ["a wrong token", saving({ ...boss, csrf: "nope" })],
    ["another site", saving(boss, {}, "https://evil.test")],
    ["another site (fetch metadata)", saving(boss, { "Sec-Fetch-Site": "cross-site" })],
  ]) {
    await ask(LOCK, init);
    assert.equal(stored(), undefined, why);
  }
  assert.equal((await ask(LOCK)).headers.get("Location"), BETA + "/", "a guest is sent home");
  const page = await ask(LOCK, { headers: { Cookie: boss.cookie } });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("Cache-Control"), /no-store/);
  assert.match(await page.text(), /the lock is off/);
});

test("a code has to be hard enough to guess", async () => {
  const { save, stored, who } = await beta();
  const boss = await who(OWNER);
  for (const bad of ["", "short", "aaaaaaaaaaaa", "x".repeat(200), "line\nbreak-here", "1234567890", "0987654321", "qwertyuiop", "abcdefghijkl", "Abcdef123456", "asdfghjkl1234"]) {
    const reply = await save(boss, bad);
    assert.equal(reply.status, 400, bad);
    assert.match(await reply.text(), /role="alert"/);
    assert.equal(stored(), undefined);
  }
  assert.equal((await save(boss, "purple-otter-2048")).status, 200);
});

test("the owner can take the lock off again, and the page never says it's off while it's on", async () => {
  const { ask, env, owner, pass, status, stored } = await lockedBeta();
  const off = () => ask(LOCK, form({ action: "off", csrf: owner.csrf }, { Cookie: `${owner.cookie}; ${pass}` }));
  // What an owner who was demoted a moment ago gets: nothing is deleted.
  await env.FORUM_DB.exec("CREATE TRIGGER keep_lock BEFORE DELETE ON site_settings BEGIN SELECT RAISE(IGNORE); END");
  const refused = await off();
  const page = await refused.text();
  assert.equal(refused.status, 409);
  assert.match(page, /role="alert"/);
  assert.doesNotMatch(page, /the lock is off/);
  assert.ok(stored());
  await env.FORUM_DB.exec("DROP TRIGGER keep_lock");
  assert.equal((await off()).status, 200);
  assert.equal(stored(), undefined);
  assert.equal(await status(""), 200);
});

test("the live site and self-hosted copies can never be locked", async () => {
  const value = (await lockedBeta()).stored();
  for (const origin of [LIVE, "https://forum.example.org", "https://beta.wempos-forum.com.evil.test"]) {
    const other = await beta({ SITE_ORIGIN: origin, ADMIN_ORIGIN: "" });
    other.run("INSERT INTO site_settings (key, value, updated_at) VALUES ('site_lock', ?, 1)", value);
    assert.equal(await other.status("", origin + "/api/version"), 200, origin);
    // A visitor can't switch it on by naming beta's host either.
    assert.equal(await other.status("", BETA + "/api/version"), 200, origin);
    assert.notEqual((await other.save(await other.who(OWNER), "blue-walrus-19", "", origin)).headers.get("Set-Cookie")?.includes(COOKIE), true);
    assert.equal(other.stored(), value);
  }
});

test("when the lock can't be read, beta stays shut", async () => {
  for (const breakIt of ["UPDATE site_settings SET value = 'junk' WHERE key = 'site_lock'", "UPDATE site_settings SET value = '{}' WHERE key = 'site_lock'", "ALTER TABLE site_settings RENAME TO gone"]) {
    const { ask, run } = await beta();
    run("INSERT INTO site_settings (key, value, updated_at) VALUES ('site_lock', '[]', 1)");
    run(breakIt);
    for (const path of ["/api/posts", "/"]) assert.equal((await ask(path)).status, 503, breakIt);
  }
});

test("the page needs nothing its policy forbids", async () => {
  const { ask } = await lockedBeta();
  const page = await ask("/");
  const html = await page.text();
  const csp = page.headers.get("Content-Security-Policy");
  assert.match(csp, /default-src 'none'.*frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  const [, nonce] = /style-src 'nonce-([^']+)'/.exec(csp);
  assert.ok(html.includes(`<style nonce="${nonce}">`));
  assert.doesNotMatch(html, /<script|\sstyle=|\son[a-z]+=/i);
  assert.match(html, /<label for="code">/);
  // no-referrer would make browsers send "Origin: null" with the owner's form.
  assert.equal(page.headers.get("Referrer-Policy"), "same-origin");
});

test("the admin settings link to the lock on beta, and only there", async () => {
  for (const [vars, address, wanted] of [
    [{}, BETA, BETA + LOCK],
    [{ SITE_ORIGIN: LIVE, ADMIN_ORIGIN: "" }, LIVE, undefined],
    // A local copy runs with beta's config; its link must not open the real beta.
    [{}, "http://localhost:8787", "http://localhost:8787" + LOCK],
  ]) {
    const { ask, who } = await beta(vars);
    const settings = await ask(address + "/api/admin/settings", { headers: { Cookie: (await who(OWNER)).cookie } });
    assert.deepEqual([settings.status, (await settings.json()).siteLockUrl], [200, wanted], address);
  }
});
