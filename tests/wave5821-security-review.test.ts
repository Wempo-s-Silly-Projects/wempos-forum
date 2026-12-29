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

// v5.82.1 security review of v5.73.2-v5.82.0 (docs/security-reviews/security-review-v5.74-v5.82.md).
// L1 (the emoji picker's recents surviving sign-out) went away with the
// picker itself (removed 2026-12-15). The rest are regression pins for checks that
// passed: constant-time compare, the profile-CSS sandbox against escapes,
// the CSP (no 'unsafe-*'), the five new migrations (CREATE-only), the
// service worker (never caches /api/ or pages), the Anubis seam (no client
// bypass header), production pinned to ALTCHA, the relay and the vitals
// beacon origin gate, and the export's own-data scope.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv } from "./helpers/d1.ts";
import { makeRequest } from "./helpers/seed.ts";
import worker from "../worker.ts";
import { equalConstantTime } from "../api/core/crypto.ts";
import { scopeProfileCss } from "../api/profile-css.ts";
import { json, secureResponse, securityHeaders } from "../api/core/http.ts";
import { captchaMode } from "../api/core/captcha.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const CTX = { waitUntil() {} } as unknown as ExecutionContext;

// ---- regression pins (pass) -----------------------------------------------

test("equalConstantTime: equal strings only; length differences and non-strings refuse", () => {
  assert.equal(equalConstantTime("123456", "123456"), true);
  assert.equal(equalConstantTime("123456", "123457"), false);
  assert.equal(equalConstantTime("123456", "1234567"), false);
  assert.equal(equalConstantTime("", ""), true);
  assert.equal(equalConstantTime("abc", null), false);
  assert.equal(equalConstantTime("é", "é"), false);
});

test("profile CSS: escapes, off-origin url(), @import and expression() never survive", () => {
  const hostile = [
    "a{background:u\\72l(https://evil.example/x)}",
    "a{background:url(https://evil.example/x)}",
    "a{background:url(//evil.example/x)}",
    "a{background:url(javascript:alert(1))}",
    "@import url(/x.css);a{color:red}",
    "@\\69mport url(/x.css);",
    "a{width:expression(alert(1))}",
    "a{color:red;position:fixed}",
  ];
  for (const css of hostile) {
    assert.doesNotMatch(scopeProfileCss(css), /evil|javascript|@import|expression|position/i, css);
  }
  assert.equal(scopeProfileCss("a{color:red} /* unterminated"), "");
  assert.equal(scopeProfileCss("body{color:red}"), ".profile-theme-scope body{color:red}");
});

test("CSP: no 'unsafe-*' or wildcard source on documents or JSON; Turnstile is gone", () => {
  const policies = [
    secureResponse(new Response("x")).headers.get("Content-Security-Policy"),
    json({}).headers.get("Content-Security-Policy"),
    securityHeaders(new Headers()).get("Content-Security-Policy"),
  ];
  for (const csp of policies) {
    assert.ok(csp);
    assert.doesNotMatch(csp, /'unsafe-|challenges\.cloudflare\.com|\s\*/);
  }
});

test("migrations 0079-0087: CREATE-only (no DROP, DELETE, UPDATE, ALTER or INSERT)", () => {
  for (const name of ["0079_web_vitals", "0080_image_dimensions", "0081_account_security",
    "0084_profile_header_styles", "0087_link_previews"]) {
    const statements = read(`migrations/${name}.sql`).replace(/--.*$/gm, "").split(";")
      .map((statement) => statement.trim()).filter(Boolean);
    assert.ok(statements.length > 0, name);
    for (const statement of statements) {
      assert.match(statement, /^CREATE (TABLE|INDEX) IF NOT EXISTS\b/i, name + ": " + statement.slice(0, 40));
    }
  }
});

test("service worker: never answers /api/ or navigations from cache; refuses HTML and no-store", () => {
  const sw = read("public/sw.js");
  assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\)\) return;/);
  // Navigations: the network first; only with no signal the offline shell (perf wave 2026-12).
  assert.match(sw, /request\.mode === "navigate"\) \{\s*event\.respondWith\(navigate\(event\)\)/);
  assert.match(sw, /const response = await fetch\(request\);[\s\S]*?catch \(error\) \{\s*const found = await anyCompleteShell\(\);/);
  assert.match(sw, /no-store\|private/);
  assert.match(sw, /includes\("text\/html"\)/);
});

// Dec 16 (stock Anubis as WebAssembly): the seam decides nothing itself. It
// reads one client header, CF-Connecting-IP, to tell Anubis the address, and
// drops a visitor's own forwarding headers before it sets them.
test("Anubis seam: no client header bypasses it; the address comes only from CF-Connecting-IP", () => {
  // The other two reads are of Anubis's own answer: where it redirects to, and
  // whether it is packed.
  const src = read("api/core/anubis.ts").replace('answer.headers.get("Location")', "")
    .replace('const packed = headers.get("Content-Encoding")', "");
  const headerReads = new Set([...src.matchAll(/headers\.get\("([^"]+)"\)/g)].map(([, name]) => name));
  assert.deepEqual([...headerReads], ["CF-Connecting-IP"], "the address Anubis gets is CF-Connecting-IP and nothing a visitor can set");
  assert.match(src, /for \(const name of FORWARDED_HEADERS\) headers\.delete\(name\);/);
});

test("CAPTCHA: production runs stock anubis in its Durable Object, never off or the retired altcha", () => {
  const toml = read("wrangler.toml");
  const mode = (toml.match(/^CAPTCHA = "([a-z]+)"$/m) ?? [])[1];
  assert.equal(mode, "anubis", `production CAPTCHA is ${mode}`);
  assert.doesNotMatch(toml, /^(?:ANUBIS_URL|ANUBIS_PUBLIC_KEY_HEX|ALTCHA_HMAC_KEY) =/m, "nothing of the external Anubis or ALTCHA is left");
  assert.match(toml, /^\[\[durable_objects\.bindings\]\]\nname = "ANUBIS"\nclass_name = "AnubisRuntime"$/m);
  assert.equal(captchaMode({ CAPTCHA: "altcha" }), "anubis", "the retired altcha value means anubis");
});

test("relay: the public path is not there at all (404)", async () => {
  const env = makeEnv();
  const res = await worker.fetch(new Request("https://wempos-forum.com/api/relay/password-verify", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "a", password: "b" }),
  }), env, CTX);
  assert.equal(res.status, 404);
});

test("vitals: a cross-origin beacon answers 204 and writes nothing", async () => {
  const env = makeEnv();
  const res = await worker.fetch(makeRequest("/api/vitals", {
    method: "POST", body: { route: "feed", metrics: { LCP: 1000 } }, headers: { Origin: "https://evil.example" },
  }), env, CTX);
  assert.equal(res.status, 204);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM web_vitals_daily").get()?.n, 0);
});

test("export: the new uploads section reads only the caller's own uploads", () => {
  assert.match(read("api/export.ts"), /FROM attachments " \+\s*"WHERE created_by = \? AND source_kind <> 'gif'/);
});
