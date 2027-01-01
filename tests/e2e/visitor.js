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

// A member in a real browser page, for the browser checks.
import assert from "node:assert/strict";
import * as playwright from "playwright";
import { saveTouched, watchTouches } from "./coverage.js";
import { everythingOn } from "./rows.js";

export let BASE_URL = process.env.E2E_BASE_URL;
let setupSecret = process.env.E2E_SETUP_SECRET;
// Without a slow line in between, for the rows that don't go through a browser.
let directUrl = BASE_URL;
export const PASSWORD = "correct horse battery staple 42";
// "chromium", "firefox" or "webkit"; the last two run on GitHub (.github/workflows/other-browsers.yml).
export const BROWSER = process.env.E2E_BROWSER || "chromium";
// Walks go through pages faster than a person. Firefox then waits up to a
// minute before it opens the next live connection.
const OPTIONS = {
  ...(BROWSER === "firefox" ? { firefoxUserPrefs: { "network.websocket.delay-failed-reconnects": false } } : {}),
  // Where Playwright's own download isn't there: a Chromium, Firefox or WebKit that is.
  ...(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {}),
};
let browser;
// What the walks click, submit and send (tests/e2e/coverage.js).
const touched = [];
process.once("exit", () => { saveTouched(touched); });

/** forum: one the spec started itself, instead of the one all specs share. */
export async function openBrowser(forum) {
  if (forum) ({ baseUrl: BASE_URL, setupSecret, directUrl = BASE_URL } = forum);
  assert.ok(BASE_URL, "run this with `pnpm e2e`");
  browser = await playwright[BROWSER].launch(OPTIONS);
}
export const closeBrowser = () => browser?.close();

// A member in their own browser context, so cookies never mix. Only our own
// throwaway forum is reachable: /admin, for one, sends you to the real site.
// A blob: never leaves the browser, but WebKit asks about those too.
export async function visitor(options) {
  const context = await browser.newContext({ ignoreHTTPSErrors: BASE_URL.startsWith("https:"), ...options });
  await context.route((url) => url.origin !== BASE_URL && url.protocol !== "blob:", (route) => route.abort());
  const page = await context.newPage();
  if (BROWSER === "chromium" && process.env.E2E_COVERAGE_DIR) await watchTouches(context, page, (key) => { touched.push(key); });
  await page.goto(BASE_URL + "/api/version");
  const send = async (method, path, body, upload) => page.evaluate(async (call) => {
    const session = await (await fetch("/api/session")).json();
    const headers = { "X-CSRF-Token": session.csrfToken };
    let payload;
    if (call.upload) {
      const bytes = Uint8Array.from(atob(call.upload.base64), (char) => char.charCodeAt(0));
      payload = new FormData();
      payload.append(call.upload.field, new File([bytes], "pic.png", { type: "image/png" }));
    } else if (call.body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(call.body);
    }
    const reply = await fetch(call.path, { method: call.method, headers, body: payload });
    const text = await reply.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      // an empty or non-JSON answer
    }
    return { status: reply.status, data, text };
  }, { method, path, body, upload });
  const expectStatus = async (status, method, path, body, upload) => {
    const reply = await send(method, path, body, upload);
    assert.equal(reply.status, status, `${method} ${path} answered ${reply.status}: ${reply.text.slice(0, 300)}`);
    return reply.data;
  };
  const get = (path) => page.evaluate(async (where) => (await fetch(where)).json(), path);
  return { page, expectStatus, get, close: () => context.close() };
}

export async function signUp(member, username) {
  const made = await member.expectStatus(201, "POST", "/api/auth/register", {
    username, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true },
  });
  assert.equal(made.user.username, username);
}

// Nobody can sign up before there's an owner. For specs that run on their own;
// two that start together may both find nobody, and the first one wins.
export async function ownerIsSetUp() {
  const owner = await visitor();
  const isMissing = async () => (await owner.get("/api/setup/status")).required;
  if (await isMissing()) {
    await everythingOn({ baseUrl: directUrl, setupSecret });
    try {
      await owner.expectStatus(201, "POST", "/api/setup", { username: "e2eowner", password: PASSWORD, setupKey: setupSecret });
    } catch (error) {
      if (await isMissing()) throw error;
    }
  }
  await owner.close();
}
