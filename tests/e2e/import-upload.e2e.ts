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
// the browser, the pieces go up, the every-minute cron writes them in, and
// an old topic link lands on the imported post.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import { after, test } from "node:test";
import { join } from "node:path";
import { BASE_URL, closeBrowser, PASSWORD, Person } from "./browser.ts";
import { ROOT } from "./server.ts";

const BACKUP = join(ROOT, "tests", "fixtures", "import-mybb", "mybb18-phpmyadmin.sql");
const MAX_TICKS = 20;
// Node asks the system for a name's address, and not every machine knows
// *.localhost (browsers do), so what this file fetches itself goes by number.
const LOOPBACK = `http://127.0.0.1:${new URL(BASE_URL).port}`;

after(closeBrowser);

const cronTick = async (): Promise<void> => {
  const answer = await fetch(`${LOOPBACK}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`);
  assert.equal(answer.status, 200, `cron: ${answer.status} ${await answer.text()}`);
};

/** The panel's host keeps its own session, so the owner signs in there too. */
async function openImportPage(me: Person): Promise<void> {
  await me.page.goto(`${BASE_URL}/admin/import`, { waitUntil: "domcontentloaded" });
  await me.settle();
  const signIn = me.page.locator("main").getByRole("link", { name: "sign in" });
  if (await signIn.count()) await signIn.click();
  await me.page.locator(".community-import").waitFor();
  await me.settle();
}

/** Runs `pnpm import:run` for real, typing the key, a yes to "no add-on hid
 *  things", and a yes to start. */
async function importRun(file: string, forum: string, key: string): Promise<{ code: number; said: string }> {
  const child = spawn(process.execPath, [join(ROOT, "scripts", "import-run.ts"), file, forum], { stdio: ["pipe", "pipe", "pipe"] });
  child.stdin.end(`${key}\ny\ny\n`);
  const [out, err, code] = await Promise.all([
    text(child.stdout), text(child.stderr), new Promise<number>((resolve) => { child.on("close", (n) => { resolve(n ?? 1); }); }),
  ]);
  return { code, said: out + err };
}

test("the owner uploads an old MyBB backup and its topics come in", async () => {
  const me = await Person.open("owner", "owner");
  await me.run("import-upload", async () => {
    const { page } = me;
    await openImportPage(me);
    const panel = page.locator(".community-import");
    const form = panel.locator(".import-upload");
    // NodeBB asks for an address instead of a file, and says what's wrong with one.
    await panel.getByRole("button", { name: "NodeBB" }).click();
    await form.locator("input[type=url]").fill("http://old.example.com");
    for (const box of await form.locator("input[type=checkbox]").all()) await box.check();
    me.allow({ method: "POST", path: /^\/api\/admin\/import\/nodebb\/start$/, status: 400 });
    const refused = await me.write("POST", /^\/api\/admin\/import\/nodebb\/start$/, () => form.getByRole("button", { name: "start reading the forum" }).click());
    assert.equal(refused.status, 400);
    await form.getByText("real web address, starting with https://").waitFor();
    if (process.env.IMPORT_SHOT) await page.screenshot({ path: process.env.IMPORT_SHOT, fullPage: true });
    await panel.getByRole("button", { name: "MyBB" }).click();
    await form.locator("input[type=file]").setInputFiles(BACKUP);
    await form.locator("input[type=text], input:not([type])").first().fill("Old Place");
    for (const box of await form.locator("input[type=checkbox]").all()) await box.check();
    await form.getByRole("button", { name: "start reading the backup" }).click();
    // This backup has no list of its add-ons, so the owner is asked first.
    await form.getByText("one check first").waitFor();
    if (process.env.IMPORT_SHOT) await page.screenshot({ path: process.env.IMPORT_SHOT.replace(/\.png$/, "-addons.png"), fullPage: true });
    await form.getByLabel("this backup has no list of its add-ons").check();
    await form.getByRole("button", { name: "start reading the backup" }).click();
    await panel.locator("h3", { hasText: "Old Place" }).waitFor();
    await me.expectClean("uploading the backup");

    const started = await me.write("POST", /^\/api\/admin\/import\/go$/, () => panel.locator("button.button").first().click());
    assert.ok(started.ok, `starting: ${started.status} ${started.text}`);
    const forumLink = panel.locator("a[href='/']");
    for (let tick = 0; tick < MAX_TICKS && await forumLink.count() === 0; tick += 1) {
      await cronTick();
      await page.reload({ waitUntil: "domcontentloaded" });
      await panel.locator("h3").first().waitFor();
    }
    assert.equal(await forumLink.count(), 1, `not done after ${MAX_TICKS} ticks: ${await panel.innerText()}`);
    await me.expectClean("importing");

    // An old member gets their account back through the owner's link.
    const claims = panel.locator(".import-claim");
    await claims.locator("input[type=search]").fill("bob");
    await claims.getByRole("button", { name: "search" }).click();
    const row = claims.locator("li", { hasText: "Bob" });
    await row.getByRole("button", { name: "copy link" }).click();
    await row.locator("input:visible").waitFor();
    const link = await row.locator("input").inputValue();
    await me.expectClean("making a member link");
    const bob = await Person.open("bob");
    await bob.run("import-claim", async () => {
      const at = new URL(link);
      await bob.goto(at.pathname + at.hash);
      await bob.page.fill("#reset-password", PASSWORD);
      const claimed = await bob.write("POST", /^\/api\/auth\/claim$/, () => bob.page.locator("form:has(#reset-password) button[type=submit]").click());
      assert.equal(claimed.status, 200, claimed.text);
      assert.equal(await bob.page.inputValue("#signin-username"), "Bob", "the name is filled in for them");
      await bob.page.fill("#signin-password", PASSWORD);
      const signedIn = await bob.write("POST", /^\/api\/auth\/login$/, () => bob.page.click('form:has(#signin-username) button:has-text("sign in")'));
      assert.equal(signedIn.status, 200, signedIn.text);
      await bob.expectClean("claiming an old account");
    });

    await me.goto("/showthread.php?tid=1");
    assert.match(page.url(), /\/posts\/\d+/, "the old topic link redirects");
    await page.locator("article.post-card").first().waitFor();
    await me.expectClean("following an old link");
  });
});

test("one command with the page's one-time key does the same", async () => {
  const me = await Person.open("owner", "owner");
  await me.run("import-command", async () => {
    const { page } = me;
    await openImportPage(me);
    const panel = page.locator(".community-import");
    await panel.getByRole("button", { name: "bring in another one" }).click();
    await panel.getByRole("button", { name: "MyBB" }).click();
    const form = panel.locator(".import-upload");
    await form.locator("input[type=text], input:not([type])").first().fill("Command Place");
    for (const box of await form.locator("input[type=checkbox]").all()) await box.check();
    const box = form.locator(".import-command");
    await box.locator("summary").click();
    await box.getByRole("button", { name: "make my command" }).click();
    const key = await box.locator("input").inputValue();
    assert.match(await box.locator("code").innerText(), /^pnpm import:run backup\.sql http/);
    await me.expectClean("making the command");
    const ran = await importRun(BACKUP, LOOPBACK, key);
    assert.equal(ran.code, 0, ran.said);
    assert.match(ran.said, /started!/);
    assert.ok(!ran.said.includes(key), "the key is never printed");
  });
});
