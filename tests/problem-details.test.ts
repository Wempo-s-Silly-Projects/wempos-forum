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

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call } from "./helpers/seed.ts";
import { PROBLEM_JSON, negotiateApiError, wantsProblemJson } from "../api/core/problem-details.ts";

interface Problem {
  type?: string; title?: string; status?: number; detail?: string; error?: string;
  retryable?: boolean; retry_after?: number; banned?: boolean;
}

const MISSING = "/api/this-route-does-not-exist";

test("plain /api errors keep their JSON body and say Vary: Accept", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const res = await call(env, MISSING);
  assert.equal(res.status, 404);
  assert.match(res.headers.get("Content-Type") ?? "", /^application\/json/);
  assert.match(res.headers.get("Vary") ?? "", /\bAccept\b/);
  const body = await res.json<Problem>();
  assert.equal(typeof body.error, "string");
  assert.equal(body.type, undefined, "no problem members without the Accept ask");
});

test("Accept: application/problem+json gets RFC 9457 members next to the old fields", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const res = await call(env, MISSING, { headers: { Accept: PROBLEM_JSON } });
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("Content-Type"), `${PROBLEM_JSON}; charset=utf-8`);
  assert.match(res.headers.get("Vary") ?? "", /\bAccept\b/);
  const body = await res.json<Problem>();
  assert.equal(body.type, "about:blank");
  assert.equal(body.title, "Not Found");
  assert.equal(body.status, 404);
  assert.equal(typeof body.error, "string");
  assert.equal(body.detail, body.error);
  assert.equal(body.retryable, false);
});

test("429 with Retry-After becomes retryable with retry_after", async () => {
  const req = new Request("https://x.test/api/a", { headers: { Accept: `${PROBLEM_JSON}, application/json;q=0.9` } });
  const upstream = new Response(JSON.stringify({ error: "slow down", code: "rate_limited" }), {
    status: 429, headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "30", Vary: "Cookie" },
  });
  const res = await negotiateApiError(req, upstream);
  const body = await res.json<Problem & { code?: string }>();
  assert.equal(body.retryable, true);
  assert.equal(body.retry_after, 30);
  assert.equal(body.code, "rate_limited");
  assert.equal(res.headers.get("Retry-After"), "30");
  assert.equal(res.headers.get("Vary"), "Cookie, Accept");
});

test("payload extras (the ban screen) survive the conversion", async () => {
  const req = new Request("https://x.test/api/a", { headers: { Accept: PROBLEM_JSON } });
  const upstream = new Response(JSON.stringify({ error: "banned", banned: true }), {
    status: 403, headers: { "Content-Type": "application/json" },
  });
  const body = await (await negotiateApiError(req, upstream)).json<Problem>();
  assert.equal(body.banned, true);
  assert.equal(body.title, "Forbidden");
});

test("successes and non-JSON errors pass through untouched", async () => {
  const req = new Request("https://x.test/api/a", { headers: { Accept: PROBLEM_JSON } });
  const ok = new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  assert.equal(await negotiateApiError(req, ok), ok);
  const html = new Response("<p>no</p>", { status: 403, headers: { "Content-Type": "text/html" } });
  assert.equal(await negotiateApiError(req, html), html);
});

test("wantsProblemJson matches the media type, not a substring", () => {
  const ask = (accept: string) => wantsProblemJson(new Request("https://x.test/", { headers: { Accept: accept } }));
  assert.equal(ask(PROBLEM_JSON), true);
  assert.equal(ask(`text/html, ${PROBLEM_JSON};q=0.5`), true);
  assert.equal(ask("application/json"), false);
  assert.equal(ask("application/problem+jsonx"), false);
  assert.equal(ask("*/*"), false);
  assert.equal(ask(`${PROBLEM_JSON};q=0`), false, "q=0 means not acceptable");
  assert.equal(ask(`application/json, ${PROBLEM_JSON};q=0.9`), false, "plain JSON ranked higher");
  assert.equal(ask(`application/json;q=0.5, ${PROBLEM_JSON}`), true);
});

test("Retry-After as an HTTP-date becomes seconds from now, never negative", async () => {
  const req = new Request("https://x.test/api/a", { headers: { Accept: PROBLEM_JSON } });
  const reply = (retryAfter: string) => new Response(JSON.stringify({ error: "busy" }), {
    status: 503, headers: { "Content-Type": "application/json", "Retry-After": retryAfter },
  });
  const soon = new Date(Date.now() + 90_000).toUTCString();
  const future = await (await negotiateApiError(req, reply(soon))).json<Problem>();
  assert.ok(future.retry_after !== undefined && future.retry_after >= 85 && future.retry_after <= 91, String(future.retry_after));
  const past = await (await negotiateApiError(req, reply("Wed, 21 Oct 2015 07:28:00 GMT"))).json<Problem>();
  assert.equal(past.retry_after, 0);
  const junk = await (await negotiateApiError(req, reply("soon-ish"))).json<Problem>();
  assert.equal(junk.retry_after, undefined);
  assert.equal(junk.retryable, true, "503 is retryable even without a known delay");
  assert.equal(junk.status, 503);
});
