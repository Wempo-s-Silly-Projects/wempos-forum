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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ANUBIS_API_CHALLENGE_ERROR, ANUBIS_CHECK_PATH, AnubisRuntime, anubisCheck, anubisEnv, anubisProxy, anubisRequestParts, anubisResponse,
} from "../api/core/anubis.js";
import worker, { AnubisRuntime as ExportedRuntime } from "../worker.js";

// A fake ANUBIS binding: records what it was asked and answers with reply(request).
function fakeAnubis(reply) {
  const asked = [];
  return {
    asked,
    binding: {
      getByName: (name) => ({
        async fetch(request) {
          asked.push({ name, request, body: request.body ? await request.text() : null });
          return reply(request);
        },
      }),
    },
  };
}

const envWith = (anubis, extra = {}) => ({ CAPTCHA: "anubis", ANUBIS: anubis.binding, ...extra });
const page = (path, init = {}) => new Request("https://forum.test" + path, init);

test("a page that passes the check is served, and Anubis gets nginx's forwarding headers", async () => {
  const anubis = fakeAnubis(() => new Response(null, { status: 200 }));
  const request = page("/thread/4?x=1", {
    headers: { "CF-Connecting-IP": "203.0.113.9", "Accept-Encoding": "br", "User-Agent": "Firefox" },
  });
  assert.equal(await anubisCheck(request, envWith(anubis)), null);
  const [{ name, request: asked }] = anubis.asked;
  assert.equal(name, "anubis");
  assert.equal(asked.method, "GET");
  const url = new URL(asked.url);
  assert.equal(url.pathname, ANUBIS_CHECK_PATH);
  assert.equal(url.searchParams.get("anubis-client-address"), "203.0.113.9");
  assert.equal(asked.headers.get("X-Forwarded-Uri"), "/thread/4?x=1");
  assert.equal(asked.headers.get("X-Forwarded-Host"), "forum.test");
  assert.equal(asked.headers.get("X-Forwarded-Proto"), "https");
  assert.equal(asked.headers.get("Accept-Encoding"), "gzip");
  assert.equal(asked.headers.get("User-Agent"), "Firefox");
});

test("a compressed answer is unpacked", async () => {
  const packed = await new Response(new Blob(["hello"]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  const headers = [["Content-Encoding", "gzip"], ["Content-Length", String(packed.byteLength)], ["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"]];
  const answer = anubisResponse({ status: 200, headers, body: new Uint8Array(packed) });
  assert.equal(await answer.text(), "hello");
  assert.deepEqual([answer.headers.get("Content-Encoding"), answer.headers.get("Content-Length")], [null, null]);
  assert.deepEqual(answer.headers.getSetCookie(), ["a=1", "b=2"]);
  assert.equal(anubisResponse({ status: 302, headers: [["Content-Encoding", "gzip"]], body: new Uint8Array() }).body, null);
});

test("a forum that doesn't know its own address never sends a visitor to another site", async () => {
  const goTo = async (location, extra) => {
    const anubis = fakeAnubis(() => new Response(null, { status: 302, headers: { Location: location } }));
    return (await anubisProxy(page("/.within.website/x/pass"), envWith(anubis, extra))).status;
  };
  for (const away of ["https://evil.test/", "//evil.test/x", "http://"]) assert.equal(await goTo(away), 400, away);
  for (const home of ["/thread/4", "https://forum.test/"]) assert.equal(await goTo(home), 302, home);
  assert.equal(await goTo("https://admin.test/", { ADMIN_ORIGIN: "https://admin.test" }), 302);
  assert.equal(await goTo("https://evil.test/", { SITE_ORIGIN: "https://forum.test" }), 302, "Anubis checks it itself then");
});

test("a visitor can't plant an address in the query or in forwarding headers", async () => {
  const anubis = fakeAnubis(() => new Response(null, { status: 200 }));
  const request = page("/?anubis-client-address=1.1.1.1", {
    headers: { "X-Forwarded-For": "6.6.6.6", "X-Real-IP": "6.6.6.6" },
  });
  await anubisCheck(request, envWith(anubis));
  const asked = anubis.asked[0].request;
  assert.equal(asked.headers.get("X-Forwarded-For"), null);
  assert.equal(asked.headers.get("X-Real-IP"), null);
  const [url, pairs] = anubisRequestParts(asked);
  assert.ok(!url.includes("anubis-client-address"));
  const real = pairs.filter(([key]) => key.toLowerCase() === "x-real-ip");
  assert.deepEqual(real, [["X-Real-IP", "192.0.2.1"]]);
});

test("a 401 sends a page to the challenge with a 307 and an /api caller gets a JSON 401", async () => {
  const anubis = fakeAnubis(() => new Response(null, { status: 401 }));
  const redirect = await anubisCheck(page("/thread/4?x=1"), envWith(anubis));
  assert.equal(redirect.status, 307);
  assert.equal(redirect.headers.get("Location"),
    "/.within.website/?redir=" + encodeURIComponent("https://forum.test/thread/4?x=1"));
  const api = await anubisCheck(page("/api/posts"), envWith(anubis));
  assert.equal(api.status, 401);
  assert.deepEqual(await api.json(), { error: ANUBIS_API_CHALLENGE_ERROR });
});

test("a 403 is Anubis's deny: passed on for pages, JSON for /api", async () => {
  const anubis = fakeAnubis(() => new Response("go away", { status: 403 }));
  const denied = await anubisCheck(page("/"), envWith(anubis));
  assert.equal(denied.status, 403);
  assert.equal(await denied.text(), "go away");
  const api = await anubisCheck(page("/api/posts"), envWith(anubis));
  assert.deepEqual(await api.json(), { error: "Access denied." });
});

test("signed-in /api callers and token endpoints skip the check; pages never skip it", async () => {
  const anubis = fakeAnubis(() => new Response(null, { status: 401 }));
  const env = envWith(anubis);
  assert.equal(await anubisCheck(page("/api/posts"), env, async () => true), null);
  assert.equal(await anubisCheck(page("/api/key/feed"), env), null);
  assert.equal(await anubisCheck(page("/api/relay/x"), env), null);
  assert.equal(anubis.asked.length, 0);
  assert.equal((await anubisCheck(page("/"), env, async () => true)).status, 307);
  const broken = async () => { throw new Error("db down"); };
  assert.equal((await anubisCheck(page("/api/posts"), env, broken)).status, 401);
});

test("/.within.website/ goes to Anubis untouched, body and Set-Cookie included", async () => {
  const anubis = fakeAnubis(() => new Response("ok", { status: 200, headers: { "Set-Cookie": "pass=1" } }));
  const answer = await anubisProxy(page("/.within.website/x/pass?a=1", { method: "POST", body: "nonce=5" }), envWith(anubis));
  assert.equal(answer.headers.get("Set-Cookie"), "pass=1");
  assert.equal(anubis.asked[0].request.method, "POST");
  assert.equal(anubis.asked[0].body, "nonce=5");
  assert.equal(new URL(anubis.asked[0].request.url).pathname, "/.within.website/x/pass");
  assert.equal(await anubisProxy(page("/thread/1"), envWith(anubis)), null);
});

test("fail open: an unreachable or odd Anubis never takes the forum down", async (t) => {
  t.mock.method(console, "warn", () => {});
  const throwing = fakeAnubis(() => { throw new Error("boom"); });
  assert.equal(await anubisCheck(page("/"), envWith(throwing)), null);
  assert.equal(await anubisCheck(page("/"), envWith(fakeAnubis(() => new Response(null, { status: 500 })))), null);
  const proxied = await anubisProxy(page("/.within.website/"), envWith(throwing));
  assert.equal(proxied.status, 503);
});

test("no ANUBIS binding or CAPTCHA=off means no check and no reserved path", async () => {
  const anubis = fakeAnubis(() => new Response(null, { status: 401 }));
  assert.equal(await anubisCheck(page("/"), { CAPTCHA: "anubis" }), null);
  assert.equal(await anubisCheck(page("/"), envWith(anubis, { CAPTCHA: "off" })), null);
  assert.equal(await anubisProxy(page("/.within.website/"), envWith(anubis, { CAPTCHA: "off" })), null);
  assert.equal(anubis.asked.length, 0);
});

test("the worker exports the Durable Object class and runs the gate on pages and /api", async () => {
  assert.equal(ExportedRuntime, AnubisRuntime);
  const anubis = fakeAnubis(() => new Response(null, { status: 401 }));
  const env = envWith(anubis);
  assert.equal((await worker.fetch(page("/"), env, {})).status, 307);
  const api = await worker.fetch(page("/api/version"), env, {});
  assert.equal(api.status, 401);
});

test("a pass is tied to the User-Agent, the seed is stable, and both hosts may be redirected to", async () => {
  const env = { PASSWORD_PEPPER: "pepper", SITE_ORIGIN: "https://wempos-forum.com", ADMIN_ORIGIN: "https://admin.wempos-forum.com" };
  const first = await anubisEnv(env);
  assert.equal(first.JWT_RESTRICTION_HEADER, "User-Agent");
  assert.match(first.ED25519_PRIVATE_KEY_HEX, /^[0-9a-f]{64}$/);
  assert.deepEqual(await anubisEnv(env), first);
  assert.equal(first.REDIRECT_DOMAINS, "wempos-forum.com,admin.wempos-forum.com");
  assert.deepEqual(await anubisEnv({}), { JWT_RESTRICTION_HEADER: "User-Agent" });
});

test("the policy is upstream's default with its documented deny status", () => {
  const policy = readFileSync(new URL("../anubis/botPolicies.yaml", import.meta.url), "utf8");
  assert.match(policy, /DENY: 403/);
});
