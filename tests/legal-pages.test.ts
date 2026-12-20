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

// Built-in terms of service and privacy policy (api/legal.ts): served to
// everyone (guests too, even with login_required on, because sign-up links
// to them), linked by default from the footer and the sign-up consent, and
// kept honest against the code: the cookies and retention windows the
// privacy policy names must be the ones the code actually uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.ts";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { ORIGIN, call, forgeSession, seedUser } from "./helpers/seed.ts";
import {
  COPYRIGHT_MARKDOWN, DMCA_AGENT, DMCA_AGENT_REGISTERED, DMCA_NOT_SET, LEGAL_CONTACT, LEGAL_UPDATED, PRIVACY_MARKDOWN,
  NOTICE_RECORD_YEARS, REPEAT_INFRINGER_STRIKES, TERMS_MARKDOWN,
} from "../api/legal.ts";
import { settingsForVisitor, GUEST_ROUTES } from "../api/core/login-required.ts";
import { RETENTION_DAYS as ANALYTICS_RETENTION_DAYS } from "../api/analytics.ts";
import { VITALS_RETENTION_DAYS } from "../constants.ts";
import { PUBLIC_SETTING_DEFAULTS } from "#client/site-settings.js";
import { ROUTE_NAMES, routeForPath, routeModuleId } from "#client/router.js";
import { ROUTE_OWNERS } from "#client/route-modules.js";

interface LegalBody { body: string; updated: string }

const shellAssets = () => makeAssets(async () => new Response(
  "<!doctype html><html><head><title>t</title></head><body>shell</body></html>",
  { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
));

async function owner(env: TestEnv) {
  const id = await seedUser(env.__sqlite, { username: "legalowner", role: "admin" });
  return forgeSession(env.__sqlite, id);
}

test("GET /api/legal/{terms,privacy,copyright} answer the markdown and its date", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  for (const [id, text] of [["terms", TERMS_MARKDOWN], ["privacy", PRIVACY_MARKDOWN], ["copyright", COPYRIGHT_MARKDOWN]] as const) {
    const res = await call(env, "/api/legal/" + id);
    assert.equal(res.status, 200, id);
    const data = await res.json<LegalBody>();
    assert.equal(data.body, text);
    assert.equal(data.updated, LEGAL_UPDATED);
    assert.match(data.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(data.body.includes(LEGAL_CONTACT), id + " names the contact");
  }
  assert.equal((await call(env, "/api/legal/nope")).status, 404);
  assert.equal((await call(env, "/api/legal/__proto__")).status, 404);
});

test("routes: /terms, /privacy and /copyright are core pages owned by the pages chunk", () => {
  assert.deepEqual(routeForPath("/terms", ""), { name: "terms" });
  assert.deepEqual(routeForPath("/privacy", ""), { name: "privacy" });
  assert.deepEqual(routeForPath("/copyright", ""), { name: "copyright" });
  for (const name of ["terms", "privacy", "copyright"]) {
    assert.ok(ROUTE_NAMES.includes(name), name);
    assert.equal(routeModuleId(name), null, name + " is not behind a module");
    assert.equal((ROUTE_OWNERS as Record<string, string>)[name], "pages");
    assert.ok(GUEST_ROUTES.includes(name), name + " stays open to guests");
  }
});

test("login_required: guests can still read all three pages and their API", async () => {
  const env = makeEnv({ ASSETS: shellAssets(), CAPTCHA: "off" });
  const session = await owner(env);
  const saved = await call(env, "/api/admin/settings", { method: "PUT", session, body: { key: "login_required", value: true } });
  assert.equal(saved.status, 200);
  for (const id of ["terms", "privacy", "copyright"]) {
    assert.equal((await call(env, "/api/legal/" + id)).status, 200, id);
    const page = await worker.fetch(new Request(ORIGIN + "/" + id), env, {} as unknown as ExecutionContext);
    assert.equal(page.status, 200, "/" + id);
  }
  // Something else is still closed, so the gate really is on.
  assert.equal((await call(env, "/api/rules")).status, 403);
});

test("defaults: the footer and sign-up link to the built-in pages; an explicit \"\" turns a link off for guests too", async () => {
  assert.equal(PUBLIC_SETTING_DEFAULTS.tos_url, "/terms");
  assert.equal(PUBLIC_SETTING_DEFAULTS.privacy_policy_url, "/privacy");
  const env = makeEnv({ CAPTCHA: "off" });
  const session = await owner(env);
  await call(env, "/api/admin/settings", { method: "PUT", session, body: { key: "login_required", value: true } });
  const shown = await settingsForVisitor(new Request(ORIGIN + "/signin"), env, { login_required: true, tos_url: "", privacy_policy_url: "/privacy" });
  assert.deepEqual(shown, { login_required: true, tos_url: "", privacy_policy_url: "/privacy" });
});

test("the privacy policy names the cookies and retention windows the code really uses", () => {
  const auth = readFileSync(new URL("../api/core/auth.ts", import.meta.url), "utf8");
  const adminHost = readFileSync(new URL("../api/admin-host.ts", import.meta.url), "utf8");
  const errors = readFileSync(new URL("../api/client-errors.ts", import.meta.url), "utf8");
  const session = auth.match(/sessionCookie\("(__Host-[\w-]+)"/)?.[1];
  const handoff = adminHost.match(/STATE_COOKIE = "(__Host-[\w-]+)"/)?.[1];
  assert.ok(session && handoff, "cookie names found in the code");
  assert.ok(PRIVACY_MARKDOWN.includes("`" + session + "`"), session);
  assert.ok(PRIVACY_MARKDOWN.includes("`" + handoff + "`"), handoff);
  const sessionDays = Number(auth.match(/SESSION_TTL_SECONDS = 60 \* 60 \* 24 \* (\d+);/)?.[1]);
  assert.equal(sessionDays, 30);
  assert.ok(PRIVACY_MARKDOWN.includes("up to " + sessionDays + " days"));
  const handoffSeconds = Number(adminHost.match(/STATE_TTL_SECONDS = (\d+);/)?.[1]);
  assert.ok(PRIVACY_MARKDOWN.includes(handoffSeconds / 60 + " minutes"));
  const errorDays = Number(errors.match(/const RETENTION_DAYS = (\d+);/)?.[1]);
  for (const days of [ANALYTICS_RETENTION_DAYS, VITALS_RETENTION_DAYS, errorDays]) assert.equal(days, 90);
  assert.ok(PRIVACY_MARKDOWN.includes("90 days"));
  // The deleted-posts archive (api/core/archive.ts) is disclosed.
  assert.match(PRIVACY_MARKDOWN, /deleted posts archive/);
});

test("every document only links to places the markdown renderer allows", () => {
  for (const text of [TERMS_MARKDOWN, PRIVACY_MARKDOWN, COPYRIGHT_MARKDOWN]) {
    for (const [, href] of text.matchAll(/\]\(([^)]+)\)/g)) assert.match(href ?? "", /^(\/[a-z]|https:\/\/)/, href);
    assert.ok(!/<[a-z]/i.test(text), "no raw HTML");
  }
});

test("copyright page: covers 512(c)(3), (g) and (i), and says plainly the agent isn't registered yet", () => {
  // Takedown notice elements, counter-notice elements and the restore window.
  for (const bit of ["512(c)(3)", "signature", "penalty of perjury", "good faith", "512(g)(3)", "jurisdiction",
    "service of process", "no sooner than 10 and no later than 14 business days", "512(i)", "512(f)"]) {
    assert.ok(COPYRIGHT_MARKDOWN.includes(bit), bit);
  }
  assert.ok(COPYRIGHT_MARKDOWN.includes("an account with " + REPEAT_INFRINGER_STRIKES + " strikes is banned"));
  assert.equal(DMCA_AGENT.email, LEGAL_CONTACT);
  // Strikes count substantiated incidents, and notice records have a stated
  // retention that the privacy policy repeats.
  assert.match(COPYRIGHT_MARKDOWN, /per substantiated incident, not per notice/);
  assert.ok(COPYRIGHT_MARKDOWN.includes("for " + NOTICE_RECORD_YEARS + " years after the case is closed"));
  assert.ok(PRIVACY_MARKDOWN.includes("**copyright notices and counter-notices**: " + NOTICE_RECORD_YEARS + " years after the case is closed"));
  // The terms and privacy policy point at it.
  assert.ok(TERMS_MARKDOWN.includes("](/copyright)"));
  assert.ok(PRIVACY_MARKDOWN.includes("](/copyright)"));
  if (!DMCA_AGENT_REGISTERED) {
    // Nobody may fill in a postal address or phone before an adult registers
    // the agent (docs/copyright-agent.md): flip DMCA_AGENT_REGISTERED with it.
    for (const field of ["provider", "providerAddress", "mailingAddress", "phone"] as const) assert.equal(DMCA_AGENT[field], DMCA_NOT_SET, field);
    assert.match(COPYRIGHT_MARKDOWN, /isn't registered with the US Copyright Office yet/);
    // ...and says what that costs, instead of passing it off as a blank.
    assert.match(COPYRIGHT_MARKDOWN, /"safe harbor" for sites with a designated agent \(17 U\.S\.C\. § 512\(c\)\) doesn't apply to us yet/);
  } else {
    for (const field of ["provider", "providerAddress", "mailingAddress", "phone"] as const) assert.notEqual(DMCA_AGENT[field], DMCA_NOT_SET, field);
    assert.doesNotMatch(COPYRIGHT_MARKDOWN, /not filled in yet/);
  }
});
