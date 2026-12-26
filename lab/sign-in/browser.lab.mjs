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
/* global process */

// Browser smoke: a real Chromium (free software; Firefox is preferred but is
// not installed here) walks the staff sign-in through real pages: the blog's
// admin page links to Accounts, the Accounts login page signs in (password
// checked by the forum over the relay door), hands a ticket back to the blog,
// and the blog's admin page opens. The lab serves HTTPS on port 443 and the
// browser resolves every *.wempos-forum.com name to it.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { FORUM_ROOT, missingRepos } from "./bindings.mjs";
import { bootLab } from "./boot.mjs";

const PLAYWRIGHT = process.env.LAB_PLAYWRIGHT || "/opt/node-tools/node_modules/playwright";

function loadPlaywright() {
  if (!existsSync(PLAYWRIGHT)) return null;
  try {
    return createRequire(import.meta.url)(PLAYWRIGHT);
  } catch {
    return null;
  }
}

// The page loads its libraries from jsDelivr. The browser can't reach it, so
// they come from the verified copies scripts/vendor-fetch.ts keeps for the
// test suite (run `node scripts/vendor-fetch.ts` once if they're missing).
async function serveVendorFiles(context) {
  const html = readFileSync(join(FORUM_ROOT, "public", "index.html"), "utf8");
  const local = new Map([...html.matchAll(/"(\/js\/vendor\/[^"]+)":\s*"(https:\/\/cdn\.jsdelivr\.net\/[^"]+)"/g)].map((m) => [m[2], m[1]]));
  await context.route("https://cdn.jsdelivr.net/**", (route) => {
    const path = local.get(route.request().url());
    const file = path && join(FORUM_ROOT, "public", path);
    if (!file || !existsSync(file)) return route.abort();
    return route.fulfill({
      body: readFileSync(file),
      contentType: file.endsWith(".css") ? "text/css" : "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
}

const absent = missingRepos();
const playwright = loadPlaywright();
const SKIP = absent.length ? `sibling repos not checked out: ${absent.join(", ")}`
  : !playwright ? `playwright not found at ${PLAYWRIGHT} (set LAB_PLAYWRIGHT)`
    : process.getuid?.() !== 0 && !process.env.LAB_BROWSER_PORT ? "needs port 443 (run as root) or LAB_BROWSER_PORT"
      : false;

let lab;
let browser;

describe("sign-in lab: browser smoke (Chromium)", { skip: SKIP }, () => {
  before(async () => {
    const port = Number(process.env.LAB_BROWSER_PORT || 443);
    lab = await bootLab({ listen: { port, https: true } });
    await lab.seedOwner();
    // No proxy: an HTTP(S) proxy resolves names itself, which would send the
    // browser to the real sites instead of the lab.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k)));
    browser = await playwright.chromium.launch({
      env,
      args: [
        "--no-proxy-server",
        `--host-resolver-rules=MAP wempos-forum.com 127.0.0.1:${port}, MAP *.wempos-forum.com 127.0.0.1:${port}, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1`,
      ],
    });
  });
  after(async () => {
    await browser?.close();
    await lab?.dispose();
  });

  test("staff go from the blog to the accounts login page and back into the blog admin", async (t) => {
    const reason = lab.needs("relay", "redeem");
    if (reason) return t.skip(reason);
    const staff = await lab.seedUser({ username: "browser_admin", role: "admin" });
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    try {
      // Hard stop unless the apex and a subdomain both answer from the lab
      // (version "lab"), never the real sites. Every host shares one rule.
      for (const host of ["wempos-forum.com", "chat.wempos-forum.com"]) {
        const res = await page.goto(`https://${host}/api/version`);
        const body = await res?.json().catch(() => null);
        assert.equal(body?.version, "lab", `${host} is not served by the lab; refusing to continue`);
      }
      await page.goto("https://blog.wempos-forum.com/admin");
      await page.locator('a[href^="https://accounts.wempos-forum.com/"]').first().click();
      await page.waitForURL(/accounts\.wempos-forum\.com\/\?return=/);
      await page.locator("form input:not([type=password])").first().fill(staff.username);
      await page.locator("form input[type=password]").fill(staff.password);
      await page.locator("form button[type=submit]").click();
      await page.waitForURL("https://blog.wempos-forum.com/admin", { timeout: 15_000 }).catch(async (error) => {
        const text = (await page.locator("body").innerText().catch(() => "")).slice(0, 300);
        throw new Error(`stuck at ${page.url()}: ${text}`, { cause: error });
      });
      assert.ok(await page.getByText("write a new post").isVisible());
    } finally {
      await context.close();
    }
  });

  test("staff change their password in settings: the form asks for the 2FA code, then takes it", async () => {
    const staff = await lab.seedUser({ username: "browser_2fa", role: "admin" });
    const totp = await lab.enrolTotp(staff.client, staff.password);
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    await serveVendorFiles(context);
    await context.addCookies([...staff.client.cookies].map(([name, value]) => ({
      name, value, url: "https://wempos-forum.com/", secure: true, httpOnly: true,
    })));
    const page = await context.newPage();
    try {
      const version = await (await page.goto("https://wempos-forum.com/api/version"))?.json().catch(() => null);
      assert.equal(version?.version, "lab", "not served by the lab; refusing to continue");
      await page.goto("https://wempos-forum.com/?settings=security");
      const form = page.locator('form[data-form="password"]');
      await form.locator('input[name="currentPassword"]').fill(staff.password, { timeout: 15_000 }).catch(async (error) => {
        const text = (await page.locator("body").innerText().catch(() => "")).slice(0, 600);
        throw new Error(`no password form at ${page.url()}: ${text}`, { cause: error });
      });
      await form.locator('input[name="newPassword"]').fill("a-new-lab-password-5678");
      assert.equal(await form.locator('input[name="totpCode"]').count(), 0, "no code field before the forum asks");
      await form.locator("button[type=submit]").click();
      const code = form.locator('input[name="totpCode"]');
      await code.waitFor({ timeout: 15_000 });
      if (process.env.LAB_SHOTS) await form.screenshot({ path: `${process.env.LAB_SHOTS}/staff-code.png` });
      await code.fill(await totp.next());
      const saved = page.waitForResponse((res) => res.url().endsWith("/api/me/password"));
      await form.locator("button[type=submit]").click();
      assert.equal((await saved).status(), 200);
      const fresh = await lab.forumGuest();
      const old = await fresh.post("/api/auth/login", { username: staff.username, password: staff.password });
      assert.equal(old.status, 401, "the old password is gone");
    } finally {
      await context.close();
    }
  });
});
