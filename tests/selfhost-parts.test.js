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
// The parts a self-hosted forum is made of (deploy/host/), one by one.
// tests/selfhost-run.test.js runs them together as the real thing.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { RATE_LIMIT_BINDINGS } from "../api/core/config.js";
import { makeAssets, servedDirectly } from "../deploy/host/assets.js";
import { MemoryCache } from "../deploy/host/cache.js";
import { loadConfig, parseEnvFile, parseTrustProxy } from "../deploy/host/config.js";
import { addressKey, capBody, makeGuard, readFloodSettings } from "../deploy/host/guard.js";
import { clientAddress, proxyCheck, toRequest } from "../deploy/host/http.js";
import { makeLimiter, readLimitRules, requireLimiters } from "../deploy/host/limiter.js";
import { applyMigrations, pendingMigrations } from "../deploy/host/migrate.js";
import { SqliteD1 } from "../deploy/host/sqlite-d1.js";

const ROOT = join(import.meta.dirname, "..");

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "selfhost-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function database(t, path = ":memory:") {
  const db = new SqliteD1(path);
  t.after(() => db.close());
  return db;
}

// ---- settings ------------------------------------------------------------------

test("env files: comments, quotes and odd lines", () => {
  const text = "# hi\nSITE_ORIGIN = https://a.example/?x=1\nNAME=\"my forum\"\nlower=no\n=nothing\nNOVALUE\nEMPTY=\nHALF=\"open\n";
  assert.deepEqual(parseEnvFile(text), { SITE_ORIGIN: "https://a.example/?x=1", NAME: "my forum", EMPTY: "", HALF: "\"open" });
});

test("secrets.env beats forum.env, and the environment only changes settings that exist", (t) => {
  const dir = folder(t);
  writeFileSync(join(dir, "forum.env"), "PORT=9000\nCAPTCHA=off\nSHARED=forum\n");
  writeFileSync(join(dir, "secrets.env"), "SHARED=secret\n");
  const config = loadConfig("/app", { FORUM_DATA: dir, CAPTCHA: "anubis", HOME: "/root", FORUM_VAR_EXTRA: "yes" });
  assert.equal(config.port, 9000);
  assert.equal(config.host, "127.0.0.1");
  const { CAPTCHA, SHARED, EXTRA, HOME, EMOJI_SET } = config.vars;
  assert.deepEqual({ CAPTCHA, SHARED, EXTRA, HOME, EMOJI_SET }, { CAPTCHA: "anubis", SHARED: "secret", EXTRA: "yes", HOME: undefined, EMOJI_SET: "twemoji" });
});

test("TRUST_PROXY that makes no sense means loopback, never everybody", () => {
  for (const raw of ["10.0.0.0/33", "fd00::/129", "not-an-ip", "10.0.0.1/8/1", "10.0.0.1,nope", "*", "", undefined]) {
    assert.equal(parseTrustProxy(raw), "loopback", String(raw));
  }
  assert.equal(parseTrustProxy("all"), "all");
  assert.deepEqual(parseTrustProxy(" 172.31.240.2, fd00::/8 "), ["172.31.240.2", "fd00::/8"]);
});

// ---- the database --------------------------------------------------------------

test("the database answers like D1", async (t) => {
  const db = database(t);
  await db.exec("CREATE TABLE a (id INTEGER PRIMARY KEY, x, y); CREATE TABLE log (n); CREATE TRIGGER t AFTER INSERT ON a BEGIN INSERT INTO log VALUES (new.id); END");
  const added = await db.prepare("INSERT INTO a (x, y) VALUES (?2, ?1) RETURNING id").bind(true, new Uint8Array([1, 2]).buffer).run();
  assert.deepEqual(added.results, [{ id: 1 }]);
  assert.equal(added.meta.changes, 2, "the trigger's row counts too");
  assert.equal(added.meta.last_row_id, 1);
  const { x, y } = await db.prepare("SELECT x, y FROM a").first();
  assert.deepEqual([[...x], y], [[1, 2], 1]);
  assert.equal(await db.prepare("SELECT y FROM a").first("y"), 1);
  assert.equal(await db.prepare("SELECT y FROM a WHERE id = 9").first("y"), null);
  await assert.rejects(db.prepare("SELECT y FROM a").first("nope"), /D1_COLUMN_NOTFOUND/);
  assert.throws(() => db.prepare("SELECT ?").bind(undefined), /D1_TYPE_ERROR/);
  assert.deepEqual(await db.prepare("SELECT 1 AS n, 2 AS n").raw({ columnNames: true }), [["n", "n"], [1, 2]]);
  assert.deepEqual((await db.prepare("SELECT 1 AS n").all()).results, [{ n: 1 }], "raw() doesn't change later reads");
});

test("a batch is all or nothing", async (t) => {
  const db = database(t);
  await db.exec("CREATE TABLE a (id INTEGER PRIMARY KEY)");
  const insert = (id) => db.prepare("INSERT INTO a VALUES (?)").bind(id);
  await assert.rejects(db.batch([insert(1), insert(1)]), /UNIQUE/);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM a").first("n"), 0);
  assert.equal((await db.batch([insert(1), insert(2)])).length, 2);
});

for (const name of ["migrations", "migrations-search"]) {
  test(`every file in ${name}/ applies once, by name`, (t) => {
    const db = database(t, join(folder(t), "db.sqlite"));
    const dir = join(ROOT, name);
    const files = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();
    assert.deepEqual(applyMigrations(db, dir), { applied: files, total: files.length });
    assert.deepEqual(applyMigrations(db, dir), { applied: [], total: files.length });
    assert.deepEqual(db.sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  });
}

test("a migration that breaks is undone and stops the run", (t) => {
  const dir = folder(t);
  writeFileSync(join(dir, "0001_a.sql"), "CREATE TABLE a (n);");
  writeFileSync(join(dir, "0002_b.sql"), "CREATE TABLE b (n); INSERT INTO a VALUES (1); INSERT INTO nope VALUES (1);");
  writeFileSync(join(dir, "0003_c.sql"), "CREATE TABLE c (n);");
  const db = database(t);
  assert.throws(() => applyMigrations(db, dir), /migration 0002_b\.sql failed: .*nope/);
  assert.deepEqual(pendingMigrations(db, dir), ["0002_b.sql", "0003_c.sql"]);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM a").get().n, 0);
  writeFileSync(join(dir, "0002_b.sql"), "CREATE TABLE b (n);");
  assert.deepEqual(applyMigrations(db, dir).applied, ["0002_b.sql", "0003_c.sql"]);
});

// ---- files ---------------------------------------------------------------------

function site(t) {
  const dir = folder(t);
  const root = join(dir, "public");
  for (const name of ["docs", "js"]) mkdirSync(join(root, name), { recursive: true });
  const files = {
    "../secret.txt": "TOP-SECRET", "index.html": "SHELL", "about.html": "ABOUT", "docs/index.html": "DOCS", "js/app.js": "APP",
    _headers: "# rules\n/early\n  X-Early: no\n/*\n  X-Test: yes\n  # note\n/js/*\n  X-Only-Js: no\n",
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  const assets = makeAssets(root);
  return (path, init) => assets.fetch(new Request("http://forum.test" + path, init));
}

test("files are found the way Cloudflare finds them", async (t) => {
  const get = site(t);
  const script = await get("/js/app.js");
  assert.deepEqual(["Content-Type", "Content-Length", "X-Test", "X-Early", "X-Only-Js"].map((name) => script.headers.get(name)),
    ["text/javascript; charset=utf-8", "3", "yes", null, null]);
  const pages = { "/": "SHELL", "/about": "ABOUT", "/docs": "DOCS", "/docs/": "DOCS", "/post/12/hello": "SHELL" };
  for (const [path, text] of Object.entries(pages)) assert.equal(await (await get(path)).text(), text, path);
  for (const path of ["/js/missing.js", "/nothing.png", "/" + "x".repeat(300) + ".js"]) assert.equal((await get(path)).status, 404, path);
});

test("nothing outside public/, nor _headers, is ever served", async (t) => {
  const get = site(t);
  const paths = [
    "/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/js/..%2f..%2fsecret.txt", "/..%5csecret.txt", "/%252e%252e%252fsecret.txt",
    "/secret.txt%00.js", "/js/app.js%00", "/%zz", "/_headers", "/%5Fheaders", "/js/..%2f_headers",
  ];
  for (const path of paths) assert.doesNotMatch(await (await get(path)).text(), /TOP-SECRET|APP|X-Test/, path);
});

test("an unchanged file costs a 304, and HEAD has no body", async (t) => {
  const get = site(t);
  const etag = (await get("/about")).headers.get("ETag");
  const same = await get("/about", { headers: { "If-None-Match": etag } });
  assert.deepEqual([same.status, await same.text()], [304, ""]);
  assert.equal((await get("/about", { headers: { "If-None-Match": '"old"' } })).status, 200);
  const head = await get("/about", { method: "HEAD" });
  assert.deepEqual([head.headers.get("Content-Length"), await head.text()], ["5", ""]);
});

test("the same paths skip the forum as on Cloudflare", () => {
  const toml = readFileSync(join(ROOT, "wrangler.toml"), "utf8");
  const [, list] = /^run_worker_first\s*=\s*\[([^\]]*)\]/m.exec(toml);
  const skipped = [...list.matchAll(/"!([^"]+)"/g)].map(([, pattern]) => pattern);
  assert.ok(skipped.length > 5);
  for (const pattern of skipped) assert.ok(servedDirectly(pattern.replaceAll("*", "x")), pattern);
  for (const path of ["/", "/api/version", "/admin", "/about", "/x/sw.js", "/x/js/app.js"]) assert.ok(!servedDirectly(path), path);
});

// ---- the cache -----------------------------------------------------------------

const PAGE = "http://forum.test/a";
const reply = (body, control = "public, max-age=60", extra = {}) => new Response(body, { headers: { "Cache-Control": control, ...extra } });

test("the cache keeps a page as long as it says, by address", async () => {
  let now = 0;
  const cache = new MemoryCache({ now: () => now });
  await cache.put(PAGE + "#top", reply("hello", "public, max-age=10, s-maxage=100", { "Content-Type": "text/x-test" }));
  for (let round = 0; round < 2; round += 1) {
    const hit = await cache.match(new Request(PAGE));
    assert.deepEqual([hit.headers.get("Content-Type"), await hit.text()], ["text/x-test", "hello"]);
  }
  assert.equal(await cache.match(new Request(PAGE, { method: "HEAD" })), undefined);
  now = 100_000;
  assert.equal(await cache.match(PAGE), undefined);
  await cache.put(PAGE, reply("again"));
  assert.deepEqual([await cache.delete(PAGE), await cache.delete(PAGE)], [true, false]);
});

test("private answers never get into the cache", async () => {
  const cache = new MemoryCache();
  const never = [
    reply("x", "no-store"), reply("x", "private, max-age=60"), reply("x", "public, max-age=0"), reply("x", "public, max-age=60", { "Set-Cookie": "a=1" }), new Response("x"),
  ];
  for (const response of never) {
    await cache.put(PAGE, response);
    assert.equal(await cache.match(PAGE), undefined);
  }
  await assert.rejects(cache.put(new Request(PAGE, { method: "POST" }), reply("x")), TypeError);
  await assert.rejects(cache.put(PAGE, reply("x", "max-age=9", { Vary: "*" })), TypeError);
});

test("a full cache drops what was unused the longest", async () => {
  const cache = new MemoryCache({ maxBytes: 10, maxEntryBytes: 6 });
  await cache.put(PAGE + 1, reply("aaaa"));
  await cache.put(PAGE + 2, reply("bbbb"));
  await cache.match(PAGE + 1);
  await cache.put(PAGE + 3, reply("cccc"));
  await cache.put(PAGE + 4, reply("too big"));
  const kept = await Promise.all([1, 2, 3, 4].map(async (n) => Boolean(await cache.match(PAGE + n))));
  assert.deepEqual(kept, [true, false, true, false]);
});

// ---- limits --------------------------------------------------------------------

test("wrangler.toml has a limit for every binding, and a missing one is fatal", () => {
  const rules = readLimitRules(readFileSync(join(ROOT, "wrangler.toml"), "utf8"));
  requireLimiters(rules, Object.values(RATE_LIMIT_BINDINGS));
  rules.delete("TOTP_RATE_LIMITER");
  assert.throws(() => requireLimiters(rules, Object.values(RATE_LIMIT_BINDINGS)), /TOTP_RATE_LIMITER/);
  const other = readLimitRules('[[ratelimits]]\nname = "A"\nsimple = { x = 1 }\nlimit = 2\nperiod = 60\n[env.beta]\n[[ratelimits]]\nname = "B"\nlimit = 1\nperiod = 10\n');
  assert.deepEqual([...other], [["A", { limit: 2, period: 60 }]]);
});

test("a limiter lets exactly its number through per window", async () => {
  let now = 0;
  const limiter = makeLimiter({ limit: 3, period: 60 }, () => now);
  const knock = async (times) => (await Promise.all(Array.from({ length: times }, () => limiter.limit({ key: "a" })))).filter(({ success }) => success).length;
  assert.equal(await knock(5), 3);
  now = 59_999;
  assert.equal(await knock(1), 0);
  now = 60_000;
  assert.equal(await knock(4), 3);
  limiter.sweep();
  assert.equal(limiter.size(), 1);
  now = 120_000;
  limiter.sweep();
  assert.equal(limiter.size(), 0);
});

test("an address spends its burst, earns it back, and may only have so many open", () => {
  let now = 0;
  const guard = makeGuard({ perMinute: 60, burst: 3, concurrent: 2 }, () => now);
  const [first, second] = [guard.take("203.0.113.1"), guard.take("203.0.113.1")];
  assert.ok(first.ok && second.ok);
  assert.deepEqual(guard.take("203.0.113.1"), { ok: false, retryAfter: 1 });
  assert.ok(guard.take("203.0.113.2").ok, "somebody else has their own");
  first.release();
  first.release();
  const third = guard.take("203.0.113.1");
  assert.ok(third.ok);
  assert.equal(guard.take("203.0.113.1").ok, false, "releasing twice frees one place");
  second.release();
  third.release();
  assert.deepEqual(guard.take("203.0.113.1"), { ok: false, retryAfter: 1 }, "the burst is spent");
  now = 1000;
  assert.ok(guard.take("203.0.113.1").ok);
});

test("one IPv6 customer is one address, and silly settings keep the defaults", () => {
  assert.equal(addressKey("2001:db8:1:2::1"), addressKey("2001:db8:1:2:ffff::9"));
  assert.notEqual(addressKey("2001:db8:1:2::1"), addressKey("2001:db8:1:3::1"));
  assert.equal(addressKey("::ffff:192.0.2.1"), "192.0.2.1");
  assert.deepEqual(readFloodSettings({ FLOOD_PER_MINUTE: "lots", FLOOD_BURST: "0", FLOOD_CONCURRENT: "0" }), { perMinute: 300, burst: 1, concurrent: 0 });
});

test("a flood of addresses can't fill the memory", async () => {
  const guard = makeGuard({ perMinute: 300, burst: 300, concurrent: 50 }, () => 0, 1000);
  const limiter = makeLimiter({ limit: 5, period: 60 }, () => 0, 1000);
  const busy = guard.take("198.51.100.1");
  for (let i = 0; i < 20_000; i += 1) {
    const address = `10.0.${i >> 8}.${i & 255}`;
    guard.take(address).release();
    await limiter.limit({ key: address });
  }
  assert.deepEqual([busy.ok, guard.size(), limiter.size()], [true, 1000, 1000]);
});

test("a body over the limit is cut off", async () => {
  const read = (size, maximum) => new Response(capBody(new Response(new Uint8Array(size)).body, maximum)).arrayBuffer();
  await assert.rejects(read(11, 10));
  assert.equal((await read(10, 10)).byteLength, 10);
});

// ---- requests ------------------------------------------------------------------

const incoming = (remoteAddress, headers = {}, url = "/api/x") => ({ socket: { remoteAddress }, headers: { host: "forum.test", ...headers }, method: "GET", url });

test("headers that lie about the address are ignored", () => {
  const lies = {
    "cf-connecting-ip": "6.6.6.6", "cf-ipcountry": "CA", "x-real-ip": "6.6.6.6", "true-client-ip": "6.6.6.6", forwarded: "for=6.6.6.6",
    "x-forwarded-for": "6.6.6.6", "x-forwarded-proto": "https",
  };
  const local = proxyCheck("loopback");
  const request = toRequest(incoming("198.51.100.7", lies), local);
  assert.deepEqual([request.url, request.headers.get("CF-Connecting-IP")], ["http://forum.test/api/x", "198.51.100.7"]);
  for (const name of ["cf-ipcountry", "x-real-ip", "true-client-ip", "forwarded", "x-forwarded-for"]) assert.equal(request.headers.get(name), null, name);
  const viaCaddy = { ...lies, "x-forwarded-for": "6.6.6.6, 198.51.100.8" };
  for (const caddy of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
    assert.equal(clientAddress(incoming(caddy, viaCaddy), local), "198.51.100.8", caddy);
    assert.equal(toRequest(incoming(caddy, viaCaddy), local).url, "https://forum.test/api/x");
  }
});

test("a proxy on another machine is believed only from its own address", () => {
  const headers = { "x-forwarded-for": "6.6.6.6, 198.51.100.9" };
  const from = (address, trust) => clientAddress(incoming(address, headers), proxyCheck(parseTrustProxy(trust)));
  assert.equal(from("172.31.240.2", "172.31.240.2"), "198.51.100.9");
  assert.equal(from("::ffff:172.31.240.2", "172.31.240.2"), "198.51.100.9");
  assert.equal(from("172.31.240.3", "172.31.240.2"), "172.31.240.3");
  assert.equal(from("127.0.0.1", "172.31.240.2"), "127.0.0.1");
  assert.equal(from("10.9.0.77", "10.9.0.0/24, fd00::/8"), "198.51.100.9");
  assert.equal(from("10.9.1.77", "10.9.0.0/24, fd00::/8"), "10.9.1.77");
  assert.equal(from("fd00::5", "10.9.0.0/24, fd00::/8"), "198.51.100.9");
  assert.equal(from("127.0.0.1", "none"), "127.0.0.1");
  assert.equal(from("203.0.113.5", "all"), "198.51.100.9");
});

test("a path can't change which site was asked", () => {
  const urlFor = (path) => toRequest(incoming("198.51.100.7", {}, path), proxyCheck("none")).url;
  assert.equal(urlFor("//elsewhere.example/x"), "http://forum.test//elsewhere.example/x");
  assert.equal(urlFor("http://elsewhere.example/x"), "http://forum.test/");
  assert.throws(() => toRequest(incoming("198.51.100.7", { host: "not a host" }), proxyCheck("none")), TypeError);
});
