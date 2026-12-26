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

// The UK block (uk_block_enabled, OFF by default; api/core/uk-block.ts).
// Pins: while it's on, a request from GB gets a 451 on every path the worker
// knows, except the short list a UK member still needs; nobody else notices;
// caches never carry an answer across the border either way; the switch costs
// no extra database read; staff on the admin host can still turn it off.
//
// The route sweep reads the paths out of the source, so a new route is swept
// the day it's added. It fails if one answers GB with anything but a 451 and
// isn't on ALLOWED below, which is written out here on purpose: opening a path
// to the UK has to be a decision in two places.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import worker from "../worker.ts";
import { LEGAL_CONTACT } from "../api/legal.ts";
import { forgetConfigCache } from "../api/core/config-cache.ts";
import { getSetting } from "../api/core/site-settings.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, seedPost, seedUser, type RequestOptions } from "./helpers/seed.ts";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const SITE = "https://wempos-forum.com";
const ADMIN = "https://admin.wempos-forum.com";

function setBlock(env: TestEnv, on: boolean): void {
  env.__sqlite.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.uk_block_enabled', ?, 0)")
    .run(on ? "true" : "false");
  forgetConfigCache(); // the desk's write does this
}

function blockedEnv(overrides: Readonly<Record<string, unknown>> = {}): TestEnv {
  const env = makeEnv(overrides);
  setBlock(env, true);
  return env;
}

function fetchFrom(env: TestEnv, path: string, country: string | undefined, options: RequestOptions = {}): Promise<Response> {
  const request = makeRequest(path, options);
  if (country !== undefined) Object.defineProperty(request, "cf", { value: { country } });
  return worker.fetch(request, env, { waitUntil() {} } as unknown as ExecutionContext);
}

// --- every path the worker knows, read from the source -----------------------

const SOURCES = [
  "worker.ts", "constants.ts", "src/client/router.ts",
  ...["api/", "api/core/", "api/ai/", "api/import/", "api/live/"].flatMap((folder) =>
    readdirSync(new URL("../" + folder, import.meta.url)).filter((name) => name.endsWith(".ts")).map((name) => folder + name)),
];
const withoutComments = (source: string) => source.replace(/^\s*\/\/.*$/gm, "");

// A path that matches a route regex: each group or class becomes one sample.
const SAMPLES = ["1", "abc", "ABCDEF0123", "abcdef012345", "00000000-0000-0000-0000-000000000000", "en"];
function samplePath(source: string): string | null {
  const regex = new RegExp(source);
  const plain = source.replace(/^\^/, "").replace(/\$$/, "")
    // Optional groups go; a choice takes its first word; the rest is a slot.
    .replace(/\(\?:(?:[^()]|\([^()]*\))*\)[?*]/g, "")
    .replace(/\(\?!(?:[^()])*\)/g, "")
    .replace(/\((\w+)(?:\|\w+)+\)/g, "$1")
    .replace(/\(\?:((?:\\.|[^()|\\])+)\|[^()]*\)/g, "$1")
    .replace(/\((?:[^()])*\)/g, "\uE000")
    .replace(/(?:\[[^\]]*\]|\\d|\\w)(?:[+*]|\{[^}]*\})?/g, "\uE000")
    .replace(/\uE000+/g, "\uE000")
    .replace(/\\(.)/g, "$1");
  for (const first of SAMPLES) {
    for (const second of SAMPLES) {
      let used = 0;
      const path = plain.replace(/\uE000/g, () => (used++ === 0 ? first : second));
      if (regex.test(path)) return path;
    }
  }
  return null;
}

interface KnownPaths { readonly paths: readonly string[]; readonly unread: readonly string[] }
function pathsIn(sources: readonly string[]): KnownPaths {
  const paths = new Set<string>();
  const unread: string[] = [];
  for (const text of sources.map(withoutComments)) {
    for (const [, literal] of text.matchAll(/["'`](\/[^"'`\s\\]*)["'`]/g)) {
      if (literal === undefined || literal.startsWith("//")) continue;
      const path = literal.replace(/\$?\{[^}]*\}/g, "1");
      paths.add(path);
      // "/api/x/" is usually a prefix: something below it has to be blocked too.
      if (path.length > 1 && path.endsWith("/")) paths.add(path + "1");
    }
    for (const [, regex] of text.matchAll(/(?<![\w*])\/(\^\\\/(?:\\.|\[[^\]]*\]|[^/\\\n])*)\//g)) {
      if (regex === undefined) continue;
      const path = samplePath(regex);
      if (path) paths.add(path); else unread.push(regex);
    }
  }
  return { paths: [...paths].sort(), unread };
}
const KNOWN = pathsIn(SOURCES.map(read));

// What GB still reaches. Everything else is a 451.
const ALLOWED = new Set([
  // sign in, get your data, leave
  "/signin", "/api/session", "/api/setup/status", "/api/branding", "/api/auth/login", "/api/auth/logout", "/api/auth/totp",
  "/api/auth/passkey", "/api/auth/passkey/options", "/api/auth/sso/redeem", "/api/auth/recovery",
  "/api/auth/password/forgot", "/api/auth/password/reset", "/api/me/export", "/api/me/delete",
  // the rules, and the ways to report something
  "/privacy", "/terms", "/api/legal/terms", "/api/legal/privacy", "/api/legal/take-it-down", "/copyright", "/api/legal/copyright",
  "/take-it-down", "/api/take-it-down",
  "/report-illegal", "/api/illegal-reports", "/api/illegal-reports/page", "/api/illegal-reports/status", "/api/illegal-reports/complaint",
  // Wempo Accounts' own server calls, behind the relay token
  "/api/relay/password-verify", "/api/relay/password-set", "/api/relay/session-revoke-all", "/api/relay/totp-verify",
  // the admin host's sign-in trip
  "/admin-handoff/start", "/admin-handoff/issue", "/admin-handoff/redeem",
  // static files
  "/styles.css", "/responsive.css", "/fun.css", "/emoji.css", "/maintenance.css", "/favicon.ico", "/sw.js", "/offline.html",
  "/og-image.png", "/og-image.svg",
]);
const ALLOWED_PREFIXES = ["/.within.website/", "/js/", "/locales/", "/icons/", "/img/", "/fonts/"];
const isAllowed = (path: string): boolean => {
  const { pathname } = new URL(path, SITE);
  // The settings page, also with a tab named: "/?settings=security".
  if (path === "/?settings" || path === "/?settings=") return true;
  return ALLOWED.has(pathname) || ALLOWED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
};

test("the sweep reads the worker's paths from the source, and can turn every route pattern into a path", () => {
  assert.deepEqual(KNOWN.unread, [], "teach samplePath() these patterns");
  assert.ok(KNOWN.paths.length > 350, `only ${KNOWN.paths.length} paths`);
  // One of each kind of surface: feed, DMs, search, RSS, agents, sitemap, images, uploads, chat, sign-up.
  for (const path of [
    "/", "/api/posts", "/api/posts/1", "/api/dm/threads/1", "/api/search", "/feed.xml", "/mcp", "/a2a", "/sitemap.xml", "/robots.txt",
    "/llms.txt", "/openapi.json", "/api/attachments/00000000-0000-0000-0000-000000000000", "/api/avatars/1", "/api/gifs",
    "/api/chat/1", "/api/auth/register", "/api/auth/consent", "/posts/1", "/users/1", "/tags",
  ]) assert.ok(KNOWN.paths.includes(path), path);
  // Every handler worker.ts imports lives in a file the sweep read.
  for (const [, file] of read("worker.ts").matchAll(/from "\.\/((?:api|src)\/[^"]+)"/g)) {
    if (file?.startsWith("api/")) assert.ok(SOURCES.includes(file), file);
  }
});

test("route sweep: with the block on, GB gets a 451 on every path the worker knows except the allowlist", async () => {
  const env = blockedEnv({ SITE_ORIGIN: SITE, ADMIN_ORIGIN: ADMIN });
  const escaped: string[] = [];
  const wronglyBlocked: string[] = [];
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const path of [...KNOWN.paths, "/api/a-route-from-next-year", "/a-page-from-next-year"]) {
      for (const method of ["GET", "HEAD", "POST", "DELETE"]) {
        const response = await fetchFrom(env, path, "GB", { method });
        await response.body?.cancel();
        const line = `${method} ${path} -> ${response.status}`;
        // The desk's address only points at the admin host: no content.
        const toAdminHost = response.status === 302 && String(response.headers.get("Location")).startsWith(ADMIN + "/admin");
        if (isAllowed(path)) {
          if (response.status === 451) wronglyBlocked.push(line);
        } else if (response.status !== 451 && !toAdminHost) escaped.push(line);
      }
    }
  } finally {
    console.error = quiet;
  }
  assert.deepEqual(escaped, [], "these escape the UK block");
  assert.deepEqual(wronglyBlocked, [], "a UK member needs these");
});

test("route sweep, admin host: a GB visitor with no session gets nothing but the desk's empty page and the allowlist", async () => {
  const env = blockedEnv({ SITE_ORIGIN: SITE, ADMIN_ORIGIN: ADMIN });
  const escaped: string[] = [];
  for (const path of KNOWN.paths) {
    const { pathname } = new URL(path, ADMIN);
    if (isAllowed(path) || pathname === "/admin" || pathname.startsWith("/admin/")) continue;
    const response = await fetchFrom(env, path, "GB", { host: ADMIN });
    await response.body?.cancel();
    // Pages bounce to the forum (which blocks them) or to the desk; the admin
    // host's robots.txt is one fixed "Disallow: /".
    const bounced = response.status === 302 && /^(?:https:\/\/wempos-forum\.com\/|\/admin$)/.test(String(response.headers.get("Location")));
    if (response.status !== 451 && !bounced && pathname !== "/robots.txt") escaped.push(`${path} -> ${response.status}`);
  }
  assert.deepEqual(escaped, []);
});

// The sweep can only ask for paths it can read. This pins the other half: the
// gate runs before anything that could answer with forum content.
test("worker.ts runs the UK gate before every dispatch", () => {
  const worker = withoutComments(read("worker.ts"));
  const start = worker.indexOf("async function answerRequest(");
  const gate = worker.indexOf("await ukBlockResponse(", start);
  assert.ok(start > 0 && gate > start, "the gate is gone from answerRequest");
  const before = worker.slice(start, gate).replace(/\s+/g, " ");
  const calls = [...before.matchAll(/\b([a-zA-Z.]+)\(/g)].flatMap(([, name]) => name ?? []);
  assert.deepEqual(calls.filter((name) => name !== "if"), [
    "answerRequest", "URL", "configuredOrigin", "url.hostname.endsWith", "Response.redirect",
    "hardMaintenanceScene", "maintenanceResponse", "adminHostRouting",
  ], "something new answers before the UK gate");
  assert.equal(worker.match(/answerRequest\(/g)?.length, 3, "answerRequest has two callers: fetch and the boot island");
  assert.match(worker, /const response = await withCrawlerBudget\(request, requestEnv, ctx, \(env\) => answerRequest\(request, env, ctx\)\);/);
  // The boot island asks from inside a page that already passed the gate, and passes it again.
  assert.match(worker, /\(sub\) => answerRequest\(sub, env, ctx\),/);
  // The painted first screen reads the API pipeline directly, so it asks the gate itself.
  const paint = worker.slice(worker.indexOf("async function readFirstScreen("));
  const asked = paint.indexOf("await ukBlockResponse(request, env, apiUrl, false)");
  assert.ok(asked > 0 && asked < paint.indexOf("await apiResponse("), "the first screen reads past the UK gate");
});

// --- who is and isn't blocked --------------------------------------------------

test("off by default: GB sees the forum like everyone else", async () => {
  const env = makeEnv();
  assert.equal(await getSetting(env, "uk_block_enabled"), false);
  for (const path of ["/", "/api/posts", "/feed.xml", "/sitemap.xml"]) {
    assert.equal((await fetchFrom(env, path, "GB")).status, 200, path);
  }
});

test("only GB is blocked: not the Isle of Man, Jersey, Guernsey, anyone else, or an unknown country", async () => {
  const env = blockedEnv();
  for (const country of ["IM", "JE", "GG", "GI", "IE", "US", "FR", "XX", "T1", "", undefined]) {
    for (const path of ["/", "/api/posts", "/feed.xml"]) {
      assert.equal((await fetchFrom(env, path, country)).status, 200, `${country} ${path}`);
    }
  }
  assert.equal((await fetchFrom(env, "/", "gb")).status, 451);
});

// --- what they get -------------------------------------------------------------

test("pages: a short 451 page with the reason, the contact address and the ways out, never cached", async () => {
  const response = await fetchFrom(blockedEnv(), "/posts/1", "GB");
  assert.equal(response.status, 451);
  assert.match(String(response.headers.get("Content-Type")), /^text\/html/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  // RFC 7725: who is doing the blocking (the forum itself, not a network).
  assert.equal(response.headers.get("Link"), `<${SITE}>; rel="blocked-by"`);
  const html = await response.text();
  assert.match(html, /isn't available in the UK right now/);
  assert.match(html, /Online Safety Act/);
  assert.match(html, new RegExp("mailto:" + LEGAL_CONTACT));
  assert.ok(read("SECURITY.md").includes(LEGAL_CONTACT), "the address is already public");
  for (const [, href] of html.matchAll(/href="(\/[^"]*)"/g)) assert.ok(isAllowed(String(href)), `${href} is linked but blocked`);
  for (const href of ["/signin", "/?settings", "/privacy", "/terms", "/take-it-down", "/report-illegal"]) {
    assert.ok(html.includes(`href="${href}"`), href);
  }
  assert.doesNotMatch(html, /<script/i);
  const head = await fetchFrom(blockedEnv(), "/", "GB", { method: "HEAD" });
  assert.equal(head.status, 451);
  assert.equal(await head.text(), "");
});

test("the block never mentions a way round it", async () => {
  const page = await (await fetchFrom(blockedEnv(), "/", "GB")).text();
  const table = JSON.parse(read("public/locales/en.json")) as Record<string, string>;
  const words = [page, table["errors.ukUnavailable"], table["siteSettings.desc.ukBlockEnabled"], read("docs/site-settings.md")];
  for (const text of words) assert.doesNotMatch(String(text), /\bvpn|\bprox(?:y|ies)\b|\btor\b|another country|get around/i);
});

test("the API, /mcp and /a2a: a coded 451, as problem+json for a caller that asks", async () => {
  const env = blockedEnv();
  for (const path of ["/api/posts", "/mcp", "/a2a"]) {
    const response = await fetchFrom(env, path, "GB");
    assert.equal(response.status, 451, path);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const body = await response.json<{ code: string; error: string }>();
    assert.equal(body.code, "uk_unavailable");
    assert.match(body.error, /isn't available in the UK right now/);
  }
  const problem = await fetchFrom(env, "/api/posts", "GB", { headers: { Accept: "application/problem+json" } });
  assert.match(String(problem.headers.get("Content-Type")), /^application\/problem\+json/);
  const body = await problem.json<{ code: string; status: number; title: string }>();
  assert.deepEqual([body.code, body.status, body.title], ["uk_unavailable", 451, "Unavailable For Legal Reasons"]);
});

// --- what a UK member can still do ----------------------------------------------

test("a UK member can sign in, download their data and delete their account, but not post or read", async () => {
  const env = blockedEnv();
  const userId = await seedUser(env.__sqlite, { username: "ukmember", password: "correct-horse-battery" });
  seedPost(env.__sqlite, { authorId: userId, body: "from before the block" });
  const signedIn = await fetchFrom(env, "/api/auth/login", "GB", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { username: "ukmember", password: "correct-horse-battery" },
  });
  assert.equal(signedIn.status, 200, await signedIn.clone().text());
  const session = {
    cookie: String(signedIn.headers.get("Set-Cookie")).split(";")[0] ?? "",
    csrf: (await signedIn.json<{ csrfToken: string }>()).csrfToken,
  };
  assert.equal((await fetchFrom(env, "/api/session", "GB", { session })).status, 200);
  assert.equal((await fetchFrom(env, "/?settings", "GB", { session })).status, 200);
  const post = await fetchFrom(env, "/api/posts", "GB", { method: "POST", session, body: { body: "hello" } });
  assert.equal(post.status, 451);
  assert.equal((await fetchFrom(env, "/api/posts", "GB", { session })).status, 451);
  const exported = await fetchFrom(env, "/api/me/export", "GB", { session });
  assert.equal(exported.status, 200);
  assert.match(await exported.text(), /from before the block/);
  assert.equal((await fetchFrom(env, "/api/me/delete", "GB", { method: "POST", session })).status, 200);
  assert.equal(env.__sqlite.prepare("SELECT 1 FROM users WHERE id = ?").get(userId), undefined);
});

// The browser stops on its first failed call here, and then there's no form.
test("the sign-in page can boot: every call src/client/app.ts makes before drawing the form answers GB", async () => {
  const env = blockedEnv();
  const status = await fetchFrom(env, "/api/setup/status", "GB");
  assert.equal(status.status, 200);
  // Flags only (one of them, selfHosted, since the self-host package): nothing to read here.
  const flags = Object.values(await status.json<Record<string, unknown>>()).map((value) => typeof value);
  assert.deepEqual(flags, ["boolean", "boolean", "boolean", "boolean"]);
  assert.equal((await fetchFrom(env, "/api/session", "GB")).status, 200);
});

test("the settings page is the only thing open on /: no feed, search or markdown behind its address", async () => {
  const env = blockedEnv();
  assert.equal((await fetchFrom(env, "/?settings", "GB")).status, 200);
  assert.equal((await fetchFrom(env, "/?settings&q=hello", "GB")).status, 451);
  assert.equal((await fetchFrom(env, "/?settings", "GB", { headers: { Accept: "text/markdown" } })).status, 451);
  assert.equal((await fetchFrom(env, "/?view=new", "GB")).status, 451);
  // A named tab is the same page: painted, and without anyone's posts in it.
  seedPost(env.__sqlite, { authorId: await seedUser(env.__sqlite, { username: "neighbour" }), body: "A-NEIGHBOURS-POST" });
  for (const path of ["/?settings", "/?settings=security", "/signin"]) {
    const page = await fetchFrom(env, path, "GB");
    assert.equal(page.status, 200, path);
    assert.doesNotMatch(await page.text(), /A-NEIGHBOURS-POST|neighbour/, path);
  }
});

test("TAKE IT DOWN and the legal pages answer GB", async () => {
  const env = blockedEnv();
  for (const path of ["/privacy", "/terms", "/take-it-down", "/api/legal/privacy", "/api/legal/terms", "/api/legal/take-it-down"]) {
    assert.equal((await fetchFrom(env, path, "GB")).status, 200, path);
  }
  // A real refusal from the form's own check, not the block.
  const request = await fetchFrom(env, "/api/take-it-down", "GB", { method: "POST", session: forgeSession(env.__sqlite, null), body: {} });
  assert.equal(request.status, 400);
});

// --- signed in, still nothing to read --------------------------------------------

const MARK = "SOMEONE-ELSES-WORDS";

// A UK member with everything another member could have left for them.
async function memberWithNeighbours(env: TestEnv) {
  const db = env.__sqlite;
  const member = await seedUser(db, { username: "ukreader", password: "correct-horse-battery" });
  const other = await seedUser(db, { username: "neighbour77" });
  db.prepare("UPDATE users SET bio = ? WHERE id = ?").run(MARK, other);
  const mine = seedPost(db, { authorId: member, body: "my own words" });
  const theirs = seedPost(db, { authorId: other, body: MARK });
  const reply = seedPost(db, { authorId: other, body: MARK, parentId: mine });
  db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, ?, ?, 1, ?)").run(member, mine, reply, MARK);
  db.prepare("INSERT INTO invites (user_id, inviter_id, created_at) VALUES (?, ?, 1)").run(member, other);
  db.prepare("INSERT INTO wall_posts (owner_id, author_id, body, created_at) VALUES (?, ?, ?, 1)").run(member, other, MARK);
  db.prepare("INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (1, ?, ?, 1)").run(member, other);
  db.prepare("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (1, ?, ?, 1)").run(other, MARK);
  db.prepare("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, 1)").run(member, theirs);
  return { member, session: forgeSession(db, member) };
}

test("a signed-in UK member's session carries nothing from other members, and the block costs it no unread or invite read", async () => {
  const env = blockedEnv();
  const { session } = await memberWithNeighbours(env);
  type SessionBody = { user: Record<string, unknown>; unreadNotifications: number; csrfToken: string };
  const abroad = await (await fetchFrom(env, "/api/session", "FR", { session })).json<SessionBody>();
  assert.equal(abroad.user.invitedBy, "neighbour77", "nothing to hide, so this proves nothing");
  assert.equal(abroad.unreadNotifications, 1);
  const home = await (await fetchFrom(env, "/api/session", "GB", { session })).json<SessionBody>();
  assert.equal(home.user.username, "ukreader");
  assert.ok(home.csrfToken);
  assert.equal(home.user.invitedBy, null);
  assert.equal(home.user.onboarding, undefined);
  assert.equal(home.unreadNotifications, 0);
  setBlock(env, false);
  assert.equal((await (await fetchFrom(env, "/api/session", "GB", { session })).json<SessionBody>()).unreadNotifications, 1);
});

test("signed in from the UK, no allowed address shows another member's words or name, in any format", async () => {
  const env = blockedEnv({ SITE_ORIGIN: SITE, ADMIN_ORIGIN: ADMIN });
  const { session } = await memberWithNeighbours(env);
  const db = env.__sqlite;
  const owner = forgeSession(db, await seedUser(db, { username: "leakowner", role: "admin" }));
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const host of [SITE, ADMIN]) {
      for (const who of [session, owner]) {
        for (const path of [...ALLOWED, "/?settings", "/admin", "/admin/reports", "/admin/settings", "/api/admin/settings"]) {
          for (const query of ["", "q=neighbour77", "post=2", "user=neighbour77"]) {
            for (const accept of ["*/*", "text/html", "text/markdown", "application/json"]) {
              const address = path + (query ? (path.includes("?") ? "&" : "?") + query : "");
              const response = await fetchFrom(env, address, "GB", { host, session: who, headers: { Accept: accept } });
              assert.doesNotMatch(await response.text(), /SOMEONE-ELSES-WORDS|neighbour77/, `${host}${address} as ${accept}`);
            }
          }
        }
      }
    }
  } finally {
    console.error = quiet;
  }
});

test("a signed-in UK member is blocked from every read a member normally has", async () => {
  const env = blockedEnv();
  const { member, session } = await memberWithNeighbours(env);
  for (const path of [
    "/", "/posts/1", "/users/neighbour77", "/api/posts", "/api/posts/2", "/api/notifications", "/api/search?q=hello", "/api/dm/threads",
    "/api/dm/threads/1", "/api/chat/1", "/api/bookmarks", "/api/me/facts", `/api/avatars/${member}`,
    "/api/attachments/00000000-0000-0000-0000-000000000000", "/feed.xml", "/sitemap.xml", "/llms.txt", "/mcp", "/a2a",
  ]) assert.equal((await fetchFrom(env, path, "GB", { session })).status, 451, path);
});

test("every address the worker answers on is blocked, known or not", async () => {
  const env = blockedEnv({ SITE_ORIGIN: SITE, ADMIN_ORIGIN: ADMIN });
  const routes = [...read("wrangler.toml").matchAll(/pattern = "([^"]+)", custom_domain/g)].map(([, host]) => String(host));
  assert.ok(routes.length >= 4, routes.join());
  for (const host of [...routes, "forum-mirror.example"]) {
    for (const path of ["/api/posts", "/feed.xml", "/mcp", "/"]) {
      const response = await fetchFrom(env, path, "GB", { host: "https://" + host });
      const bounced = response.status === 302 && /^(?:https:\/\/wempos-forum\.com\/|\/admin$)/.test(String(response.headers.get("Location")));
      assert.ok(response.status === 451 || bounced, `${host}${path} -> ${response.status}`);
    }
  }
});

// --- sign-up -------------------------------------------------------------------

let counter = 0;
function register(env: TestEnv, from: string | undefined, picked: string) {
  counter += 1;
  return fetchFrom(env, "/api/auth/register", from, {
    method: "POST", session: forgeSession(env.__sqlite, null), headers: { "CF-Connecting-IP": `198.51.100.${counter}` },
    body: {
      username: `ukjoin${counter}`, password: "correct-horse-battery", consent: { agree: true, country: picked },
      age: { birthYear: new Date().getUTCFullYear() - 30, birthMonth: 6 },
    },
  });
}

test("sign-up: refused from GB, and from anywhere with the UK picked, only while the block is on", async () => {
  const env = blockedEnv();
  // A new forum takes no sign-ups before its owner.
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  const users = () => Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM users").get()?.n);
  for (const [from, picked] of [["GB", "FR"], ["GB", "GB"], ["FR", "GB"], ["FR", "UK"], [undefined, "GB"]] as const) {
    const refused = await register(env, from, picked);
    assert.equal(refused.status, 451, `${from} picking ${picked}`);
    assert.equal((await refused.json<{ code: string }>()).code, "uk_unavailable");
  }
  assert.equal(users(), 1);
  assert.equal((await register(env, "FR", "FR")).status, 201);
  setBlock(env, false);
  assert.equal((await register(env, "GB", "GB")).status, 201);
});

// --- caches ---------------------------------------------------------------------

type CacheGlobal = { caches?: { default: { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> } } };

test("edge cache: a copy another country warmed never reaches GB, and GB's block is never stored for anyone", async () => {
  const store = new Map<string, Response>();
  const touched: string[] = [];
  const holder = globalThis as unknown as CacheGlobal;
  holder.caches = { default: {
    async match(request) { touched.push("match " + request.url); return store.get(request.url)?.clone(); },
    async put(request, response) { touched.push("put " + request.url); store.set(request.url, response); },
  } };
  try {
    const env = blockedEnv();
    const authorId = await seedUser(env.__sqlite, { username: "cached" });
    seedPost(env.__sqlite, { authorId, body: "a cached post" });
    const paths = ["/api/posts", "/feed.xml", "/sitemap.xml"];
    for (const path of paths) {
      // GB first: nothing may be stored from its answer.
      assert.equal((await fetchFrom(env, path, "GB")).status, 451, path);
      assert.equal(touched.length, 0, path + " touched the cache for GB");
      const warm = await fetchFrom(env, path, "FR");
      assert.equal(warm.status, 200, path);
      const text = await warm.text();
      assert.ok(touched.some((line) => line.startsWith("put ")), path + " wasn't cached, so this proves nothing");
      touched.length = 0;
      const blocked = await fetchFrom(env, path, "GB");
      assert.equal(blocked.status, 451, path);
      assert.doesNotMatch(await blocked.text(), /cached/);
      assert.equal(touched.length, 0, path + " read the cache for GB");
      assert.equal(await (await fetchFrom(env, path, "FR")).text(), text, path);
      touched.length = 0;
    }
  } finally {
    delete holder.caches;
  }
});

// --- cost -------------------------------------------------------------------------

function countReads(env: TestEnv) {
  const seen: string[] = [];
  const db = env.FORUM_DB as unknown as { prepare: (sql: string) => unknown };
  const prepare = db.prepare.bind(db);
  db.prepare = (sql: string) => { seen.push(sql); return prepare(sql); };
  return async (path: string, country: string | undefined, options: RequestOptions = {}) => {
    seen.length = 0;
    const response = await fetchFrom(env, path, country, options);
    await response.body?.cancel();
    return [...seen];
  };
}
const SETTINGS_READ = /FROM site_settings WHERE key LIKE 'setting\.%'/;

test("no extra database read: the gate shares the request's one settings read, and only GB asks for it", async () => {
  const env = makeEnv();
  const reads = countReads(env);
  await reads("/", "FR"); // fills the module-level caches
  for (const path of ["/", "/api/posts", "/feed.xml", "/sitemap.xml", "/mcp", "/signin", "/robots.txt"]) {
    await reads(path, "FR"); // warms the path's own caches, so only the settings read differs
    forgetConfigCache();
    const france = (await reads(path, "FR")).length;
    forgetConfigCache();
    assert.equal((await reads(path, "GB")).length, france, path + " switch off");
  }
  setBlock(env, true);
  for (const path of ["/", "/api/posts", "/posts/1", "/mcp", "/api/automod/run"]) {
    forgetConfigCache(); // count the read a fresh isolate makes
    const blocked = await reads(path, "GB");
    assert.equal(blocked.length, 1, path + ": " + blocked.join(" | "));
    assert.match(String(blocked[0]), SETTINGS_READ);
  }
  // An allowed path is settled by its name: the gate itself reads nothing.
  const france = (await reads("/api/session", "FR")).length;
  assert.equal((await reads("/api/session", "GB")).length, france);
});

test("a failed settings read keeps the UK block closed", async () => {
  const broken = { FORUM_DB: { prepare() { return { all: async () => { throw new Error("D1 is having a moment"); } }; } } };
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal(await getSetting(broken as unknown as Parameters<typeof getSetting>[0], "uk_block_enabled"), true);
  } finally {
    console.error = quiet;
  }
});

// --- staff --------------------------------------------------------------------------

test("the owner can turn it off from the UK on the admin host, and nobody else gets in that way", async () => {
  const env = blockedEnv({ SITE_ORIGIN: SITE, ADMIN_ORIGIN: ADMIN });
  const ownerId = await seedUser(env.__sqlite, { username: "ukowner", role: "admin" });
  const adminId = await seedUser(env.__sqlite, { username: "ukadmin", role: "moderator" });
  const memberId = await seedUser(env.__sqlite, { username: "ukplain" });
  const owner = forgeSession(env.__sqlite, ownerId);
  const onAdmin = (path: string, options: RequestOptions = {}) => fetchFrom(env, path, "GB", { host: ADMIN, ...options });
  // The desk's page loads and starts the sign-in trip before there's a session.
  assert.equal((await onAdmin("/admin/settings")).status, 200);
  assert.equal((await onAdmin("/admin-handoff/start")).status, 302);
  const issued = await fetchFrom(env, "/admin-handoff/issue?state=" + "a".repeat(32), "GB", { session: owner });
  assert.match(String(issued.headers.get("Location")), /^https:\/\/admin\.wempos-forum\.com\/admin-handoff\/redeem\?t=/);
  // No session, or a plain member's: the admin host is no side door.
  for (const session of [null, forgeSession(env.__sqlite, memberId)]) {
    for (const path of ["/api/posts", "/feed.xml", "/api/admin/settings"]) {
      assert.equal((await onAdmin(path, { session })).status, 451, path);
    }
  }
  // Staff get the switches and nothing to read: no posts, reports or members.
  for (const session of [owner, forgeSession(env.__sqlite, adminId)]) {
    for (const path of ["/api/posts", "/feed.xml", "/api/admin/reports", "/api/admin/users", "/api/dm/threads", "/api/notifications"]) {
      assert.equal((await onAdmin(path, { session })).status, 451, path);
    }
  }
  // On the forum itself staff are visitors like anyone else.
  assert.equal((await fetchFrom(env, "/api/posts", "GB", { session: owner })).status, 451);
  const off = await onAdmin("/api/admin/settings", { method: "PUT", session: owner, body: { key: "uk_block_enabled", value: false } });
  assert.equal(off.status, 200, await off.clone().text());
  assert.equal((await fetchFrom(env, "/api/posts", "GB")).status, 200);
});

test("a forum with no admin host: signed-in staff keep the desk, so the switch can be turned off", async () => {
  const env = blockedEnv();
  const ownerId = await seedUser(env.__sqlite, { username: "soloowner", role: "admin" });
  const memberId = await seedUser(env.__sqlite, { username: "solomember" });
  assert.equal((await fetchFrom(env, "/admin/settings", "GB", { session: forgeSession(env.__sqlite, ownerId) })).status, 200);
  assert.equal((await fetchFrom(env, "/admin/settings", "GB", { session: forgeSession(env.__sqlite, memberId) })).status, 451);
  assert.equal((await fetchFrom(env, "/admin/settings", "GB")).status, 451);
});

test("the switch keeps a dated log: one line per real change, on, off and reset, that nothing overwrites", async () => {
  const env = makeEnv();
  const session = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "logowner", role: "admin" }));
  type Saved = { ukBlockLog: { at: string; value: string }[] };
  const put = async (body: Record<string, unknown>) => {
    const response = await fetchFrom(env, "/api/admin/settings", "US", { method: "PUT", session, body: { key: "uk_block_enabled", ...body } });
    assert.equal(response.status, 200, await response.clone().text());
    // Two changes never share a millisecond.
    await new Promise((resolve) => setTimeout(resolve, 3));
    return (await response.json<Saved>()).ukBlockLog;
  };
  assert.deepEqual(await put({ value: false }), [], "off to off isn't a change");
  const before = Date.now();
  const [first] = await put({ value: true });
  assert.equal(first?.value, "on");
  assert.ok(Date.parse(String(first?.at)) >= before - 5 && Date.parse(String(first?.at)) <= Date.now());
  assert.equal((await put({ value: true })).length, 1, "on to on isn't a change");
  assert.deepEqual((await put({ value: false })).map((line) => line.value), ["off", "on"]);
  await put({ value: true });
  const log = await put({ reset: true });
  assert.deepEqual(log.map((line) => line.value), ["off", "on", "off", "on"]);
  assert.deepEqual(log.at(-1), first);
  // Other settings aren't logged, and the log is the owner's.
  await fetchFrom(env, "/api/admin/settings", "US", { method: "PUT", session, body: { key: "invite_only", value: true } });
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'uk_block_log.%'").get()?.n, 4);
  const member = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "logmember" }));
  assert.equal((await fetchFrom(env, "/api/admin/settings", "US", { session: member })).status, 403);
});
