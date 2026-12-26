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

// Legal links (Discourse-parity G16): tos_url, privacy_policy_url, faq_url.
// Empty by default (no links). Only https:// URLs without credentials or
// same-site paths are saved or painted: never javascript:, data:, http:,
// protocol-relative or backslash tricks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";

type SitePayload = { settings: Record<string, unknown> };
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { settingsForVisitor } from "../api/core/login-required.ts";
import { PUBLIC_SETTING_DEFAULTS, paintLegalLinks, safeLegalUrl } from "#client/site-settings.js";

test("safeLegalUrl: https and same-site paths only", () => {
  assert.equal(safeLegalUrl("https://example.com/terms"), "https://example.com/terms");
  assert.equal(safeLegalUrl("  /terms  "), "/terms");
  for (const bad of [
    "", "   ", "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,hi", "http://example.com",
    "//evil.example", "/\\evil.example", "https://user:pw@example.com/", "ftp://example.com", "terms",
    "https://exa mple.com", "/a\nb", null, 42,
  ]) assert.equal(safeLegalUrl(bad), "", String(bad));
});

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "lg" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const put = (env: TestEnv, who: { session: ForgedSession }, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });

test("saving: good links are stored and public, bad ones are refused, members can't set them", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env);
  assert.deepEqual((await (await call(env, "/api/site")).json<SitePayload>()).settings, {});
  assert.equal((await put(env, owner, "tos_url", "https://example.com/tos")).status, 200);
  assert.equal((await put(env, owner, "faq_url", "/faq")).status, 200);
  for (const bad of ["javascript:alert(1)", "//evil.example", "http://example.com", "https://a:b@example.com"]) {
    assert.equal((await put(env, owner, "privacy_policy_url", bad)).status, 400, bad);
  }
  assert.equal((await put(env, member, "privacy_policy_url", "/privacy")).status, 403);
  const settings = (await (await call(env, "/api/site")).json<SitePayload>()).settings;
  assert.deepEqual(settings, { tos_url: "https://example.com/tos", faq_url: "/faq" });
  // Clearing it means no link (an empty value paints nothing).
  assert.equal((await put(env, owner, "tos_url", "")).status, 200);
  assert.equal((await (await call(env, "/api/site")).json<SitePayload>()).settings.tos_url ?? "", "");
});

test("login_required: guests keep the terms and privacy links, nothing else new", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  assert.equal((await put(env, owner, "login_required", true)).status, 200);
  const shown = await settingsForVisitor(new Request("https://forum.test/signin"), env, {
    login_required: true, global_notice: "secret", tos_url: "/terms", privacy_policy_url: "https://x.test/p", faq_url: "/faq",
  });
  assert.deepEqual(shown, { login_required: true, tos_url: "/terms", privacy_policy_url: "https://x.test/p" });
});

function footerDoc(settings: Readonly<Record<string, unknown>>) {
  const root = new FakeNode("html");
  const meta = new FakeNode("meta");
  meta.setAttribute("name", "site-settings");
  meta.setAttribute("content", JSON.stringify(settings));
  const footer = new FakeNode("footer");
  footer.className = "site-footer";
  const line = new FakeNode("p");
  footer.append(line);
  root.append(meta, footer);
  return { doc: makeFakeDocument({ querySelector: (s: string) => root.querySelector(s) }), line };
}

test("footer: paints only the links that are set (plus copyright, take it down and illegal content, always), re-checks them, and repaints cleanly", () => {
  // The defaults point at the built-in pages (api/legal.ts).
  assert.equal(PUBLIC_SETTING_DEFAULTS.tos_url, "/terms");
  assert.equal(PUBLIC_SETTING_DEFAULTS.privacy_policy_url, "/privacy");
  const { doc, line } = footerDoc({ tos_url: "https://example.com/tos", privacy_policy_url: "javascript:alert(1)", faq_url: "/faq" });
  const holder = paintLegalLinks(doc, (key) => "[" + key + "]");
  const links = holder.querySelectorAll("a");
  assert.equal(links.length, 5, "a bad stored value is never painted");
  assert.equal(links[0].getAttribute("href"), "https://example.com/tos");
  assert.equal(links[0].getAttribute("rel"), "noopener noreferrer");
  assert.equal(links[0].textContent, "[shell.terms]");
  assert.equal(links[1].getAttribute("href"), "/faq");
  assert.equal(links[1].getAttribute("rel"), null);
  assert.equal(links[2].getAttribute("href"), "/copyright");
  assert.equal(links[2].textContent, "[shell.copyright]");
  assert.equal(links[3].getAttribute("href"), "/take-it-down");
  assert.equal(links[3].textContent, "[shell.takeItDown]");
  assert.equal(links[4].getAttribute("href"), "/report-illegal");
  assert.equal(links[4].textContent, "[shell.reportIllegal]");
  paintLegalLinks(doc, (key) => key);
  assert.equal(line.querySelectorAll(".legal-links").length, 1);
  const defaults = footerDoc({});
  assert.deepEqual(Array.from(paintLegalLinks(defaults.doc).querySelectorAll("a"), (a: FakeNode) => a.getAttribute("href")), ["/terms", "/privacy", "/copyright", "/take-it-down", "/report-illegal"]);
  const none = footerDoc({ tos_url: "", privacy_policy_url: "" });
  // The copyright page stays linked even with every setting off: the law wants
  // the copyright agent reachable (17 U.S.C. § 512(c)(2)), and the take it
  // down page needs a clear and conspicuous link (47 U.S.C. § 223a(a)(2)), and
  // anyone has to be able to report illegal content (DSA Art. 16).
  assert.deepEqual(Array.from(paintLegalLinks(none.doc).querySelectorAll("a"), (a: FakeNode) => a.getAttribute("href")), ["/copyright", "/take-it-down", "/report-illegal"]);
  assert.equal(none.line.querySelectorAll(".legal-links").length, 1);
});
