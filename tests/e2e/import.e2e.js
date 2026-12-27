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

// An owner brings an old forum in through the real page: the reader runs in
// the browser, the owner answers what the backup can't say, the pieces go up,
// the every-minute timer writes them in, and an old link finds its topic.
/* global document, innerWidth */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { after, before, test } from "node:test";
import { TOTP_STEP, totpAt } from "../../api/core/totp.js";
import { ROOT } from "./server.js";
import { BASE_URL, closeBrowser, openBrowser, ownerIsSetUp, PASSWORD, visitor } from "./visitor.js";

const BACKUP = join(ROOT, "tests", "fixtures", "import-mybb", "mybb18-phpmyadmin.sql");
const MAX_TICKS = 20;
const START = "start reading the backup";
// Browsers know every *.localhost; Node asks the system, which may not.
const loopback = () => `http://127.0.0.1:${new URL(BASE_URL).port}`;
let owner;
let secret;

// Each code works once, so the second one is the next step's.
const codeAt = (later) => totpAt(secret, Math.floor(Date.now() / 1000) + later);

before(async () => {
  await openBrowser();
  await ownerIsSetUp();
  owner = await visitor();
  await owner.expectStatus(200, "POST", "/api/auth/login", { username: "e2eowner", password: PASSWORD });
  await owner.expectStatus(200, "POST", "/api/me/facts", { country: "CA", age: { birthYear: 1990, birthMonth: 5 } });
  // Admin tools open only for an owner with two-factor sign-in.
  ({ secret } = await owner.expectStatus(200, "POST", "/api/me/totp/setup", { currentPassword: PASSWORD }));
  await owner.expectStatus(200, "POST", "/api/me/totp/confirm", { code: await codeAt(0) });
  // The whole import ships switched off.
  await owner.expectStatus(404, "GET", "/api/admin/import/status");
  await switchImport(true);
});
/** The next files start with this forum: switch off, no tags from the boards, no second step. */
async function cleanUp() {
  await switchImport(false);
  const { tags } = await owner.expectStatus(200, "GET", "/api/tags");
  for (const { id } of tags) await owner.expectStatus(200, "DELETE", `/api/admin/tags/${id}`);
  await owner.expectStatus(200, "POST", "/api/me/totp/disable", { currentPassword: PASSWORD, code: await codeAt(TOTP_STEP) });
}
after(() => cleanUp().finally(closeBrowser));

const switchImport = (enabled) => owner.expectStatus(200, "PUT", "/api/admin/modules", { id: "community-import", enabled });
const panel = () => owner.page.locator(".community-import");

async function openImportPage() {
  await owner.page.goto(`${BASE_URL}/admin/import`);
  await panel().waitFor();
}

const chunksSent = () => {
  const sent = [];
  owner.page.on("request", (request) => { if (request.url().includes("/upload/chunk")) sent.push(request.url()); });
  return sent;
};
const shot = async (name) => {
  if (process.env.E2E_SHOTS) await owner.page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}.png`), fullPage: true });
};
const press = (name) => panel().getByRole("button", { name, exact: true }).click();
const tickAgreements = async () => {
  for (const box of await panel().locator(".import-consents input[type=checkbox]:visible").all()) await box.check();
};

test("NodeBB asks for an address, and says what's wrong with one", async () => {
  await openImportPage();
  await shot("discord");
  await press("NodeBB");
  await panel().getByLabel("your old forum's address").fill("http://old.example.com");
  await tickAgreements();
  await press("start reading the forum");
  await panel().getByText("real web address, starting with https://").waitFor();
  await shot("nodebb");
});

test("a backup without a list of add-ons: two questions, and only a clear yes goes on", async () => {
  const { page } = owner;
  const sent = chunksSent();
  await openImportPage();
  await press("MyBB");
  await press(START);
  await panel().locator("[role=status]", { hasText: "backup file" }).first().waitFor();
  await panel().getByLabel("backup file").setInputFiles(BACKUP);
  await panel().getByLabel("your community's name").fill("Old Place");
  await panel().getByLabel("your old forum's address, so pictures").fill("");
  await tickAgreements();
  await press(START);
  await panel().getByText("one check first").waitFor();
  await shot("addons");
  await panel().getByLabel("this backup has no list of its add-ons").check();
  await press(START);

  await panel().getByText("one more check").waitFor();
  const sample = panel().locator(".import-sample");
  assert.equal(await sample.locator("a[href]").count(), 0, "no address yet, so nothing to open");
  await sample.getByLabel("your old forum's address").fill("https://old.example.com/forum/");
  const links = await sample.locator("a[href]").evaluateAll((all) => all.map((link) => link.href));
  assert.ok(links.length > 0);
  for (const link of links) assert.match(link, /^https:\/\/old\.example\.com\/forum\/\w/);
  await shot("sample");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "fits on a phone");
  await shot("sample-phone");
  await page.setViewportSize({ width: 1280, height: 720 });

  await press(START);
  await panel().getByText("pick your answer").waitFor();
  for (const answer of ["i'm not sure.", "no, some of it isn't there."]) {
    await sample.getByLabel(answer).check();
    await press(START);
    await panel().getByText("then this backup stays put").waitFor();
  }
  assert.deepEqual(sent, [], "nothing was sent");
  await sample.getByLabel("yes. signed out").check();
  await press(START);
  await panel().locator("h3", { hasText: "Old Place" }).waitFor();
  await panel().getByRole("button", { name: "bring it in" }).waitFor();
  assert.ok(sent.length > 0);
  await shot("scanned");
});

test("it comes in, an old member gets back in, and an old link finds its topic", async () => {
  const { page } = owner;
  await press("bring it in");
  await panel().getByText("copying…").waitFor();
  const forum = panel().locator("a[href='/']");
  for (let tick = 0; tick < MAX_TICKS && await forum.count() === 0; tick += 1) {
    const answer = await fetch(`${loopback()}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
    assert.equal(answer.status, 200, await answer.text());
    await openImportPage();
  }
  assert.equal(await forum.count(), 1, `not done: ${await panel().innerText()}`);

  await panel().getByLabel("username").fill("bob");
  await panel().getByLabel("username").press("Enter");
  const row = panel().locator(".import-claim li", { hasText: "Bob" });
  await row.getByRole("button", { name: "copy link" }).click();
  await row.locator("input:visible").waitFor();
  assert.match(await row.locator("input").inputValue(), /\/.+#.+/);
  await shot("done");

  await page.goto(`${BASE_URL}/showthread.php?tid=1`);
  assert.match(page.url(), /\/posts\/\d+/);
});

test("one command with the page's one-time key does the same", async () => {
  await openImportPage();
  await press("bring in another one");
  await press("MyBB");
  await panel().getByLabel("your community's name").fill("Command Place");
  await tickAgreements();
  await panel().locator(".import-command summary").click();
  await press("make my command");
  const key = await panel().getByLabel("your key").inputValue();
  assert.match(await panel().locator("code").innerText(), /^pnpm import:run backup\.sql http/);
  await shot("command");

  const child = spawn(process.execPath, [join(ROOT, "scripts", "import-run.js"), BACKUP, loopback()]);
  // The key, no add-on hid things, the sample looks the same, start.
  child.stdin.end(`${key}\ny\ny\ny\n`);
  const [out, err, code] = await Promise.all([text(child.stdout), text(child.stderr), new Promise((done) => { child.on("close", done); })]);
  assert.equal(code, 0, out + err);
  assert.match(out, /started!/);
  assert.ok(!(out + err).includes(key), "the key is never printed");
});
