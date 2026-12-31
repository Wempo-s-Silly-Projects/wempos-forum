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

// The release smoke test against a small fake forum over real HTTP: the
// healthy one passes, and every way we know a build can be broken fails the
// check that is there for it. The page is the real public/index.html and the
// files are the real ones, so the shell and the smoke can't drift apart.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { smoke } from "../../scripts/release/smoke.js";
import { pageAssets } from "../../scripts/release/smoke/checks-assets.js";
import { edgeFilesPage } from "../../scripts/release/smoke/checks-locked.js";
import { OTHER_PAGES } from "../../scripts/release/smoke/checks-reads.js";
import { mostDifferent } from "../../scripts/release/smoke/variety.js";
import { pageAt, pageModule } from "../../public/js/shared/routes.js";

const PUBLIC = fileURLToPath(new URL("../../public", import.meta.url).href);
const SHELL = readFileSync(PUBLIC + "/index.html", "utf8");
// The same page with only the files the breaking tests break: parsing every
// script again for each of them would take the suite half a minute.
const withoutOther = (part) =>
  (/^<script\b[^>]*src="\/js\/(?!app\.js|theme-preload\.js)/.test(part) ? part.split("</script>").slice(1).join("</script>") : part);
const [MODULE] = pageAssets(SHELL).modules.map(({ path }) => path);
const SLIM = SHELL.replace(/<link rel="modulepreload" href="([^"]*)"[^>]*>/g, (tag, path) => (path === MODULE ? tag : ""))
  .split(/(?=<script\b)/).map(withoutOther).join("");
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const MIGRATIONS = ["0001_a.sql", "0002_b.sql"];
const SECRET_TEXT = "zz-member-words-zz";
const TYPES = { js: "text/javascript", css: "text/css", json: "application/json" };

const json = (value, status = 200, headers = {}) => ({ status, type: "application/json; charset=utf-8", body: JSON.stringify(value), headers });
const boom = json({ error: SECRET_TEXT }, 500);
const maintenance = json({ error: "down", code: "maintenance_mode" }, 503);
const SOURCE = "https://github.com/Wempo-s-Silly-Projects/wempos-forum/tree/01234567";
const page = (path = "/", stamp = "6.0@01234567", shell = SLIM, source = SOURCE) => ({
  type: "text/html; charset=utf-8",
  body: shell.replace("</head>", `<meta name="app-build" content="${stamp}"><meta name="source-url" content="${source}"><link rel="canonical" href="https://forum.example${path}"></head>`),
});
const post = (id, more = {}) => ({
  id, body: SECRET_TEXT, board: "general", createdAt: "2026-12-01T00:00:00.000Z", author: { id: 1, username: "Ann_1" }, replyCount: 0, parent: null, ...more,
});
const FEED = { posts: [post(9), post(7, { replyCount: 1 }), post(5, { locked: true })], nextBefore: null };
const REPLIES = [post(8, { parent: { id: 7 } })];

const healthy = {
  ...Object.fromEntries([5, 9].flatMap((id) => [[`/api/posts/${id}`, json({ ...post(id), replies: [] })], [`/posts/${id}`, page(`/posts/${id}`)]])),
  "/": page(), "/posts/7": page("/posts/7"), "/c/general": page("/c/general"), "/signin": page("/signin"),
  "/api/version": json({ version: "6.0", commit: "01234567" }),
  "/api/version/schema": json({ migrations: ["0000_older.sql", ...MIGRATIONS] }),
  "/api/setup/status": json({ required: false, secretConfigured: false, passwordSecurityConfigured: true }),
  "/api/relay/password-verify": json({ error: "relay refused." }, 403),
  "/api/posts": (_request, url) => (url.searchParams.get("board") === "suggestions" ? json({ posts: [], nextBefore: null }) : json(FEED)),
  "/api/posts/7": json({ ...post(7), replies: REPLIES }),
  "/api/posts/7/replies": json({ replies: REPLIES, nextBefore: null }),
  "/api/users/Ann_1": json({ id: 1, username: "Ann_1", postsCount: 3 }),
  "/api/search": json({ users: [{ id: 1, username: "Ann_1" }], posts: [] }),
  "/api/session": json({ user: null, csrfToken: "token-1" }, 200, { "Set-Cookie": "__Host-wempo_session=s1; Path=/; Secure; HttpOnly" }),
  "/api/auth/login": (request) => (request.headers.cookie?.includes("s1") && request.headers["x-csrf-token"] === "token-1" && request.headers.origin
    ? json({ error: "no", code: "bad_credentials" }, 401)
    : json({ error: "ran out", code: "session_expired" }, 401)),
  "/feed.xml": { type: "application/rss+xml; charset=utf-8", body: '<?xml version="1.0"?><rss version="2.0"><channel><item></item></channel></rss>\n' },
  "/robots.txt": { type: "text/plain", body: "User-agent: *\nAllow: /\n" },
  "/emoji.css": { type: "text/css", body: "a{}" },
};

function answerFor(overrides, request) {
  const url = new URL(request.url ?? "/", "http://fake");
  const route = overrides[url.pathname] ?? healthy[url.pathname];
  if (route) return typeof route === "function" ? route(request, url) : route;
  if (url.pathname.startsWith("/api/")) return json({ error: "that API endpoint doesn't exist!" }, 404);
  const file = PUBLIC + url.pathname;
  const type = TYPES[url.pathname.split(".").at(-1) ?? ""];
  // Like the real one: a missing file is the home page.
  return type && existsSync(file) ? { type, body: readFileSync(file, "utf8") } : page(url.pathname);
}

const servers = new Set();
after(() => { for (const server of servers) { server.closeAllConnections(); server.close(); } });

async function forum(overrides = {}) {
  const seen = [];
  const server = createServer((request, response) => {
    seen.push(request);
    const answer = answerFor(overrides, request);
    if (answer.drop) return void request.socket.destroy();
    if (answer.hang) return;
    response.writeHead(answer.status ?? 200, { "Content-Type": answer.type ?? "text/plain", ...answer.headers });
    response.end(answer.body ?? "");
  });
  servers.add(server);
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  return { seen, origin: `http://127.0.0.1:${(server.address()).port}` };
}

const target = (origin, more = {}) => ({
  app: "forum", origin, headers: { "X-Override": "candidate" }, commit: COMMIT, migrations: MIGRATIONS, depth: "full", ...more,
});
const failed = (results) => results.filter((result) => !result.ok).map((result) => result.name);
async function failures(overrides, more = {}) {
  const { origin } = await forum(overrides);
  const results = await smoke(target(origin, more));
  for (const { detail } of results) assert.doesNotMatch(detail, new RegExp(`${SECRET_TEXT}|Ann_1|token-1|s1;`), "details are safe to print");
  return failed(results);
}

test("a healthy forum passes, in few requests, each with the override header", async () => {
  for (const [depth, most] of [["full", 50], ["light", 8]]) {
    const { seen, origin } = await forum({ "/": page("/", "6.0@01234567", SHELL) });
    const results = await smoke(target(origin, { depth }));
    assert.deepEqual(results.filter((result) => !result.ok), [], depth);
    assert.ok(seen.length <= most, `${depth}: ${seen.length} requests`);
    assert.ok(seen.every((request) => request.headers["x-override"] === "candidate"));
    assert.ok(seen.every((request) => /wempos-release-smoke/.test(request.headers["user-agent"] ?? "")));
    const posted = seen.filter((request) => request.method !== "GET").map((request) => request.url);
    assert.deepEqual(posted, depth === "full" ? ["/api/relay/password-verify", "/api/auth/login"] : ["/api/relay/password-verify"]);
  }
});

test("the feed is asked with a cursor no cache has seen, a new one every run", async () => {
  const { seen, origin } = await forum();
  await smoke(target(origin, { depth: "light" }));
  await smoke(target(origin, { depth: "light" }));
  const cursors = seen.map((request) => request.url ?? "").filter((url) => url.startsWith("/api/posts?"));
  assert.equal(cursors.length, 2);
  assert.equal(new Set(cursors).size, 2);
});

test("one broken kind of thread is enough, and the kinds are looked for", async () => {
  // Thread 5 is the only locked one; thread 7 is the one every check opens.
  assert.deepEqual(await failures({ "/api/posts/5": boom }), ["other threads"]);
  const mixedUp = json({ ...post(5), replies: [{ ...post(6), parent: { id: 7 } }] });
  assert.deepEqual(await failures({ "/api/posts/5": mixedUp }), ["other threads"], "a reply from another thread");
  assert.deepEqual(await failures({ "/posts/5": { status: 500, type: "text/html", body: "oops" } }), ["other threads"]);
  const long = (id, more = {}) => post(id, { body: "x", ...more });
  const many = [...Array.from({ length: 50 }, (_, at) => long(100 + at)), long(3, { poll: { closed: true } }), long(2, { body: "![a](b)" }), long(1, { createdAt: "2019-01-01T00:00:00Z" })];
  const chosen = mostDifferent(many, 4).map(({ id }) => id);
  assert.deepEqual([...chosen].sort(), [1, 2, 3], "the three odd ones, and no more of the same");
  assert.deepEqual(mostDifferent([], 4), []);
});

test("a page or version from another build says so; a missing or odd stamp doesn't", async () => {
  const other = async (overrides) =>
    (await smoke(target((await forum(overrides)).origin, { depth: "light" }))).filter(({ otherBuild }) => otherBuild).map(({ name }) => name);
  const stamped = (commit) => ({ "/": page("/", `6.0@${commit}`), "/api/version": json({ version: "6.0", commit }) });
  assert.deepEqual(await other(stamped("db230a1")), ["version", "home page"]);
  for (const commit of ["", "0123456789-dirty", "main"]) assert.deepEqual(await other(stamped(commit)), [], commit);
});

// The browser compares the whole text, so a page that says it differently from
// /api/version shows every visitor the "new version" banner, or reloads.
test("the whole stamp has to match /api/version, on every kind of page", async () => {
  for (const stamp of ["5.9@01234567", "01234567", "@01234567", " 6.0@01234567", `6.0@${COMMIT}`]) {
    assert.deepEqual(await failures({ "/": page("/", stamp) }, { depth: "light" }), ["home page"], stamp);
  }
  assert.deepEqual(await failures({ "/signin": page("/signin", "5.9@01234567") }), ["sign-in page"]);
  assert.deepEqual(await failures({ "/rules": page("/rules", "5.9@01234567") }), ["other pages"]);
  const twice = page();
  const doubled = { ...twice, body: (twice.body ?? "").replace("</head>", '<meta name="app-build" content="6.0@01234567"></head>') };
  assert.deepEqual(await failures({ "/": doubled }, { depth: "light" }), ["home page"], "two stamps");
});

test("no owner can switch off a page every release has to have", () => {
  for (const path of OTHER_PAGES) {
    const { name } = pageAt(path);
    assert.notEqual(name, "not-found", path);
    assert.equal(pageModule(name), null, path);
  }
});

test("the source link has to lead to this commit, or to the owner's own address", async () => {
  const linked = (source) => failures({ "/": page("/", undefined, undefined, source) }, { depth: "light" });
  assert.deepEqual(await linked("https://example.org/my-fork"), []);
  for (const wrong of ["", SOURCE.replace("01234567", "7654321"), SOURCE.replace("01234567", "main")]) {
    assert.deepEqual(await linked(wrong), ["home page"], wrong);
  }
});

test("the build stamp has to be this commit", async () => {
  // One deploy sets both, so a good stamp is on the page in the same length.
  const stamped = (commit) => ({
    "/api/version": json({ version: "6.0", commit }), ...([COMMIT, "0123456"].includes(String(commit)) ? { "/": page("/", `6.0@${String(commit)}`) } : {}),
  });
  assert.deepEqual(await failures(stamped(COMMIT), { depth: "light" }), []);
  for (const commit of ["", "0123", "0123456", "fffffff", undefined, null, COMMIT + "0", COMMIT + "-dirty"]) {
    const wanted = commit === "0123456" ? [] : ["version"];
    assert.deepEqual(await failures(stamped(commit), { depth: "light" }), wanted, String(commit));
  }
  assert.ok((await failures({}, { commit: "", depth: "light" })).includes("version"), "no commit to compare with");
  assert.deepEqual(await failures({ "/": page("/", "6.0@fffffff") }, { depth: "light" }), ["home page"]);
  assert.deepEqual(await failures({ "/": page("/", "6.0") }), ["home page"], "and the files are still checked");
});

test("maintenance left on, for the whole site, its API or its pages", async () => {
  const everything = new Proxy({}, { get: (_target, path) => (String(path).startsWith("/api/") ? maintenance : { status: 503, type: "text/html", body: '<link rel="stylesheet" href="/maintenance.css">' }) });
  assert.ok((await failures(everything)).includes("maintenance"));
  assert.ok((await failures(everything, { depth: "light" })).includes("maintenance"));
  assert.ok((await failures({ "/api/posts": maintenance }, { depth: "light" })).includes("maintenance"));
  const pageOnly = { "/": { type: "text/html", body: '<html><head><title>x</title><link rel="stylesheet" href="/maintenance.css"></head></html>' } };
  assert.ok((await failures(pageOnly, { depth: "light" })).includes("maintenance"), "even with a 200");
});

test("a missing relay secret, password secret or owner", async () => {
  const relay = { "/api/relay/password-verify": json({ error: "relay is not configured." }, 503) };
  assert.deepEqual(await failures(relay), ["relay secret"]);
  assert.deepEqual(await failures(relay, { depth: "light" }), ["relay secret"]);
  assert.deepEqual(await failures({ "/api/relay/password-verify": json({ valid: false }) }), ["relay secret"], "an open relay");
  assert.deepEqual(await failures({ "/api/setup/status": json({ required: false, passwordSecurityConfigured: false }) }), ["secrets"]);
  assert.deepEqual(await failures({ "/api/setup/status": json({ required: true, passwordSecurityConfigured: true }) }), ["secrets"]);
});

test("a migration of this build that isn't applied, or can't be read", async () => {
  assert.deepEqual(await failures({ "/api/version/schema": json({ migrations: ["0001_a.sql"] }) }), ["migrations"]);
  assert.deepEqual(await failures({ "/api/version/schema": boom }), ["migrations"]);
  assert.deepEqual(await failures({ "/api/version/schema": json({}) }), ["migrations"]);
  assert.deepEqual(await failures({}, { migrations: [] }), ["migrations"], "nothing to check for is not a pass");
});

test("a forum with no threads, or none with replies, is a failure and never a pass", async () => {
  const empty = await failures({ "/api/posts": json({ posts: [], nextBefore: null }) });
  for (const name of ["feed", "thread view", "thread page", "profile", "search", "rss"]) assert.ok(empty.includes(name), name);
  assert.ok((await failures({ "/api/posts": json({ posts: [post(9)], nextBefore: null }), "/api/posts/9": json({ ...post(9), replies: [] }) }, { depth: "light" })).includes("thread view"));
});

const NO_THREADS = { "/api/posts": json({ posts: [], nextBefore: null }), "/feed.xml": { type: "application/rss+xml", body: '<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>\n' } };
const NO_OWNER = { "/api/setup/status": json({ required: true, passwordSecurityConfigured: true }) };
const sitemap = (...paths) => ({
  type: "application/xml; charset=utf-8", body: `<?xml version="1.0"?>\n<urlset>${paths.map((path) => `<url><loc>https://x.example${path}</loc></url>`).join("")}</urlset>\n`,
});

test("beta may be empty: with no owner yet, or an owner and no thread", async () => {
  for (const overrides of [{ ...NO_THREADS, ...NO_OWNER }, { ...NO_THREADS, "/sitemap.xml": sitemap("/", "/c/general") }]) {
    for (const depth of ["full", "light"]) {
      const { origin } = await forum(overrides);
      const results = await smoke(target(origin, { depth, mayBeEmpty: true }));
      assert.deepEqual(failed(results), [], depth);
      assert.ok(results.find(({ name }) => name === "thread view")?.skipped, "says that it looked at no thread");
      assert.ok(!results.find(({ name }) => name === "home page")?.skipped);
      assert.ok((await failures(overrides, { depth })).includes("feed"), "never on the live site");
    }
  }
});

test("a feed that lost its threads isn't an empty beta", async () => {
  const beta = { mayBeEmpty: true, depth: "light" };
  assert.ok((await failures({ ...NO_THREADS, "/sitemap.xml": sitemap("/", "/posts/7") }, beta)).includes("feed"), "the sitemap has threads");
  assert.ok((await failures({ ...NO_THREADS, "/sitemap.xml": boom }, beta)).includes("feed"), "nobody can say");
  assert.deepEqual(await failures(NO_OWNER, { mayBeEmpty: true }), ["secrets"], "threads without an owner");
  assert.ok((await failures({ ...NO_THREADS, ...NO_OWNER, "/": maintenance }, beta)).includes("maintenance"));
});

test("a young beta may have threads and no reply, unless the count is wrong", async () => {
  const lonely = { "/api/posts": json({ posts: [post(9)], nextBefore: null }), "/api/posts/9/replies": json({ replies: [], nextBefore: null }) };
  assert.deepEqual(await failures(lonely, { mayBeEmpty: true }), []);
  const miscounted = { ...lonely, "/api/posts/9": json({ ...post(9), replies: [post(10, { parent: { id: 9 } })] }) };
  assert.ok((await failures(miscounted, { mayBeEmpty: true })).includes("thread view"));
});

const LOCKED_API = json({ error: "this site is locked.", code: "site_locked" }, 403);
const lockPage = (stamp = "6.0@01234567") => ({
  status: 403, type: "text/html; charset=utf-8",
  body: `<!doctype html><html><head><meta name="site-lock" content="1"><meta name="app-build" content="${stamp}"><title>enter the site code</title></head><body></body></html>`,
});
const EDGE_FILES = /^\/(?:js|locales|icons|img|fonts)\/|^\/(?:styles|fun|responsive)\.css$/;
const isApi = (path) => path.startsWith("/api/") || path === "/mcp" || path === "/a2a";
// Every address the Worker answers is locked, except the ones in `open`.
const lockedBeta = (open = {}, stamp) => new Proxy({}, {
  get: (_target, key) => {
    const path = String(key);
    return open[path] ?? (EDGE_FILES.test(path) ? undefined : isApi(path) ? LOCKED_API : lockPage(stamp));
  },
});
const BETA = { mayBeLocked: true, mayBeEmpty: true };

test("a locked beta passes on its lock page's stamp, and says what it couldn't look at", async () => {
  for (const [depth, most] of [["full", 60], ["light", 6]]) {
    const { seen, origin } = await forum(lockedBeta());
    const results = await smoke(target(origin, { ...BETA, depth }));
    assert.deepEqual(results.filter(({ ok }) => !ok), [], depth);
    assert.ok(seen.length <= most, `${depth}: ${seen.length} requests`);
    const looked = results.filter(({ skipped }) => !skipped).map(({ name }) => name);
    assert.deepEqual(looked, ["version", "site lock", ...(depth === "full" ? ["stylesheets", "scripts", "texts"] : []), "maintenance"]);
    assert.ok(results.find(({ name }) => name === "feed")?.skipped);
  }
});

test("a lock on the live site is a failure", async () => {
  const results = await failures(lockedBeta());
  for (const name of ["version", "home page", "feed", "maintenance"]) assert.ok(results.includes(name), name);
});

test("one real answer behind the lock fails the release, and so does a lock that can't be checked", async () => {
  for (const path of ["/", "/signin", "/feed.xml", "/sitemap.xml", "/api/posts", "/api/session", "/api/setup/status"]) {
    const answer = healthy[path] ?? sitemap("/");
    assert.ok((await failures(lockedBeta({ [path]: answer }), BETA)).includes("site lock"), path);
  }
  assert.ok((await failures(lockedBeta({ "/mcp": json({ ok: true }) }), BETA)).includes("site lock"));
  const unsure = json({ error: "can't check", code: "site_lock_unavailable" }, 503);
  assert.ok((await failures(lockedBeta({ "/api/posts": unsure }), BETA)).includes("site lock"));
  assert.ok((await failures(lockedBeta({ "/api/version": unsure }), BETA)).includes("version"));
  assert.ok((await failures(lockedBeta({ "/api/version": healthy["/api/version"] }), BETA)).includes("home page"), "locked pages, open API");
  assert.ok((await failures({ "/": lockPage() }, BETA)).includes("home page"));
});

test("behind a lock, a file the home page names but this build lacks is still asked for", () => {
  const page = edgeFilesPage('<link rel="stylesheet" href="/gone.css?v=1"><link rel="stylesheet" href="/emoji.css"><script type="module" src="/js/gone.js"></script>');
  assert.match(page, /\/gone\.css/);
  assert.match(page, /\/js\/gone\.js/);
  assert.doesNotMatch(page, /emoji/, "the Worker writes that one, so it is behind the lock");
});

test("a locked beta still has to be this build, with its files", async () => {
  assert.deepEqual(await failures(lockedBeta({}, "6.0"), { ...BETA, depth: "light" }), ["version"], "no stamp");
  const old = await smoke(target((await forum(lockedBeta({}, "6.0@db230a1"))).origin, { ...BETA, depth: "light" }));
  assert.deepEqual(old.filter(({ ok }) => !ok).map(({ name, otherBuild }) => [name, otherBuild]), [["version", true]]);
  assert.deepEqual(await failures(lockedBeta({ "/js/app.js": lockPage() }), BETA), ["scripts"]);
  assert.deepEqual(await failures(lockedBeta({ "/styles.css": boom }), BETA), ["stylesheets"]);
  assert.deepEqual(await failures(lockedBeta({ "/": maintenance }), { ...BETA, depth: "light" }), ["version", "site lock", "maintenance"]);
});

test("bots being out of allowance for the day is not a broken build, a 503 of another kind is", async () => {
  const body = "crawlers and bots have used up their share of today's free allowance here. members are fine; please come back after 00:00 UTC.\n";
  const spent = { status: 503, type: "text/plain; charset=utf-8", body };
  assert.deepEqual(await failures({ "/feed.xml": spent, "/robots.txt": spent }), []);
  assert.deepEqual(await failures({ "/feed.xml": { ...spent, body: "down\n" } }), ["rss"]);
});

// One broken read at a time. Every one fails its own check whatever the way
// it breaks: a 500, an error or a page with a 200, an empty body.
const READS = {
  "/": "home page", "/api/posts": "feed", "/api/posts/7": "thread view", "/api/posts/7/replies": "thread replies", "/posts/7": "thread page",
  "/api/users/Ann_1": "profile", "/api/search": "search", "/c/general": "board", "/feed.xml": "rss", "/robots.txt": "robots.txt", "/signin": "sign-in page",
  "/api/session": "bad sign-in", "/api/auth/login": "bad sign-in", "/styles.css": "stylesheets", "/emoji.css": "stylesheets",
  "/js/app.js": "scripts", "/js/theme-preload.js": "scripts", [MODULE]: "scripts", "/locales/en.json": "texts",
  "/api/setup/status": "secrets", "/api/release-smoke-no-such-endpoint": "unknown endpoint",
};
const BREAKS = {
  "a 500": boom, "an error with a 200": json({ error: SECRET_TEXT }), "an empty body": { type: "text/html", body: "" },
  "another page": { type: "text/html", body: "<!doctype html><html><title>hi</title><body>nope</body></html>" }, "a redirect": { status: 302, headers: { Location: "https://elsewhere.example/" } },
};
for (const [path, check] of Object.entries(READS)) {
  test(`${path} broken fails "${check}"`, async () => {
    for (const [name, answer] of Object.entries(BREAKS)) assert.ok((await failures({ [path]: answer })).includes(check), name);
  });
}

test("answers that look right but aren't", async () => {
  const cases = [
    [{ "/api/posts/7": json({ ...post(7), replies: [] }) }, "thread view"],
    [{ "/api/posts/7": json({ ...post(9), replies: REPLIES }) }, "thread view"],
    [{ "/api/posts/7": json({ ...post(7), replies: [{ id: 8 }] }) }, "thread view"],
    [{ "/posts/7": page("/posts/70") }, "thread page"],
    [{ "/api/users/Ann_1": json({ id: 2, username: "Bob" }) }, "profile"],
    [{ "/api/search": json({ users: [], posts: [] }) }, "search"],
    [{ "/js/app.js": { type: "text/javascript", body: "import {" } }, "scripts"],
    [{ "/api/auth/login": json({ user: { id: 1 } }) }, "bad sign-in"],
    [{ "/api/session": json({ user: { id: 1 }, csrfToken: "token-1" }) }, "bad sign-in"],
    [{ "/": { type: "text/html", body: page().body?.replace(/<main[\s\S]*<\/main>/, "") ?? "" } }, "home page"],
    [{ "/": { type: "text/html", body: page().body?.slice(0, -40) ?? "" } }, "home page"],
  ];
  for (const [overrides, check] of cases) assert.deepEqual(await failures(overrides), [check], check);
});

// Beta, 2026-12-29 22:36: two files new in this build came back as the forum's
// home page from a location that still had the old version, and the release was
// stopped for "the wrong content type".
test("a new file answered with the forum's own page is another build answering, a broken one isn't", async () => {
  const broken = { type: "text/javascript", body: "import {" };
  const cases = [
    ["scripts", { "/js/app.js": page("/js/app.js") }, true],
    ["scripts", { "/js/app.js": { type: "text/html", body: SHELL } }, true],
    ["stylesheets", { "/styles.css": { type: "text/html", body: SHELL } }, true],
    ["scripts", { "/js/app.js": { type: "text/html", body: "<!doctype html><title>hi</title>" } }, undefined],
    ["scripts", { "/js/app.js": boom }, undefined],
    ["scripts", { "/js/app.js": page("/js/app.js"), "/js/theme-preload.js": broken }, undefined],
  ];
  for (const [name, overrides, otherBuild] of cases) {
    const results = await smoke(target((await forum(overrides)).origin));
    const result = results.find((one) => one.name === name);
    assert.deepEqual([result?.ok, result?.otherBuild], [false, otherBuild], JSON.stringify(Object.keys(overrides)));
  }
});

test("an app without a smoke test, and a site that isn't there, both fail", async () => {
  const accounts = await smoke(target("http://127.0.0.1:9", { app: "accounts", depth: "light" }));
  assert.deepEqual(failed(accounts), ["version", "sign-in page", "session lookup"]);
  assert.deepEqual(failed(await smoke(target("not an address"))), ["smoke"]);
  assert.ok(failed(await smoke(target("http://127.0.0.1:9"))).includes("way in (Anubis)"));
});

test("a broken connection is tried once more; a 5xx is not", async () => {
  let drops = 0;
  const flaky = await forum({ "/api/version": () => (++drops === 1 ? { drop: true } : healthy["/api/version"]) });
  assert.deepEqual(failed(await smoke(target(flaky.origin, { depth: "light" }))), []);
  const down = await forum({ "/api/posts/7": boom });
  await smoke(target(down.origin, { depth: "light" }));
  assert.equal(down.seen.filter((request) => request.url === "/api/posts/7").length, 1);
});

test("files named only in a comment aren't part of the page", () => {
  const css = (name) => `<link rel="stylesheet" href="/${name}.css">`;
  assert.deepEqual(pageAssets(`${css("a")}<!-- ${css("b")} -->${css("c")}<!--${css("d")}`).styles, ["/a.css", "/c.css"]);
});
