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

// Flood protection for the self-hosted forum (deploy/host/): route limiters,
// the per-address budget, forged address headers and the IP ban behind them.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import { RATE_LIMIT_BINDINGS } from "../constants.ts";
import { makeLimiter, readLimitRules, requireLimiters } from "../deploy/host/limiter.ts";
import { addressKey, capBody, makeGuard, readFloodSettings } from "../deploy/host/guard.ts";
import { parseTrustProxy } from "../deploy/host/config.ts";

register("../deploy/host/loader-hooks.ts", import.meta.url);
const { clientAddress, startForum, toRequest } = await import("../deploy/host/server.ts");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function fakeIncoming(peer: string, headers: Record<string, string>): IncomingMessage {
  return { socket: { remoteAddress: peer }, headers, method: "GET", url: "/api/x" } as unknown as IncomingMessage;
}

test("every rate limit binding has a limiter, and a missing one is fatal", () => {
  const rules = readLimitRules(readFileSync(join(ROOT, "wrangler.toml"), "utf8"));
  requireLimiters(rules, Object.values(RATE_LIMIT_BINDINGS));
  rules.delete("TOTP_RATE_LIMITER");
  assert.throws(() => requireLimiters(rules, Object.values(RATE_LIMIT_BINDINGS)), /TOTP_RATE_LIMITER/);
});

test("a route limiter allows exactly its limit per window", async () => {
  let at = 0;
  const limiter = makeLimiter({ limit: 3, period: 60 }, () => at);
  const hits = async (count: number) => {
    const out: boolean[] = [];
    for (let i = 0; i < count; i += 1) out.push((await limiter.limit({ key: "a" })).success);
    return out;
  };
  assert.deepEqual(await hits(5), [true, true, true, false, false]);
  at = 59_999;
  assert.deepEqual(await hits(1), [false]);
  at = 60_000;
  assert.deepEqual(await hits(4), [true, true, true, false]);
});

test("the address budget spends the burst, refills, and caps requests in flight", () => {
  let at = 0;
  const guard = makeGuard({ perMinute: 60, burst: 3, concurrent: 2 }, () => at);
  const first = guard.take("203.0.113.1");
  const second = guard.take("203.0.113.1");
  assert.ok(first.ok && second.ok);
  assert.equal(guard.take("203.0.113.1").ok, false, "third in flight");
  assert.ok(guard.take("203.0.113.2").ok, "another address has its own");
  first.release();
  first.release();
  second.release();
  const third = guard.take("203.0.113.1");
  assert.ok(third.ok);
  third.release();
  assert.deepEqual(guard.take("203.0.113.1"), { ok: false, retryAfter: 1 });
  at = 1_000;
  assert.ok(guard.take("203.0.113.1").ok);
});

test("IPv6 addresses in one /64 share a budget, and bad settings keep the defaults", () => {
  assert.equal(addressKey("2001:db8:1:2::1"), addressKey("2001:db8:1:2:ffff::9"));
  assert.notEqual(addressKey("2001:db8:1:2::1"), addressKey("2001:db8:1:3::1"));
  assert.equal(addressKey("::ffff:192.0.2.1"), "192.0.2.1");
  assert.deepEqual(readFloodSettings({ FLOOD_PER_MINUTE: "lots", FLOOD_CONCURRENT: "0" }), { perMinute: 300, burst: 300, concurrent: 0 });
});

test("memory stays bounded under 100k distinct addresses", async () => {
  const guard = makeGuard({ perMinute: 300, burst: 300, concurrent: 50 }, () => 0, 1_000);
  const limiter = makeLimiter({ limit: 5, period: 60 }, () => 0, 1_000);
  const busy = guard.take("198.51.100.1");
  for (let i = 0; i < 100_000; i += 1) {
    const address = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
    const admission = guard.take(address);
    if (admission.ok) admission.release();
    await limiter.limit({ key: address });
  }
  assert.equal(guard.size(), 1_000);
  assert.equal(limiter.size(), 1_000);
  assert.ok(busy.ok);
});

test("forged address headers are ignored", () => {
  const forged = {
    host: "localhost", "cf-connecting-ip": "6.6.6.6", "x-real-ip": "6.6.6.6", "true-client-ip": "6.6.6.6",
    forwarded: "for=6.6.6.6", "x-forwarded-for": "6.6.6.6",
  };
  assert.equal(clientAddress(fakeIncoming("198.51.100.7", forged), "loopback"), "198.51.100.7");
  const viaCaddy = { ...forged, "x-forwarded-for": "6.6.6.6, 198.51.100.8" };
  assert.equal(clientAddress(fakeIncoming("127.0.0.1", viaCaddy), "loopback"), "198.51.100.8");
  const config = { trustProxy: "loopback", port: 80 } as Parameters<typeof toRequest>[1];
  const request = toRequest(fakeIncoming("198.51.100.7", forged), config);
  assert.equal(request.headers.get("CF-Connecting-IP"), "198.51.100.7");
  for (const name of ["x-real-ip", "true-client-ip", "forwarded", "x-forwarded-for"]) assert.equal(request.headers.get(name), null, name);
});

test("a container proxy is believed only from its own address", () => {
  const trust = parseTrustProxy("172.31.240.2");
  const viaCaddy = { host: "localhost", "x-forwarded-for": "6.6.6.6, 198.51.100.9", "x-forwarded-proto": "https" };
  assert.equal(clientAddress(fakeIncoming("172.31.240.2", viaCaddy), trust), "198.51.100.9");
  assert.equal(clientAddress(fakeIncoming("::ffff:172.31.240.2", viaCaddy), trust), "198.51.100.9");
  // Another container on the same network, or loopback, is not the proxy.
  assert.equal(clientAddress(fakeIncoming("172.31.240.3", viaCaddy), trust), "172.31.240.3");
  assert.equal(clientAddress(fakeIncoming("127.0.0.1", viaCaddy), trust), "127.0.0.1");
  const config = { trustProxy: trust, port: 80 } as Parameters<typeof toRequest>[1];
  assert.equal(toRequest(fakeIncoming("172.31.240.2", viaCaddy), config).url, "https://localhost/api/x");
  assert.equal(toRequest(fakeIncoming("172.31.240.3", viaCaddy), config).url, "http://localhost/api/x");
  const subnet = parseTrustProxy("10.9.0.0/24, fd00::/8");
  assert.equal(clientAddress(fakeIncoming("10.9.0.77", viaCaddy), subnet), "198.51.100.9");
  assert.equal(clientAddress(fakeIncoming("10.9.1.77", viaCaddy), subnet), "10.9.1.77");
  assert.equal(clientAddress(fakeIncoming("fd00::5", viaCaddy), subnet), "198.51.100.9");
});

test("an unreadable TRUST_PROXY falls back to loopback, never to everybody", () => {
  for (const raw of ["10.0.0.0/33", "not-an-ip", "10.0.0.1/8/1", "*", "", undefined]) {
    assert.equal(parseTrustProxy(raw), "loopback", String(raw));
  }
  assert.equal(parseTrustProxy("all"), "all");
  assert.equal(parseTrustProxy("none"), "none");
  assert.deepEqual(parseTrustProxy(" 172.31.240.2 "), ["172.31.240.2"]);
});

test("a body over the limit is cut off", async () => {
  const body = () => new Response(new Uint8Array(11)).body as ReadableStream<Uint8Array>;
  await assert.rejects(new Response(capBody(body(), 10)).arrayBuffer());
  assert.equal((await new Response(capBody(body(), 11)).arrayBuffer()).byteLength, 11);
});

const data = mkdtempSync(join(tmpdir(), "forum-abuse-"));
writeFileSync(join(data, "secrets.env"), `PASSWORD_PEPPER=${"ab".repeat(32)}\nSETUP_SECRET=${"setup key made up for these tests only"}\n`);
writeFileSync(join(data, "forum.env"), "CAPTCHA=off\nFLOOD_BURST=40\nFLOOD_PER_MINUTE=1\n");
process.env.FORUM_DATA = data;
process.env.PORT = "0";
const forum = await startForum(ROOT);
after(async () => {
  await forum.close();
  rmSync(data, { recursive: true, force: true });
});

interface Visitor { cookie: string; csrf: string; readonly ip: string }

async function call(visitor: Visitor, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const response = await fetch(forum.url + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-Forwarded-For": visitor.ip, Origin: forum.url, "Content-Type": "application/json",
      Cookie: visitor.cookie, "X-CSRF-Token": visitor.csrf, ...extra,
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const reply: { csrfToken?: string; error?: string; user?: { id: number } | null } = await response.json();
  const cookie = response.headers.getSetCookie()[0];
  if (cookie) visitor.cookie = cookie.split(";")[0] ?? "";
  if (reply.csrfToken) visitor.csrf = reply.csrfToken;
  return { status: response.status, reply, retryAfter: response.headers.get("Retry-After") };
}

async function arrive(ip: string): Promise<Visitor> {
  const visitor = { cookie: "", csrf: "", ip };
  await call(visitor, "/api/session");
  return visitor;
}

const account = (username: string) => ({
  username, password: "a-long-test-password", age: { birthYear: 1990, birthMonth: 1 }, consent: { country: "CA", agree: true },
});

test("an IP ban holds, whatever headers the banned visitor sends", async () => {
  const owner = await arrive("192.0.2.10");
  const setup = await call(owner, "/api/setup", { ...account("ownerperson"), setupKey: "setup key made up for these tests only" });
  assert.equal(setup.status, 201, setup.reply.error);
  const troll = await arrive("192.0.2.66");
  const joined = await call(troll, "/api/auth/register", account("trollperson"));
  assert.equal(joined.status, 201, joined.reply.error);
  await call(troll, "/api/session");
  const ban = await call(owner, `/api/admin/users/${joined.reply.user?.id}/bans`, { reason: "flooding", ipBan: true });
  assert.ok(ban.status < 300, ban.reply.error);

  const again = await arrive("192.0.2.66");
  const forged = {
    "X-Forwarded-For": "203.0.113.200, 192.0.2.66", "CF-Connecting-IP": "203.0.113.200",
    "X-Real-IP": "203.0.113.200", "True-Client-IP": "203.0.113.200", Forwarded: "for=203.0.113.200",
  };
  for (const extra of [{}, forged]) {
    const refused = await call(again, "/api/auth/register", account("trollagain"), extra);
    assert.equal(refused.status, 403);
    assert.match(refused.reply.error ?? "", /network is banned/);
  }
  const neighbour = await arrive("192.0.2.67");
  assert.equal((await call(neighbour, "/api/auth/register", account("neighbour"))).status, 201);
});

test("one address over its budget gets 429, others and static files don't", async () => {
  const flooder = { cookie: "", csrf: "", ip: "203.0.113.50" };
  const statuses: number[] = [];
  for (let i = 0; i < 40; i += 1) statuses.push((await call(flooder, "/api/version")).status);
  assert.deepEqual([...new Set(statuses)], [200]);
  const over = await call(flooder, "/api/version", undefined, { "CF-Connecting-IP": "203.0.113.51" });
  assert.equal(over.status, 429);
  assert.equal(over.reply.error, "whoa, slow down a little! wait a sec and try again.");
  assert.ok(Number(over.retryAfter) >= 1);
  assert.equal((await call({ cookie: "", csrf: "", ip: "203.0.113.51" }, "/api/version")).status, 200);
  const file = await fetch(forum.url + "/styles.css", { headers: { "X-Forwarded-For": flooder.ip } });
  assert.equal(file.status, 200);
  await file.body?.cancel();
});

test("a declared body over 25MB is refused before it is read", async () => {
  const status = await new Promise<number>((done, fail) => {
    const request = httpRequest(forum.url + "/api/x", { method: "POST", headers: { "Content-Length": "26000000" } }, (response) => {
      response.resume();
      done(response.statusCode ?? 0);
      request.destroy();
    });
    request.on("error", fail);
    request.flushHeaders();
  });
  assert.equal(status, 413);
});
