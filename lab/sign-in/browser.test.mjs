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
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { missingRepos } from "./bindings.mjs";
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
        `--host-resolver-rules=MAP wempos-forum.com 127.0.0.1:${port}, MAP *.wempos-forum.com 127.0.0.1:${port}, EXCLUDE localhost`,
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
});
