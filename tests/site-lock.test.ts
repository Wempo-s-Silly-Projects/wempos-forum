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
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.ts";
import { createSettingsPanel } from "#client/desk/settings.js";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { asFake, findByClass, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { forgeSession, seedPost, seedUser } from "./helpers/seed.ts";

const BETA = "https://beta.wempos-forum.com";
const BETA_ADMIN = "https://admin.beta.wempos-forum.com";
const LIVE = "https://wempos-forum.com";
const CODE = "purple-otter-42";
const COOKIE = "__Secure-wempo_site_lock";
const SECRET_POST = "only friends may read this";

const betaEnv = (extra: Record<string, unknown> = {}) =>
  makeEnv({ SITE_ORIGIN: BETA, ADMIN_ORIGIN: BETA_ADMIN, VERSION: "6.0 Test", COMMIT_SHA: "abc1234", ...extra });
const ask = (env: TestEnv, url: string, init?: RequestInit): Promise<Response> =>
  worker.fetch(new Request(url, init), env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
const form = (fields: Record<string, string>, headers: Record<string, string> = {}, origin = BETA): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin, ...headers },
  body: new URLSearchParams(fields).toString(),
});
const setCookie = (response: Response): string => response.headers.getSetCookie().find((line) => line.startsWith(COOKIE + "=")) ?? "";
const cookieOf = (response: Response): string => setCookie(response).split(";")[0] ?? "";
const stored = (env: TestEnv) => env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = 'site_lock'").get() as { value: string } | undefined;

async function owner(env: TestEnv, role = "admin", username = "Wempo") {
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, ...forgeSession(env.__sqlite, id) };
}
type Signed = Awaited<ReturnType<typeof owner>>;
const save = (env: TestEnv, who: Signed, code: string, extraCookie = "", origin = BETA) =>
  ask(env, origin + "/site-lock", form({ action: "save", csrf: who.csrf, code }, { Cookie: who.cookie + (extraCookie ? "; " + extraCookie : "") }, origin));

async function lockedBeta(extra: Record<string, unknown> = {}) {
  const env = betaEnv(extra);
  const who = await owner(env);
  const postId = seedPost(env.__sqlite, { authorId: who.id, body: SECRET_POST });
  const answer = await save(env, who, CODE);
  assert.equal(answer.status, 200, await answer.clone().text());
  return { env, who, postId, pass: cookieOf(answer) };
}

test("with no code set, beta is open and /setup works", async () => {
  const env = betaEnv();
  assert.equal((await ask(env, BETA + "/api/setup/status")).status, 200);
  assert.equal((await ask(env, BETA + "/setup", { headers: { Accept: "text/html" } })).status, 200);
  assert.equal((await ask(env, BETA + "/api/version")).status, 200);
});

test("a locked beta gives a stranger nothing, on any kind of address", async () => {
  const { env, postId } = await lockedBeta();
  const paths = [
    "/", "/signin", "/setup", "/posts/" + postId, "/c/general", "/admin", "/feed.xml", "/c/general/feed.xml", "/sitemap.xml",
    "/robots.txt", "/llms.txt", "/openapi.json", "/.well-known/mcp/server-card.json", "/.well-known/security.txt", "/emoji.css", "/sw.js",
    "/offline.html", "/maintenance.html", "/.within.website/?redir=%2F", "/admin-handoff/issue?state=" + "a".repeat(32), "/nope",
  ];
  for (const path of paths) {
    const answer = await ask(env, BETA + path);
    const body = await answer.text();
    assert.equal(answer.status, 403, path);
    assert.match(answer.headers.get("Content-Type") ?? "", /^text\/html/, path);
    assert.match(answer.headers.get("Cache-Control") ?? "", /no-store/, path);
    assert.match(answer.headers.get("X-Robots-Tag") ?? "", /noindex/, path);
    assert.doesNotMatch(body, new RegExp(SECRET_POST), path);
    assert.match(body, /<meta name="site-lock" content="1">/, path);
    assert.match(body, /<meta name="app-build" content="6\.0 Test@abc1234">/, path);
  }
  for (const path of ["/api/posts", "/api/posts/" + postId, "/api/version", "/api/session", "/api/setup/status", "/api/avatars/1",
    "/api/search?q=only", "/api/live", "/api/relay/password-verify", "/api/automod/queue", "/api/admin/settings", "/api/nope", "/mcp", "/a2a"]) {
    for (const method of ["GET", "POST"]) {
      const answer = await ask(env, BETA + path, { method, ...(method === "POST" ? { body: "{}" } : {}) });
      assert.equal(answer.status, 403, method + " " + path);
      assert.equal((await answer.json<{ code: string }>()).code, "site_locked", method + " " + path);
      assert.match(answer.headers.get("Cache-Control") ?? "", /no-store/, path);
    }
  }
  assert.equal(await (await ask(env, BETA + "/", { method: "HEAD" })).text(), "");
});

test("being signed in, even as the owner, is not a way around the lock", async () => {
  const { env, who } = await lockedBeta();
  assert.equal((await ask(env, BETA + "/api/session", { headers: { Cookie: who.cookie } })).status, 403);
  assert.equal((await ask(env, BETA + "/site-lock", { headers: { Cookie: who.cookie } })).status, 403);
  const off = await ask(env, BETA + "/site-lock", form({ action: "off", csrf: who.csrf }, { Cookie: who.cookie }));
  assert.equal(off.status, 403);
  assert.ok(stored(env), "the code is still set");
});

test("the admin host is locked too, and one code opens both", async () => {
  const { env } = await lockedBeta();
  assert.equal((await ask(env, BETA_ADMIN + "/admin")).status, 403);
  assert.equal((await ask(env, BETA_ADMIN + "/api/version")).status, 403);
  const opened = await ask(env, BETA_ADMIN + "/site-lock", form({ code: CODE, next: "/admin" }, {}, BETA_ADMIN));
  assert.equal(opened.headers.get("Location"), BETA_ADMIN + "/admin");
  assert.match(setCookie(opened), /Domain=beta\.wempos-forum\.com/);
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: cookieOf(opened) } })).status, 200);
});

test("the right code opens the page the visitor came for", async () => {
  const { env, postId } = await lockedBeta();
  const page = await (await ask(env, BETA + "/posts/" + postId + "?a=1&b=\"><script>")).text();
  assert.match(page, new RegExp(`name="next" value="/posts/${postId}\\?a=1&amp;b=%22%3E%3Cscript%3E"`));
  const opened = await ask(env, BETA + "/site-lock", form({ code: "  " + CODE + " ", next: "/posts/" + postId }));
  assert.equal(opened.status, 303);
  assert.equal(opened.headers.get("Location"), BETA + "/posts/" + postId);
  for (const part of [/HttpOnly/, /Secure/, /SameSite=Lax/, /Path=\//]) assert.match(setCookie(opened), part);
  const Cookie = cookieOf(opened);
  const feed = await ask(env, BETA + "/api/posts", { headers: { Cookie } });
  assert.equal(feed.status, 200);
  assert.match(await feed.text(), new RegExp(SECRET_POST));
  assert.equal((await ask(env, BETA + "/site-lock", { headers: { Cookie } })).headers.get("Location"), BETA + "/", "nothing to unlock any more");
});

test("the way back never leaves the site", async () => {
  const { env } = await lockedBeta();
  for (const next of ["https://evil.test/", "//evil.test/", "/\\evil.test/", "/.//evil.test/", "javascript:alert(1)", "", "/site-lock"]) {
    const opened = await ask(env, BETA + "/site-lock", form({ code: CODE, next }));
    assert.equal(opened.status, 303);
    assert.equal(new URL(opened.headers.get("Location") ?? "", BETA).origin, BETA, next);
    assert.ok((opened.headers.get("Location") ?? "").startsWith(BETA + "/"), next);
    assert.doesNotMatch(opened.headers.get("Location") ?? "", /site-lock/);
  }
});

test("a wrong code says so, opens nothing and is not shown back", async () => {
  const { env } = await lockedBeta();
  for (const code of ["", "wrong-guess-77", CODE.toUpperCase(), "x".repeat(3000)]) {
    const answer = await ask(env, BETA + "/site-lock", form({ code, next: "/" }));
    assert.equal(answer.status, 403);
    assert.equal(setCookie(answer), "");
    const body = await answer.text();
    assert.match(body, /role="alert"/);
    assert.doesNotMatch(body, /wrong-guess-77/);
  }
  assert.equal((await ask(env, BETA + "/site-lock", form({ code: "x".repeat(9000) }))).status, 413);
});

test("guessing is limited, also across one IPv6 network", async () => {
  const keys = new Map<string, number>();
  const limiter = { limit: async ({ key }: { key: string }) => { keys.set(key, (keys.get(key) ?? 0) + 1); return { success: (keys.get(key) ?? 0) <= 5 }; } };
  const { env } = await lockedBeta({ SETUP_RATE_LIMITER: limiter });
  const guess = (ip: string, code = "nope-nope-nope") => ask(env, BETA + "/site-lock", form({ code, next: "/c/general" }, { "CF-Connecting-IP": ip }));
  for (let i = 1; i <= 5; i += 1) assert.equal((await guess("2001:db8:1:2::" + i)).status, 403);
  const refused = await guess("2001:db8:1:2::99", CODE);
  assert.equal(refused.status, 429, "even the right code waits");
  assert.equal(refused.headers.get("Retry-After"), "60");
  assert.match(await refused.text(), /name="next" value="\/c\/general"/);
  assert.equal((await guess("2001:db8:9:9::1", CODE)).status, 303, "somebody else isn't slowed down");
});

test("changing the code locks everybody else out again", async () => {
  const { env, who, pass } = await lockedBeta();
  const friend = cookieOf(await ask(env, BETA + "/site-lock", form({ code: CODE })));
  const changed = await save(env, who, "green-badger-77", pass);
  assert.equal(changed.status, 200);
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: friend } })).status, 403);
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: cookieOf(changed) } })).status, 200, "the owner stays in");
  assert.equal((await ask(env, BETA + "/site-lock", form({ code: CODE }))).status, 403);
  // The same code again is a new lock as well.
  const again = await save(env, who, "green-badger-77", cookieOf(changed));
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: cookieOf(changed) } })).status, 403);
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: cookieOf(again) } })).status, 200);
});

test("a made-up, edited or expired cookie opens nothing", async (t) => {
  const { env, pass } = await lockedBeta();
  const [name, value = ""] = pass.split("=");
  const [expires = "", signature = ""] = value.split(".");
  const tries = ["", "1", "x.y", value + "x", `${Number(expires) + 1}.${signature}`, `${expires}.`, `${expires}.${"A".repeat(signature.length)}`, `${expires}.%00`];
  for (const attempt of tries) {
    assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: `${name}=${attempt}` } })).status, 403, attempt);
  }
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: pass } })).status, 200);
  t.mock.timers.enable({ apis: ["Date"], now: (Number(expires) + 1) * 1000 });
  assert.equal((await ask(env, BETA + "/api/version", { headers: { Cookie: pass } })).status, 403);
});

test("only a hash of the code is stored", async () => {
  const { env } = await lockedBeta();
  const value = stored(env)?.value ?? "";
  assert.doesNotMatch(value, new RegExp(CODE));
  assert.deepEqual(Object.keys(JSON.parse(value) as object).sort(), ["hash", "salt", "version"]);
});

test("only the owner can set the code, and only from the site's own form", async () => {
  const env = betaEnv();
  const boss = await owner(env);
  const admin = await owner(env, "moderator", "SomeAdmin");
  const refused: [string, RequestInit][] = [
    ["no session", form({ action: "save", code: CODE })],
    ["an admin", form({ action: "save", csrf: admin.csrf, code: CODE }, { Cookie: admin.cookie })],
    ["a wrong token", form({ action: "save", csrf: "nope", code: CODE }, { Cookie: boss.cookie })],
    ["another site", form({ action: "save", csrf: boss.csrf, code: CODE }, { Cookie: boss.cookie }, "https://evil.test")],
    ["another site (fetch metadata)", form({ action: "save", csrf: boss.csrf, code: CODE }, { Cookie: boss.cookie, "Sec-Fetch-Site": "cross-site" })],
  ];
  for (const [why, init] of refused) {
    await ask(env, BETA + "/site-lock", init);
    assert.equal(stored(env), undefined, why);
  }
  assert.equal((await ask(env, BETA + "/site-lock")).headers.get("Location"), BETA + "/", "a guest is sent home");
  const page = await ask(env, BETA + "/site-lock", { headers: { Cookie: boss.cookie } });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("Cache-Control") ?? "", /no-store/);
  assert.match(await page.text(), /the lock is off/);
});

test("a code has to be hard enough to guess", async () => {
  const env = betaEnv();
  const boss = await owner(env);
  for (const bad of ["", "short", "aaaaaaaaaaaa", "x".repeat(200), "line\nbreak-here", "1234567890", "0987654321", "qwertyuiop", "abcdefghijkl", "Abcdef123456", "asdfghjkl1234"]) {
    const answer = await save(env, boss, bad);
    assert.equal(answer.status, 400, bad);
    assert.match(await answer.text(), /role="alert"/);
    assert.equal(stored(env), undefined);
  }
  assert.equal((await save(env, boss, "purple-otter-2048")).status, 200);
});

test("the page never says the lock is off while it's still on", async () => {
  const { env, who, pass } = await lockedBeta();
  // What an owner who was demoted a moment ago gets: nothing is deleted.
  env.__sqlite.exec("CREATE TRIGGER keep_lock BEFORE DELETE ON site_settings BEGIN SELECT RAISE(IGNORE); END");
  const off = await ask(env, BETA + "/site-lock", form({ action: "off", csrf: who.csrf }, { Cookie: who.cookie + "; " + pass }));
  assert.equal(off.status, 409);
  const page = await off.text();
  assert.match(page, /role="alert"/);
  assert.doesNotMatch(page, /the lock is off/);
  assert.ok(stored(env));
});

test("the owner can take the lock off again", async () => {
  const { env, who, pass } = await lockedBeta();
  const off = await ask(env, BETA + "/site-lock", form({ action: "off", csrf: who.csrf }, { Cookie: who.cookie + "; " + pass }));
  assert.equal(off.status, 200);
  assert.equal(stored(env), undefined);
  assert.equal((await ask(env, BETA + "/api/version")).status, 200);
});

test("the live site and self-hosted copies can never be locked", async () => {
  const { env } = await lockedBeta();
  const value = stored(env)?.value ?? "";
  for (const origin of [LIVE, "https://forum.example.org", "https://beta.wempos-forum.com.evil.test"]) {
    const other = makeEnv({ SITE_ORIGIN: origin });
    other.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('site_lock', ?, 1)").run(value);
    assert.equal((await ask(other, origin + "/api/version")).status, 200, origin);
    // A visitor can't switch it on by naming beta's host either.
    assert.equal((await ask(other, BETA + "/api/version")).status, 200, origin);
    const boss = await owner(other);
    assert.notEqual((await save(other, boss, "blue-walrus-19", "", origin)).status, 200);
    assert.equal((other.__sqlite.prepare("SELECT value FROM site_settings WHERE key = 'site_lock'").get() as { value: string }).value, value);
  }
});

test("when the lock can't be read, beta stays shut", async () => {
  for (const breakIt of [
    (env: TestEnv) => env.__sqlite.prepare("UPDATE site_settings SET value = 'junk' WHERE key = 'site_lock'").run(),
    (env: TestEnv) => env.__sqlite.exec("ALTER TABLE site_settings RENAME TO gone"),
  ]) {
    const env = betaEnv();
    env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('site_lock', '{}', 1)").run();
    breakIt(env);
    const api = await ask(env, BETA + "/api/posts");
    assert.equal(api.status, 503);
    assert.equal((await ask(env, BETA + "/")).status, 503);
  }
});

test("the page needs nothing its policy forbids", async () => {
  const { env } = await lockedBeta();
  const page = await ask(env, BETA + "/");
  const html = await page.text();
  const csp = page.headers.get("Content-Security-Policy") ?? "";
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  const nonce = /style-src 'nonce-([^']+)'/.exec(csp)?.[1] ?? assert.fail("no style nonce");
  assert.ok(html.includes(`<style nonce="${nonce}">`));
  assert.doesNotMatch(html, /<script|\sstyle=|\son[a-z]+=/i);
  assert.match(html, /<label for="code">/);
  // no-referrer would make browsers send "Origin: null" with the owner's form.
  assert.equal(page.headers.get("Referrer-Policy"), "same-origin");
});

test("the admin settings link to the lock on beta, and only there", async () => {
  for (const [origin, wanted] of [[BETA, BETA + "/site-lock"], [LIVE, undefined]] as const) {
    const env = makeEnv({ SITE_ORIGIN: origin });
    const boss = await owner(env);
    const settings = await (await ask(env, origin + "/api/admin/settings", { headers: { Cookie: boss.cookie } })).json<{ siteLockUrl?: string }>();
    assert.equal(settings.siteLockUrl, wanted);
    const panel = createSettingsPanel(settings, toDom(makeFakeDocument()));
    const link = findByClass(asFake(panel), "button") as { href?: string } | null;
    assert.equal(link?.href, wanted);
  }
  // A local copy runs with beta's config; its link must not open the real beta.
  const env = betaEnv();
  const boss = await owner(env);
  const local = await (await ask(env, "http://localhost:8787/api/admin/settings", { headers: { Cookie: boss.cookie } })).json<{ siteLockUrl?: string }>();
  assert.equal(local.siteLockUrl, "http://localhost:8787/site-lock");
});
