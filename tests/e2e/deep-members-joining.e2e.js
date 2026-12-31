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

// Joining, closely: exactly how old somebody has to be and where, the boxes to
// tick, the password meter, and what a parent's link can and can't do.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser, PASSWORD, Person } from "./browser.js";
import { allFine, does, nowSeconds, reads, turnedDown } from "./deep-members-kit.js";
import { eventually, unique } from "./kit.js";
import { signIn } from "./people.js";
import { changeRows } from "./rows.js";
import { kidAccount, kidRow, openParentPage, parentLink, pressParentButton } from "./visitor-kit.js";

after(closeBrowser);

const joining = (username, birthYear, birthMonth, country) => ({
  username, password: PASSWORD, region: "", age: { birthYear, birthMonth },
  consent: { country, agree: true, terms: true, privacy: true, overseas: true },
});

test("thirteen is old enough, a month short of it isn't, and Korea asks for fourteen", async () => {
  const person = await Person.open("visitor-ages");
  await person.run("ages", async () => {
    const now = new Date();
    const year = now.getUTCFullYear();
    const no = "sorry, you can't make an account on wempo's forum.";
    const register = "/api/auth/register";
    await turnedDown(person, "13 this very month, maybe not yet", "POST", register, joining(unique("month"), year - 13, now.getUTCMonth() + 1, "CA"), 403, no);
    // Born in a December fourteen years back: 13 for sure, all year long, and never 14.
    await turnedDown(person, "13 in Korea", "POST", register, joining(unique("korea"), year - 14, 12, "KR"), 403, no);
    await turnedDown(person, "no birthday", "POST", register, joining(unique("none"), year, 13, "CA"), 400);
    const name = unique("teen");
    await does(person, "POST", register, joining(name, year - 14, 12, "CA"), 201);
    assert.equal((await reads(person, "/api/session")).user.username, name);
    await allFine(person, "joining at thirteen");
  });
});

test("where every consent has its own box, one box ticks them all, and the meter follows the password", async () => {
  const person = await Person.open("visitor-boxes");
  await person.run("consent-boxes", async () => {
    const page = person.page;
    await person.goto("/register");
    await page.selectOption("#signup-consent-country", { label: "South Korea" });
    const all = page.locator("#signup-consent-agreeAll");
    const items = ["terms", "privacy", "overseas"].map((name) => page.locator(`#signup-consent-${name}`));
    const ticked = async () => [await all.isChecked(), ...await Promise.all(items.map((box) => box.isChecked()))];
    await all.check();
    assert.deepEqual(await ticked(), [true, true, true, true]);
    await items[1].uncheck();
    assert.deepEqual(await ticked(), [false, true, false, true], "still ticked as all with one missing");
    await items[1].check();
    assert.deepEqual(await ticked(), [true, true, true, true]);
    await all.uncheck();
    assert.deepEqual(await ticked(), [false, false, false, false]);
    await page.selectOption("#signup-consent-country", { label: "Canada" });
    await page.locator("#signup-consent-agree").waitFor();
    assert.equal(await all.count(), 0);

    const field = page.locator("#signup-password");
    const meter = page.locator(".strength-meter meter");
    const verdict = page.locator(".strength-verdict");
    const shows = async (password, score) => {
      await field.fill(password);
      await verdict.filter({ hasText: say(`security.strength${score}`) }).waitFor();
      assert.equal(await meter.evaluate((element) => element.value), score, `the meter for ${password}`);
    };
    await shows("password", 0);
    await shows("vK9#tq2!Zw7@pL4$xN8", 4);
    await field.fill("");
    await eventually("an empty box still has a verdict", async () => await verdict.innerText() === "");
    assert.equal(await meter.evaluate((element) => element.value), 0);
    await allFine(person, "the sign-up form");
  });
});

test("a parent's link works once and in time, and pausing stops a kid from posting but not from reading", async () => {
  const kid = await kidAccount("kiddo");
  const parent = await Person.open("visitor-parent");
  const child = await Person.open(kid.username);
  await parent.run("kid-parent", async () => {
    try {
      await signIn(child, kid.username);
      const post = (body) => ({ body, board: "general" });
      await turnedDown(child, "a kid posting an address", "POST", "/api/posts", post("write me at kid@example.com"), 400, "keep your info private!");
      // Not with the name in it: seven digits in a row would pass for a phone number.
      await does(child, "POST", "/api/posts", post("hello from a kid"), 201);

      const expired = "that link has expired or was already used. ask for a new one.";
      const tokenOf = async () => (await parentLink(kid)).split("token=")[1];
      const late = await tokenOf();
      await changeRows(["UPDATE kid_tokens SET created_at = ?, expires_at = ? WHERE user_id = ?", nowSeconds() - 1900, nowSeconds() - 5, kid.id]);
      await parent.goto("/tags");
      await turnedDown(parent, "reading with an old link", "GET", `/api/kids/parent?token=${late}`, {}, 410, expired);
      const once = await tokenOf();
      await turnedDown(parent, "deleting without the tick", "POST", "/api/kids/parent", { token: once, action: "delete" }, 400, "tick the box to confirm");
      await turnedDown(parent, "the same link again", "POST", "/api/kids/parent", { token: once, action: "delete", confirm: true }, 410, expired);
      assert.equal((await kidRow(kid)).status, "live");

      await openParentPage(parent, kid);
      await pressParentButton(parent, say("kids.actionSuspend"), 200);
      assert.equal((await kidRow(kid)).status, "suspended", "the account isn't paused");
      await turnedDown(child, "posting while paused", "POST", "/api/posts", post("still here"), 403, "your grown-up paused this account for now. you can still read.");
      await reads(child, "/api/posts");
      await openParentPage(parent, kid);
      await parent.page.getByText(say("kids.parentStatus", { status: say("kids.statusSuspended") })).waitFor();
      await pressParentButton(parent, say("kids.actionResume"), 200);
      await does(child, "POST", "/api/posts", post("back again"), 201);
      await allFine(child, "a kid whose account was paused");
      await allFine(parent, "the parent page");
    } finally {
      await child.close();
    }
  });
});
