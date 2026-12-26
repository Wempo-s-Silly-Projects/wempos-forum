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
import { test } from "node:test";
import { conditionalResponse, contentEtag } from "../api/core/conditional.js";
import { cookieValue, sessionCookie } from "../api/core/cookies.js";
import { equalConstantTime, fromBase64Url, fromHex, hex, randomToken, sha256Hex } from "../api/core/crypto.js";
import { accountsOrigin, configuredOrigin, relayWorkerName, siteOrigin, sourceUrl } from "../api/core/site.js";

test("hex and base64url round-trip; tokens are url-safe", () => {
  assert.equal(hex(fromHex("00ff10")), "00ff10");
  const token = randomToken(32);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(fromBase64Url(token).length, 32);
});

test("sha256Hex and constant-time equality", async () => {
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(equalConstantTime("same", "same"), true);
  assert.equal(equalConstantTime("same", "sam"), false);
  assert.equal(equalConstantTime("", ""), true);
  assert.equal(equalConstantTime("a", 1), false);
});

test("cookies: first duplicate wins, session cookies have the safe attributes", () => {
  const request = new Request("https://forum.test/", { headers: { Cookie: "a=1; a=2; __proto__=x" } });
  assert.equal(cookieValue(request, "a"), "1");
  assert.equal(cookieValue(request, "constructor"), null);
  const cookie = sessionCookie("__Host-s", "abc_-", 60);
  assert.match(cookie, /^__Host-s=abc_-; Max-Age=60; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
  assert.throws(() => sessionCookie("__Host-s", "a b", 60));
});

test("conditional responses answer 304 on a matching ETag, but not on a reload", async () => {
  const etag = await contentEtag("hello");
  const first = await conditionalResponse(new Request("https://forum.test/feed.xml"), "hello", new Headers());
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("ETag"), etag);
  const again = new Request("https://forum.test/feed.xml", { headers: { "If-None-Match": etag } });
  assert.equal((await conditionalResponse(again, "hello", new Headers())).status, 304);
  const reload = new Request("https://forum.test/feed.xml", { headers: { "If-None-Match": etag, "Cache-Control": "no-cache" } });
  assert.equal((await conditionalResponse(reload, "hello", new Headers())).status, 200);
});

test("origins and the source link", () => {
  assert.equal(configuredOrigin(" https://wempos-forum.com/x "), "https://wempos-forum.com");
  assert.equal(configuredOrigin("ftp://x"), "");
  assert.equal(siteOrigin({}, new Request("https://forum.test/a")), "https://forum.test");
  assert.equal(accountsOrigin({ ACCOUNTS_ORIGIN: "javascript:1" }), "");
  assert.equal(relayWorkerName({ RELAY_WORKER_NAME: "Bad Name" }), "wempos-forum");
  assert.equal(sourceUrl({ COMMIT_SHA: "abc1234" }), "https://github.com/Wempo-s-Silly-Projects/wempos-forum/tree/abc1234");
  assert.equal(sourceUrl({ SOURCE_URL: "https://git.example/me", COMMIT_SHA: "abc1234" }), "https://git.example/me");
  assert.equal(sourceUrl({ SOURCE_URL: "http://x", COMMIT_SHA: "nope" }), "");
});

test("guest JSON skips the cache without a generation and keys by it otherwise", async () => {
  const { edgeCachedJson, guestQueryKey } = await import("../api/core/edge-cache.js");
  const { testEnv } = await import("./helpers/d1.js");
  const store = new Map();
  globalThis.caches = { default: {
    match: async (request) => (store.has(request.url) ? new Response(store.get(request.url)) : undefined),
    put: async (request, response) => store.set(request.url, await response.text()),
  } };
  try {
    const env = testEnv();
    env.FORUM_DB.migrate();
    const request = new Request("https://forum.test/api/posts");
    let builds = 0;
    const build = async () => ({ n: ++builds });
    assert.deepEqual(await edgeCachedJson(request, env, "/feed", build), { n: 1 });
    assert.deepEqual(await edgeCachedJson(request, env, "/feed", build), { n: 1 });
    env.FORUM_DB.prepare("UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1").runSync();
    assert.deepEqual(await edgeCachedJson(request, env, "/feed", build), { n: 2 });
    const broken = { FORUM_DB: { prepare: () => ({ first: async () => { throw new Error("no table"); } }) } };
    assert.deepEqual(await edgeCachedJson(request, broken, "/feed", build), { n: 3 });
  } finally {
    delete globalThis.caches;
  }
  assert.equal(guestQueryKey("/api/posts", new URLSearchParams("z=1&board=2&cursor=&x=9"), ["cursor", "board"]), "/api/posts?board=2");
});
