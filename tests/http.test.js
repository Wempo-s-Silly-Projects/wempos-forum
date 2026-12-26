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
import { cspSources } from "./helpers/csp.js";
import {
  HttpError, dispatch, errorReply, fail, json, negotiateApiError, rateLimit, readJson, requireRowChanged,
  requiredText, unconditional,
} from "../api/core/http.js";

function jsonRequest(body, type = "application/json") {
  return new Request("https://forum.test/api/x", { method: "POST", headers: { "Content-Type": type }, body });
}

test("json replies are uncached and carry the security headers", async () => {
  const response = json({ ok: true });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  assert.deepEqual(cspSources(response, "script-src"), ["'self'"]);
  assert.deepEqual(await response.json(), { ok: true });
});

test("errorReply adds the code for member-facing messages", async () => {
  const response = errorReply(new HttpError(404, "couldn't find that post."));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "couldn't find that post.", code: "post_not_found" });
});

test("errorReply passes a payload through as the whole body", async () => {
  const response = errorReply(new HttpError(403, "banned", { payload: { error: "banned", reason: "spam" } }));
  assert.deepEqual(await response.json(), { error: "banned", reason: "spam" });
});

test("errorReply hides crashes behind one 500", async (t) => {
  t.mock.method(console, "error", () => {});
  const response = errorReply(new Error("SQLITE secret detail"));
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /secret/);
});

test("a legal-hold abort answers 409", async () => {
  const response = errorReply(new Error("D1_ERROR: legal_hold_active"));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "legal_hold");
});

test("fail throws the coded message", () => {
  assert.throws(() => fail(429, "rate_limited"), (error) => error.status === 429 && error.code === "rate_limited");
});

test("problem details only when asked for", async () => {
  const plain = await negotiateApiError(new Request("https://forum.test/"), json({ error: "nope" }, 404));
  assert.equal(plain.headers.get("Vary"), "Accept");
  assert.deepEqual(await plain.json(), { error: "nope" });

  const asked = new Request("https://forum.test/", { headers: { Accept: "application/problem+json" } });
  const problem = await negotiateApiError(asked, json({ error: "slow" }, 429, { "Retry-After": "60" }));
  assert.match(problem.headers.get("Content-Type"), /^application\/problem\+json/);
  const body = await problem.json();
  assert.equal(body.title, "Too Many Requests");
  assert.equal(body.detail, "slow");
  assert.equal(body.retry_after, 60);
  assert.equal(body.retryable, true);
});

test("dispatch takes the first answer and 404s otherwise", async () => {
  const chain = dispatch([() => null, () => json({ hit: 2 }), () => json({ hit: 3 })]);
  assert.deepEqual(await (await chain()).json(), { hit: 2 });
  await assert.rejects(dispatch([() => null])(), (error) => error.status === 404);
});

test("readJson wants exact JSON and refuses prototype keys", async () => {
  assert.deepEqual(await readJson(jsonRequest('{"a":1}')), { a: 1 });
  await assert.rejects(readJson(jsonRequest('{"a":1}', "application/jsonp")), (e) => e.status === 415);
  await assert.rejects(readJson(jsonRequest("[1]")), (e) => e.status === 400);
  await assert.rejects(readJson(jsonRequest('{"__proto__":{"x":1}}')), (e) => e.status === 400);
  await assert.rejects(readJson(jsonRequest("x".repeat(20000))), (e) => e.status === 413);
});

test("requiredText trims and bounds", () => {
  assert.equal(requiredText("  hi ", "title", 5), "hi");
  assert.throws(() => requiredText("   ", "title", 5), /between 1 and 5/);
  assert.throws(() => requiredText(3, "title", 5), /valid title/);
});

test("requireRowChanged refuses a write that changed nothing", () => {
  assert.throws(() => requireRowChanged({ meta: { changes: 0 } }), (e) => e.code === "account_banned");
  assert.ok(requireRowChanged({ meta: { changes: 1 } }));
});

test("rateLimit fails closed without a limiter and 429s when spent", async () => {
  const request = new Request("https://forum.test/", { headers: { "CF-Connecting-IP": "203.0.113.1" } });
  await assert.rejects(rateLimit(request, {}, "write"), (e) => e.status === 503);
  const keys = [];
  const env = { WRITE_RATE_LIMITER: { limit: async ({ key }) => (keys.push(key), { success: keys.length < 2 }) } };
  await rateLimit(request, env, "write");
  await assert.rejects(rateLimit(request, env, "write"), (e) => e.status === 429);
  assert.match(keys[0], /^[0-9a-f]{64}$/);
});

test("unconditional drops conditional headers on page loads only", () => {
  const page = unconditional(new Request("https://forum.test/p/1", { headers: { "If-None-Match": "x" } }));
  assert.equal(page.headers.get("If-None-Match"), null);
  const script = new Request("https://forum.test/js/app.js", { headers: { "If-None-Match": "x" } });
  assert.equal(unconditional(script), script);
});
