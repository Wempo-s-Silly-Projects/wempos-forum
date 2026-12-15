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

// Anubis, ported into the Worker (owner order, Dec 15): the policy, the
// challenge page, the pass endpoint, the pass cookie, the API gate, the
// CAPTCHA on writes, the browser solver, and the end of ALTCHA.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import worker from "../worker.mjs";
import { makeEnv } from "./helpers/d1.mjs";
import { forgeSession, makeRequest, seedUser } from "./helpers/seed.mjs";
import {
  ANUBIS_API_CHALLENGE_ERROR, ANUBIS_COOKIE_NAME, ANUBIS_DIFFICULTY, ANUBIS_PAGE_CSP, ANUBIS_PASS_PATH,
  ANUBIS_PASS_TTL_SECONDS, CAPTCHA_MODES, DEFAULT_CAPTCHA_MODE, STATIC_HTML_PAGES,
} from "../constants.mjs";
import { captchaConfigured, captchaMode, requireCAPTCHA } from "../api/core/captcha.mjs";
import {
  POLICY, anubisDifficulty, anubisGate, anubisGateApplies, anubisPolicy, isAnubisExemptPath, isTrustedCrawler, safeRedirect,
} from "../api/core/anubis-gate.mjs";
import { anubisKeys, createChallenge, readChallenge, verifyPass } from "../api/core/anubis-pass.mjs";
import { createSession } from "../api/core/auth.mjs";
import { countFailure, passUrl, redirectTarget, solve } from "../public/js/anubis-challenge.js";

const ROOT = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const SITE = "https://wempos-forum.com";
const IP = "198.51.100.7";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const GOOGLE_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const sha = (text) => createHash("sha256").update(text).digest("hex");

// Difficulty 1 keeps the tests fast (about 16 hashes).
const anubisEnv = (extra = {}) => makeEnv({ CAPTCHA: "anubis", ANUBIS_DIFFICULTY: "1", ...extra });

function page(path, { ua = FIREFOX, ip = IP, cookie, asn, method = "GET", accept = "text/html" } = {}) {
  const headers = { Accept: accept, "User-Agent": ua, "CF-Connecting-IP": ip };
  if (cookie) headers.Cookie = cookie;
  const request = new Request(SITE + path, { method, headers });
  if (asn !== undefined) Object.defineProperty(request, "cf", { value: { asn } });
  return request;
}

const metaOf = (html, name) => (new RegExp(`<meta name="${name}" content="([^"]*)">`).exec(html) ?? [])[1];

function solveSync(challenge, difficulty) {
  for (let nonce = 0; ; nonce += 1) {
    const response = sha(challenge + nonce);
    if (response.startsWith("0".repeat(difficulty))) return { nonce, response };
  }
}

// Visit a gated page, solve its challenge, redeem it. Returns the pass cookie.
async function earnPass(env, { ip = IP, path = "/c/general" } = {}) {
  const html = await (await worker.fetch(page(path, { ip }), env, {})).text();
  const token = metaOf(html, "anubis-token");
  const { nonce, response } = solveSync(metaOf(html, "anubis-challenge"), Number(metaOf(html, "anubis-difficulty")));
  const res = await worker.fetch(page(passUrl(ANUBIS_PASS_PATH, { token, nonce, response, redir: path, elapsedMs: 5 }), { ip }), env, {});
  assert.equal(res.status, 302, "the pass endpoint accepts the work");
  const line = res.headers.get("Set-Cookie");
  return { cookie: line.split(";")[0], line, location: res.headers.get("Location") };
}

// ---- modes ------------------------------------------------------------------

test("modes: anubis and off only; the default is anubis; the retired altcha means anubis", () => {
  assert.deepEqual(Object.values(CAPTCHA_MODES).sort(), ["anubis", "off"]);
  assert.equal(DEFAULT_CAPTCHA_MODE, "anubis");
  for (const value of [undefined, "", "  ", "altcha", "ALTCHA", "turnstile", 7]) {
    assert.equal(captchaMode({ CAPTCHA: value }), "anubis", String(value));
  }
  assert.equal(captchaMode({ CAPTCHA: " OFF " }), "off");
  assert.equal(captchaMode({ CAPTCHA: "Anubis" }), "anubis");
});

test("captchaConfigured: anubis mode with ANUBIS_SECRET or PASSWORD_PEPPER; off or no secret is unconfigured", () => {
  assert.equal(captchaConfigured({ PASSWORD_PEPPER: "p" }), true);
  assert.equal(captchaConfigured({ ANUBIS_SECRET: "s" }), true);
  assert.equal(captchaConfigured({}), false);
  assert.equal(captchaConfigured({ CAPTCHA: "off", PASSWORD_PEPPER: "p" }), false);
});

test("anubisDifficulty: 4 by default; the env may pick 1-6, anything else falls back", () => {
  assert.equal(ANUBIS_DIFFICULTY, 4);
  assert.equal(anubisDifficulty({}), 4);
  for (const [raw, want] of [["1", 1], ["6", 6], [" 5 ", 5], ["0", 4], ["7", 4], ["2.5", 4], ["-1", 4], ["x", 4]]) {
    assert.equal(anubisDifficulty({ ANUBIS_DIFFICULTY: raw }), want, raw);
  }
});

// ---- policy -----------------------------------------------------------------

test("policy: browsers are challenged, AI scrapers denied, honest non-browsers and verified crawlers allowed", () => {
  assert.equal(anubisPolicy(page("/", { ua: FIREFOX })), POLICY.CHALLENGE);
  assert.equal(anubisPolicy(page("/", { ua: "Opera/9.80" })), POLICY.CHALLENGE);
  assert.equal(anubisPolicy(page("/", { ua: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)" })), POLICY.DENY);
  assert.equal(anubisPolicy(page("/", { ua: "ClaudeBot/1.0" })), POLICY.DENY);
  assert.equal(anubisPolicy(page("/", { ua: "CCBot/2.0" })), POLICY.DENY);
  assert.equal(anubisPolicy(page("/", { ua: "curl/8.9" })), POLICY.ALLOW);
  assert.equal(anubisPolicy(page("/", { ua: "Discordbot/2.0" })), POLICY.ALLOW);
  assert.equal(anubisPolicy(page("/", { ua: "" })), POLICY.ALLOW);
  assert.equal(anubisPolicy(page("/", { ua: GOOGLE_UA, asn: 15169 })), POLICY.ALLOW);
  assert.equal(anubisPolicy(page("/", { ua: GOOGLE_UA, asn: 13335 })), POLICY.CHALLENGE, "a spoofed crawler is a browser");
  assert.equal(anubisPolicy(page("/", { ua: GOOGLE_UA })), POLICY.CHALLENGE, "no cf data: not trusted");
});

test("isTrustedCrawler: the UA AND Cloudflare's ASN must match", () => {
  assert.equal(isTrustedCrawler(page("/", { ua: "archive.org_bot", asn: 7941 })), true);
  assert.equal(isTrustedCrawler(page("/", { ua: GOOGLE_UA, asn: 15169 })), true);
  assert.equal(isTrustedCrawler(page("/", { ua: GOOGLE_UA, asn: 7941 })), false);
  assert.equal(isTrustedCrawler(page("/", { ua: FIREFOX, asn: 15169 })), false);
});

// ---- which requests the gate sees -------------------------------------------

test("isAnubisExemptPath: the exempt table", () => {
  for (const path of ["/api/posts", "/.well-known/security.txt", "/.within.website/x", "/js/app.js", "/locales/en.json",
    "/icons/icon.svg", "/fonts/a.woff2", "/mcp", "/feed.xml", "/llms.txt", "/robots.txt", "/sitemap.xml", "/openapi.json",
    "/auth.md", "/c/general/feed.xml", "/styles.css", "/maintenance.css", "/sw.js", "/favicon.ico", "relative", ...STATIC_HTML_PAGES]) {
    assert.equal(isAnubisExemptPath(path), true, path);
  }
  for (const path of ["/", "/c/general", "/posts/1", "/u/someone", "/c/x/y.json", "/anubis.html"]) {
    assert.equal(isAnubisExemptPath(path), false, path);
  }
});

test("anubisGateApplies: only GET/HEAD HTML navigations to non-exempt paths", () => {
  assert.equal(anubisGateApplies(page("/")), true);
  assert.equal(anubisGateApplies(page("/", { method: "HEAD" })), true);
  assert.equal(anubisGateApplies(page("/", { accept: "application/json" })), false);
  assert.equal(anubisGateApplies(page("/api/posts")), false);
  assert.equal(anubisGateApplies(new Request(SITE + "/", { method: "POST", headers: { Accept: "text/html" } })), false);
});

// ---- the page gate ----------------------------------------------------------

test("gate: a browser without a pass gets the challenge page in place, with a strict CSP and noindex", async () => {
  const env = anubisEnv();
  const res = await worker.fetch(page("/c/general"), env, {});
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Security-Policy"), ANUBIS_PAGE_CSP);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("X-Robots-Tag"), /noindex/);
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  const html = await res.text();
  assert.match(html, /<script type="module" src="\/js\/anubis-challenge\.js"><\/script>/);
  assert.match(metaOf(html, "anubis-challenge"), /^[0-9a-f]{64}$/);
  assert.equal(metaOf(html, "anubis-difficulty"), "1");
  assert.equal(metaOf(html, "anubis-pass-path"), ANUBIS_PASS_PATH);
  assert.doesNotMatch(html, /<script>|<script type="module">/, "no inline script");
  const head = await worker.fetch(page("/c/general", { method: "HEAD" }), env, {});
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("gate: every challenge is fresh", async () => {
  const env = anubisEnv();
  const one = metaOf(await (await worker.fetch(page("/"), env, {})).text(), "anubis-challenge");
  const two = metaOf(await (await worker.fetch(page("/"), env, {})).text(), "anubis-challenge");
  assert.notEqual(one, two);
});

test("gate: off mode, no secret, honest non-browsers and verified crawlers reach the page", async () => {
  for (const [env, request] of [
    [makeEnv({ CAPTCHA: "off" }), page("/")],
    [anubisEnv({ PASSWORD_PEPPER: undefined }), page("/")],
    [anubisEnv(), page("/", { ua: "curl/8.9" })],
    [anubisEnv(), page("/", { ua: GOOGLE_UA, asn: 15169 })],
  ]) {
    assert.equal(await anubisGate(request, env), null);
    const html = await (await worker.fetch(request, env, {})).text();
    assert.doesNotMatch(html, /anubis-token/);
  }
});

test("gate: AI scrapers get a plain 403", async () => {
  const res = await worker.fetch(page("/", { ua: "GPTBot/1.2" }), anubisEnv(), {});
  assert.equal(res.status, 403);
  assert.equal(await res.text(), "Access denied.");
});

// ---- the pass endpoint ------------------------------------------------------

test("pass: solving the challenge sets an HttpOnly, Secure, SameSite=Lax pass and goes back to the page", async () => {
  const env = anubisEnv();
  const { cookie, line, location } = await earnPass(env, { path: "/c/general?sort=new" });
  assert.equal(location, "/c/general?sort=new");
  assert.ok(cookie.startsWith(ANUBIS_COOKIE_NAME + "="));
  for (const flag of [/;\s*HttpOnly/, /;\s*Secure/, /;\s*SameSite=Lax/, /;\s*Path=\//, new RegExp(`;\\s*Max-Age=${ANUBIS_PASS_TTL_SECONDS}`)]) {
    assert.match(line, flag);
  }
  const served = await worker.fetch(page("/c/general", { cookie }), env, {});
  assert.doesNotMatch(await served.text(), /anubis-token/, "the pass lets the page through");
});

test("pass: bound to the client IP; another address is challenged again", async () => {
  const env = anubisEnv();
  const { cookie } = await earnPass(env);
  const elsewhere = await (await worker.fetch(page("/", { cookie, ip: "203.0.113.9" }), env, {})).text();
  assert.match(elsewhere, /anubis-token/);
});

test("pass: a wrong nonce, a wrong response, a tampered or foreign token, or another IP is refused with a fresh challenge", async () => {
  const env = anubisEnv({ ANUBIS_DIFFICULTY: "2" });
  const html = await (await worker.fetch(page("/"), env, {})).text();
  const token = metaOf(html, "anubis-token");
  const challenge = metaOf(html, "anubis-challenge");
  const good = solveSync(challenge, 2);
  const bad = async (params, ip = IP) => {
    const res = await worker.fetch(page(passUrl(ANUBIS_PASS_PATH, { redir: "/", elapsedMs: 1, ...params }), { ip }), env, {});
    assert.equal(res.status, 403, JSON.stringify(params));
    assert.equal(res.headers.get("Set-Cookie"), null);
    const body = await res.text();
    assert.equal(metaOf(body, "anubis-failed"), "1");
    assert.notEqual(metaOf(body, "anubis-token"), token);
  };
  let wrongNonce = good.nonce + 1;
  while (sha(challenge + wrongNonce).startsWith("00")) wrongNonce += 1;
  await bad({ token, nonce: wrongNonce, response: sha(challenge + wrongNonce) });
  await bad({ token, nonce: good.nonce, response: "0".repeat(64) });
  await bad({ token: token.slice(0, -2) + (token.endsWith("A") ? "BB" : "AA"), ...good });
  const foreign = await createChallenge(await anubisKeys({ ANUBIS_SECRET: "other" }), IP, 2, 600);
  await bad({ token: foreign.token, ...solveSync(foreign.challenge, 2) });
  await bad({ token, ...good }, "203.0.113.9");
  await bad({ token, nonce: "1e3", response: good.response });
  const post = await worker.fetch(new Request(SITE + ANUBIS_PASS_PATH, { method: "POST" }), env, {});
  assert.equal(post.status, 405);
});

test("pass: an expired challenge is refused", async () => {
  const keys = await anubisKeys({ PASSWORD_PEPPER: "p" });
  const old = await createChallenge(keys, IP, 1, 60, Math.floor(Date.now() / 1000) - 120);
  assert.equal(await readChallenge(keys, old.token, IP), null);
  const fresh = await createChallenge(keys, IP, 1, 60);
  assert.deepEqual(await readChallenge(keys, fresh.token, IP), { c: fresh.challenge, d: 1 });
  assert.equal(await readChallenge(keys, fresh.token, "203.0.113.9"), null);
});

test("pass: a challenge token is never a pass, and a pass from another secret is worthless", async () => {
  const env = anubisEnv();
  const keys = await anubisKeys(env);
  const { token } = await createChallenge(keys, IP, 1, 60);
  assert.equal(await verifyPass(keys, token, IP), false);
  const { cookie } = await earnPass(anubisEnv({ ANUBIS_SECRET: "another-forum" }));
  assert.match(await (await worker.fetch(page("/", { cookie }), env, {})).text(), /anubis-token/);
});

test("safeRedirect: same-origin paths only", () => {
  assert.equal(safeRedirect("/c/general?x=1#top"), "/c/general?x=1#top");
  for (const evil of [null, "", "https://evil.example/", "//evil.example/", "/\\evil.example", "/ok\u0000", "javascript:alert(1)",
    "/a b", "/.within.website/x/cmd/anubis/api/pass-challenge"]) {
    assert.equal(safeRedirect(evil), "/", String(evil));
  }
});

// ---- the API gate and writes ------------------------------------------------

test("API gate: an anonymous browser read without a pass is a 401 JSON challenge; a pass, a session or curl reads", async () => {
  const env = anubisEnv();
  const json = { accept: "application/json" };
  const refused = await worker.fetch(page("/api/posts", json), env, {});
  assert.equal(refused.status, 401);
  assert.deepEqual(await refused.json(), { error: ANUBIS_API_CHALLENGE_ERROR });
  const { cookie } = await earnPass(env);
  assert.notEqual((await worker.fetch(page("/api/posts", { ...json, cookie }), env, {})).status, 401);
  assert.notEqual((await worker.fetch(page("/api/posts", { ...json, ua: "curl/8.9" }), env, {})).status, 401);
  const member = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "Reader" }));
  const signedIn = makeRequest("/api/posts", { session: member, headers: { "User-Agent": FIREFOX, "CF-Connecting-IP": IP } });
  assert.notEqual((await worker.fetch(signedIn, env, {})).status, 401);
  assert.equal((await worker.fetch(page("/api/posts", { ...json, ua: "GPTBot" }), env, {})).status, 403);
  for (const path of ["/api/version", "/api/session", "/api/setup/status"]) {
    assert.notEqual((await worker.fetch(page(path, json), env, {})).status, 401, path);
  }
});

test("writes: sign-in without a pass is 403 captcha_required; with a pass it reaches the password check", async () => {
  const env = anubisEnv();
  const guest = (await worker.fetch(page("/api/session", { accept: "application/json" }), env, {}));
  const csrf = (await guest.json()).csrfToken;
  const guestCookie = guest.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
  const login = (cookie) => new Request(SITE + "/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Origin: SITE, "X-CSRF-Token": csrf, "User-Agent": FIREFOX, "CF-Connecting-IP": IP, Cookie: cookie,
    },
    body: JSON.stringify({ username: "nobody", password: "wrong" }),
  });
  const refused = await worker.fetch(login(guestCookie), env, {});
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).code, "captcha_required");
  const { cookie } = await earnPass(env);
  const passed = await worker.fetch(login(guestCookie + "; " + cookie), env, {});
  assert.equal(passed.status, 401, "past the CAPTCHA, the wrong password is what fails");
  await requireCAPTCHA(new Request(SITE + "/", { headers: { "CF-Connecting-IP": IP, Cookie: cookie } }), env);
});

test("the forum's session cookies are HttpOnly, Secure, SameSite=Lax and __Host- prefixed", async () => {
  const env = makeEnv({});
  const created = await createSession(makeRequest("/api/session"), env, null);
  const guest = (await worker.fetch(makeRequest("/api/session"), env, {})).headers.getSetCookie();
  for (const line of [created.setCookie, ...guest]) {
    assert.match(line, /^__Host-wempo_session=/, line);
    assert.match(line, /;\s*HttpOnly/, line);
    assert.match(line, /;\s*Secure/, line);
    assert.match(line, /;\s*SameSite=Lax/, line);
    assert.match(line, /;\s*Path=\//, line);
  }
  assert.ok(guest.length >= 1);
});

// ---- the browser solver -----------------------------------------------------

test("solver: finds the first nonce with the zero prefix, the same one the server checks", async () => {
  const challenge = "ab".repeat(32);
  const found = await solve(challenge, 2);
  assert.deepEqual(found, solveSync(challenge, 2));
});

test("solver: the redirect target is the page asked for, or the redir a retry carries", () => {
  assert.equal(redirectTarget({ pathname: "/c/general", search: "?a=1", hash: "#x" }, ANUBIS_PASS_PATH), "/c/general?a=1#x");
  assert.equal(redirectTarget({ pathname: ANUBIS_PASS_PATH, search: "?redir=%2Fposts%2F3", hash: "" }, ANUBIS_PASS_PATH), "/posts/3");
  assert.equal(redirectTarget({ pathname: ANUBIS_PASS_PATH, search: "?redir=%2F%2Fevil", hash: "" }, ANUBIS_PASS_PATH), "/");
  const url = new URL(passUrl(ANUBIS_PASS_PATH, { token: "t.s", nonce: 7, response: "00ff", redir: "/x?y=1", elapsedMs: 12.4 }), SITE);
  assert.deepEqual(Object.fromEntries(url.searchParams), { challenge: "t.s", nonce: "7", response: "00ff", redir: "/x?y=1", elapsedTime: "12" });
});

test("solver: gives up after three failures inside five minutes", () => {
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  assert.equal(countFailure(storage, 1_000), false);
  assert.equal(countFailure(storage, 2_000), false);
  assert.equal(countFailure(storage, 3_000), true);
  assert.equal(countFailure(storage, 10 * 60_000), false, "old failures age out");
});

// ---- ALTCHA is gone ---------------------------------------------------------

test("ALTCHA is gone: no code, dependency, route, vendor pin or config refers to it", () => {
  const files = [
    "package.json", "worker.mjs", "constants.mjs", "wrangler.toml", "wrangler.example.toml", ".dev.vars.example",
    "public/index.html", "public/js/vendor-cdn.js", "public/js/api.js", "public/js/attachments.js", "public/js/routes/composer.js",
    ...readdirSync(new URL("api/", ROOT)).filter((name) => name.endsWith(".mjs")).map((name) => "api/" + name),
    ...readdirSync(new URL("api/core/", ROOT)).filter((name) => name.endsWith(".mjs")).map((name) => "api/core/" + name),
  ];
  // Comments may still tell the history; code and config may not.
  const code = (file) => read(file).split("\n").filter((line) => !/^\s*(?:\/\/|#|\*|\/\*)/.test(line)).join("\n");
  for (const file of files) assert.doesNotMatch(code(file), /altcha/i, file);
  assert.equal(existsSync(new URL("public/js/captcha.js", ROOT)), false);
  assert.equal(existsSync(new URL("api/altcha.mjs", ROOT)), false);
  assert.match(read("migrations/0102_drop_altcha_spent.sql"), /DROP TABLE IF EXISTS altcha_spent;/);
});

test("the old /api/altcha/challenge route is gone", async () => {
  const res = await worker.fetch(page("/api/altcha/challenge", { accept: "application/json", ua: "curl/8" }), makeEnv(), {});
  assert.equal(res.status, 404);
});
