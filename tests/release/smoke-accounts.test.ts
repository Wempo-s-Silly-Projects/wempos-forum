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

// The Accounts smoke test against a small fake Accounts over real HTTP: the
// healthy one passes, and every way we know a build can be broken fails the
// check that is there for it.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { smokeAccounts } from "../../scripts/release/smoke-accounts.ts";
import type { CheckResult, SmokeTarget } from "../../scripts/release/types.ts";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const MIGRATIONS = ["0001_wa_sessions.sql", "0002_wa_session_ids.sql"];
const LEAK = "zz-what-the-site-said-zz";
const FULL_REQUESTS = 20;
const LIGHT_REQUESTS = 3;

interface Answer { status?: number; type?: string; body?: string; headers?: Record<string, string>; hang?: boolean }
type Route = (request: IncomingMessage) => Answer;
type Overrides = Readonly<Record<string, Answer | Route>>;

const json = (value: unknown, status = 200): Answer => ({ status, type: "application/json; charset=utf-8", body: JSON.stringify(value) });
const boom = json({ error: LEAK }, 500);
const script = (body: string): Answer => ({ type: "text/javascript", body });
const html = (body: string): Answer => ({ type: "text/html; charset=utf-8", body });
const PAGE = `<!doctype html><html><head><title>Accounts</title><link rel="icon" href="/logo.png">
<link rel="stylesheet" href="/a.css"><script type="module" src="/js/accounts.js"></script></head>
<body><img src="/logo.png"><!-- <img src="/old.png"> --><div id="app"></div></body></html>\n`;
const wantsSession: Route = (request) => {
  const known = /wempo_account_session=[A-Za-z0-9_-]{40,50}$/.test(request.headers.cookie ?? "");
  return known ? json({ error: LEAK }, 401) : json({ error: "the smoke test sent no session" }, 400);
};
const wantsOrigin = (status: number): Route => (request) => json({ error: LEAK }, request.headers.origin === `http://${request.headers.host}` ? status : 403);

const healthy: Overrides = {
  "/": html(PAGE), "/a.css": { type: "text/css", body: "a{}" }, "/logo.png": { type: "image/png", body: "png" },
  "/js/accounts.js": script(`import { el } from "./dom.js";\nimport { ok } from "./lib/signout.js";\n// import "./gone.js"\ndocument.title = el(ok);`),
  "/js/dom.js": script("export const el = (x) => x;"),
  "/js/lib/signout.js": script(`import { el } from "../dom.js";\nexport const ok = () => el;`),
  "/robots.txt": { type: "text/plain", body: "User-agent: *\n" },
  "/api/version": json({ version: "1.0.0", commit: "01234567" }),
  "/api/version/schema": json({ migrations: ["0001_initial.sql", ...MIGRATIONS] }),
  "/api/version/relay": json({ relay: "ok" }),
  "/api/me": wantsSession, "/api/sessions": wantsSession, "/api/logout": wantsSession, "/api/password/change": wantsSession,
  "/api/sso/ticket": wantsSession, "/api/sso/redeem": json({ error: LEAK }, 401),
  "/api/login": wantsOrigin(401), "/api/register": wantsOrigin(400),
};

const servers = new Set<ReturnType<typeof createServer>>();
after(() => { for (const server of servers) { server.closeAllConnections(); server.close(); } });

async function accounts(overrides: Overrides = {}) {
  const seen: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    seen.push(request);
    const path = new URL(request.url ?? "/", "http://fake").pathname;
    const route = overrides[path] ?? healthy[path] ?? json({ error: LEAK }, 404);
    const answer = typeof route === "function" ? route(request) : route;
    if (answer.hang) return;
    response.writeHead(answer.status ?? 200, { "Content-Type": answer.type ?? "text/plain", ...answer.headers });
    response.end(answer.body ?? "");
  });
  servers.add(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return { seen, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const target = (origin: string, more: Partial<SmokeTarget> = {}): SmokeTarget =>
  ({ app: "accounts", origin, headers: { "X-Version": "v2" }, commit: COMMIT, migrations: MIGRATIONS, depth: "full", ...more });
const failed = (results: readonly CheckResult[]): string[] => results.filter(({ ok }) => !ok).map(({ name }) => name);

test("a healthy Accounts passes, with few requests that all carry the version header", async () => {
  const site = await accounts();
  const results = await smokeAccounts(target(site.origin));
  assert.deepEqual(failed(results), [], JSON.stringify(results));
  assert.equal(site.seen.length, FULL_REQUESTS);
  assert.ok(site.seen.every((request) => request.headers["x-version"] === "v2"));
  assert.ok(!site.seen.some(({ url }) => url === "/old.png" || url?.includes("gone")), "commented-out files aren't loaded");
});

test("the light run asks little, and says which build answers", async () => {
  const site = await accounts();
  const results = await smokeAccounts(target(site.origin, { depth: "light" }));
  assert.deepEqual(results.map(({ name, ok }) => [name, ok]), [["version", true], ["sign-in page", true], ["session lookup", true]]);
  assert.equal(site.seen.length, LIGHT_REQUESTS);
});

// What is broken, and every check that has to notice.
const BREAKS: ReadonlyArray<readonly [string, Overrides, readonly string[]]> = [
  ["an empty build stamp", { "/api/version": json({ version: "1.0.0", commit: "" }) }, ["version"]],
  ["another build", { "/api/version": json({ version: "1.0.0", commit: "7654321" }) }, ["version"]],
  ["a build without the version route", { "/api/version": json({ error: LEAK }, 404) }, ["version"]],
  ["a missing relay secret", { "/api/version/relay": json({ error: LEAK, code: "relay_token_missing" }, 503) }, ["relay secret"]],
  ["a missing migration", { "/api/version/schema": json({ migrations: [MIGRATIONS[0]] }) }, ["migrations"]],
  ["a database that doesn't answer", { "/api/me": boom, "/api/sessions": boom }, ["session lookup", "account routes"]],
  ["sign-in crashing", { "/api/login": boom }, ["bad sign-in"]],
  ["sign-in letting a stranger in", { "/api/login": json({ user: {} }) }, ["bad sign-in"]],
  ["registration crashing", { "/api/register": boom }, ["bad registration"]],
  ["a lost ticket route", { "/api/sso/ticket": json({ error: LEAK }, 404) }, ["single sign-on"]],
  ["redeeming without the secret", { "/api/sso/redeem": json({ userId: 1 }) }, ["single sign-on"]],
  ["a crash instead of a 404", { "/api/release-smoke-no-such-endpoint": boom }, ["unknown endpoint"]],
  ["a page served as text", { "/": { type: "text/plain", body: PAGE } }, ["sign-in page", "sign-in page from the forum", "stylesheets and images", "scripts"]],
  ["an empty page", { "/": html("") }, ["sign-in page", "sign-in page from the forum", "stylesheets and images", "scripts"]],
  ["half a page", { "/": html(PAGE.slice(0, -10)) }, ["sign-in page", "sign-in page from the forum", "stylesheets and images", "scripts"]],
  ["a closed site", { "/": { ...html(PAGE), status: 503 } }, ["sign-in page", "sign-in page from the forum", "stylesheets and images", "scripts"]],
  ["a missing stylesheet", { "/a.css": html(PAGE) }, ["stylesheets and images"]],
  ["a missing logo", { "/logo.png": { status: 404, body: "" } }, ["stylesheets and images"]],
  ["a syntax error in an imported module", { "/js/dom.js": script("export const = 1") }, ["scripts"]],
  ["an import nobody exports", { "/js/dom.js": script("export const other = 1;") }, ["scripts"]],
  ["a module that isn't there, two imports deep", { "/js/lib/signout.js": script(`export * from "./more.js"; export const ok = 1;`) }, ["scripts"]],
  ["a bare import", { "/js/dom.js": script(`import "lodash"; export const el = 1;`) }, ["scripts"]],
  ["an import from another site", { "/js/dom.js": script(`import "https://example.invalid/x.js"; export const el = 1;`) }, ["scripts"]],
  ["robots.txt gone", { "/robots.txt": html(PAGE) }, ["robots.txt"]],
];

for (const [what, overrides, names] of BREAKS) {
  test(`it catches ${what}, and repeats nothing the site said`, async () => {
    const results = await smokeAccounts(target((await accounts(overrides)).origin));
    assert.deepEqual(failed(results), names, JSON.stringify(results));
    assert.ok(!JSON.stringify(results).includes(LEAK));
  });
}

test("the relay's reason is in the report", async () => {
  const site = await accounts({ "/api/version/relay": json({ error: LEAK, code: "relay_token_refused" }, 503) });
  const relay = (await smokeAccounts(target(site.origin))).find(({ name }) => name === "relay secret");
  assert.equal(relay?.detail, "GET /api/version/relay: 503 relay_token_refused (wanted 200)");
});

test("nothing to compare with, the wrong app, a bad address and a dead site are failures", async () => {
  const site = await accounts();
  assert.deepEqual(failed(await smokeAccounts(target(site.origin, { migrations: [] }))), ["migrations"]);
  for (const wrong of [target(site.origin, { app: "forum" }), target("not an address")]) {
    assert.deepEqual((await smokeAccounts(wrong)).map(({ name, ok }) => [name, ok]), [["smoke", false]]);
  }
  const dead = await smokeAccounts(target("http://127.0.0.1:1"));
  assert.ok(dead.length > 5 && dead.every(({ ok }) => !ok));
});
