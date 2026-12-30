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

// The owner's own words in the optional features: a text in one language only,
// profile questions in their order and at their limits, starting texts for
// boards, API keys, and the small forms that show what fits.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { asks, isTold, newMember, now, openAdmin, openOwner, unique, withPeople } from "./deep-staff-kit.js";
import { eventually } from "./kit.js";
import { cleanUp, deskPage, ownerAtDesk } from "./owner-kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("a changed text belongs to its language, falls back to English, and is found by the owner's own words", async () => {
  // Shown only when the gallery is down, so nobody else reads them meanwhile.
  const [KEY, OTHER] = ["traditions.galleryLoadFailed", "traditions.galleryEmpty"];
  const TEXTS = "/api/admin/site-texts";
  const [english, german] = [unique("away"), unique("weg")];
  const owner = await ownerAtDesk("owner-languages");
  const put = (body, status = 200) => asks(owner, "PUT", TEXTS, body, status);
  // The browser keeps an answer for a few minutes: another address each time.
  let asked = 0;
  const publicTexts = (locale) => asks(owner, "GET", `/api/site-texts?locale=${locale}&n=${asked += 1}`);
  try {
    await owner.run("languages", async () => {
      await put({ locale: "en", key: KEY, value: english });
      await put({ locale: "de", key: KEY, value: german });
      await put({ locale: "en", key: OTHER, value: "x".repeat(1000) });
      await isTold(owner, 400, "1 to 1000 characters", "PUT", TEXTS, { locale: "en", key: OTHER, value: "x".repeat(1001) });
      await isTold(owner, 400, "doesn't look right", "PUT", TEXTS, { locale: "../en", key: KEY, value: "x" });
      const [de, fr, odd] = [await publicTexts("de"), await publicTexts("fr"), await publicTexts("??")];
      assert.deepEqual([de.locale, de.texts[KEY], de.fallback[KEY], de.texts[OTHER]], ["de", german, english, undefined]);
      assert.deepEqual([fr.locale, fr.texts[KEY], fr.fallback[KEY]], ["fr", undefined, english]);
      assert.deepEqual([odd.locale, odd.texts[KEY]], ["en", english]);

      const { page } = owner;
      const search = page.locator(".site-texts-search");
      const found = page.locator(".site-texts-results .site-text-row");
      const changed = page.locator(".site-texts-changed .site-text-row").filter({ hasText: KEY });
      const box = changed.locator(".site-text-input");
      await deskPage(owner, "site-texts", "customize text");
      await search.fill(english);
      await found.first().waitFor();
      assert.deepEqual(await found.locator(".site-text-key").allInnerTexts(), [KEY], "found by the owner's own words");
      await search.fill("the");
      await eventually("thirty results", async () => (await found.count()) > 1);
      assert.equal(await found.count(), 30, "no more than thirty at once");
      await search.fill("");
      assert.equal(await found.count(), 0);

      // Switching languages: the list has that language's own changes.
      const shows = (value) => eventually(`the changed text is ${value}`, async () => (await changed.count()) === 1 && (await box.inputValue()) === value);
      await shows(english);
      await page.locator(".site-texts-locale").selectOption("de");
      await shows(german);
      const better = unique("besser");
      await box.fill(better);
      const saved = await owner.write("PUT", /^\/api\/admin\/site-texts$/, () => changed.locator(".site-text-save").click());
      assert.equal(saved.status, 200, saved.text);
      await shows(better);
      await page.locator(".site-texts-locale").selectOption("en");
      await shows(english);
      await owner.expectClean("changing a text in another language");

      const row = `${TEXTS}?locale=de&key=${KEY}`;
      await asks(owner, "DELETE", row);
      await asks(owner, "DELETE", row, {}, 404);
      assert.equal((await publicTexts("de")).texts[KEY], undefined);
      assert.equal((await publicTexts("en")).texts[KEY], english, "the English one stays");
    });
  } finally {
    await cleanUp(async (person) => {
      for (const [locale, key] of [["en", KEY], ["de", KEY], ["en", OTHER]]) await callAs(person, "DELETE", `${TEXTS}?locale=${locale}&key=${key}`);
    });
  }
});

test("profile questions keep the owner's order, their limits and their switches, and a choice that's gone isn't shown", async () => {
  const FIELDS = "/api/admin/user-fields";
  const [owner, me, reader] = [await openOwner(), await newMember("answers"), await newMember("fieldreader")];
  const made = [];
  try {
    await withPeople("profile questions", [owner, me.person, reader.person], async () => {
      const add = async (field) => {
        const { id } = await asks(owner, "POST", FIELDS, field, 201);
        made.push(id);
        return id;
      };
      const text = await add({ label: unique("zz motto"), kind: "text" });
      const pick = await add({ label: unique("mm pet"), kind: "dropdown", options: ["cat", "dog", "fish"] });
      const once = await add({ label: unique("aa once"), kind: "text", editable: false });
      const mine = async () => asks(me.person, "GET", "/api/me/user-fields");
      assert.deepEqual((await mine()).fields.map(({ id }) => id).filter((id) => made.includes(id)), [text, pick, once], "in the order they were made");
      const no = (options) => isTold(owner, 400, "2 to 20 different choices", "POST", FIELDS, { label: "nope", kind: "dropdown", options });
      await no(["cat", "Cat"]);
      await no(["cat"]);
      await no(Array.from({ length: 21 }, (_, index) => `choice ${index}`));
      await isTold(owner, 400, "1 to 50 characters", "POST", FIELDS, { label: "n".repeat(51), kind: "text" });

      const long = "m".repeat(200);
      await asks(me.person, "PUT", "/api/me/user-fields", { values: { [text]: long, [pick]: "dog", [once]: "for good" } });
      await isTold(me.person, 400, "doesn't take that answer", "PUT", "/api/me/user-fields", { values: { [text]: `${long}m` } });
      const profile = async () => (await asks(reader.person, "GET", `/api/user-fields/u/${me.username}`)).fields.map(({ id, value }) => [id, value]);
      assert.deepEqual(await profile(), [[text, long], [pick, "dog"], [once, "for good"]]);

      // A new name leaves every switch as it was.
      const renamed = await asks(owner, "PATCH", `${FIELDS}/${once}`, { label: "aa only once" });
      assert.deepEqual([renamed.label, renamed.editable, renamed.showOnProfile], ["aa only once", false, true]);
      await isTold(me.person, 403, "can't be changed once it's filled in", "PUT", "/api/me/user-fields", { values: { [once]: "again" } });
      await asks(owner, "PATCH", `${FIELDS}/${pick}`, { options: ["cat", "fish"] });
      assert.deepEqual(await profile(), [[text, long], [once, "for good"]], "an answer that's no longer on the list");
      assert.equal((await mine()).values[pick], undefined);
      await isTold(owner, 400, "doesn't fit the field", "PATCH", `${FIELDS}/${pick}`, { options: ["fish"] });
      const { fields } = await asks(owner, "GET", FIELDS);
      assert.deepEqual(fields.filter(({ id }) => made.includes(id)).map(({ filled }) => filled), [1, 1, 1]);
    });
  } finally {
    await cleanUp(async (person) => { for (const id of made) await callAs(person, "DELETE", `${FIELDS}/${id}`); });
  }
});

test("a staff board's starting text is told to staff only, and fits 5000 characters", async () => {
  const PATH = "/api/admin/board-templates";
  const [admin, me] = [await openAdmin(), await newMember("notstaff")];
  const [staffText, openText] = [`news ${unique("start")}`, `${unique("bug")} `.padEnd(5000, "b")];
  try {
    await withPeople("board templates", [admin, me.person], async () => {
      const save = (board, template, status = 200) => asks(admin, "PUT", `${PATH}?board=${board}`, { template }, status);
      await save("updates", staffText);
      await save("game-dev", openText);
      const templates = async (person) => (await asks(person, "GET", "/api/board-templates")).templates;
      const [forStaff, forMember] = [await templates(admin), await templates(me.person)];
      assert.deepEqual([forStaff.updates, forStaff["game-dev"]], [staffText, openText]);
      assert.deepEqual([forMember.updates, forMember["game-dev"]], [undefined, openText], "a member hears about a board they can't post on");
      await isTold(admin, 400, "5000 characters max", "PUT", `${PATH}?board=game-dev`, { template: `${openText}b` });
      await isTold(admin, 400, "pick one of the boards.", "PUT", `${PATH}?board=nowhere`, { template: "x" });
      await save("game-dev", "   ");
      assert.equal((await templates(me.person))["game-dev"], undefined, "an empty one is taken away");
    });
  } finally {
    await cleanUp(async (person) => { for (const board of ["updates", "game-dev"]) await callAs(person, "DELETE", `${PATH}?board=${board}`); });
  }
});

test("an API key's name fits 40 characters, and a banned member's key stops working", async () => {
  const me = await newMember("scripter");
  await withPeople("api keys", [me.person], async () => {
    const make = (name, status) => asks(me.person, "POST", "/api/api-keys", { name, scopes: ["whoami"] }, status);
    const { token } = await make("k".repeat(40), 201);
    await isTold(me.person, 400, "up to 40 characters", "POST", "/api/api-keys", { name: "k".repeat(41), scopes: ["whoami"] });
    const whoAmI = (key) => me.person.page.evaluate(async (bearer) => {
      const answer = await fetch("/api/key/whoami", { credentials: "omit", headers: { authorization: `Bearer ${bearer}` } });
      return { status: answer.status, data: await answer.json() };
    }, key);
    const { status, data } = await whoAmI(token);
    assert.deepEqual([status, data.username, data.role, data.scopes], [200, me.username, "member", ["whoami"]]);
    me.person.allow({ method: "GET", path: /^\/api\/key\/whoami$/, status: 401 });
    assert.equal((await whoAmI(`${token.slice(0, -4)}AAAA`)).status, 401, "a key that was never made");
    await me.person.settle();
    await me.person.expectClean("using a key");
    await changeRows(["INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'made for a check', ?)", me.id, now()]);
    me.person.allow({ method: "GET", path: /^\/api\/key\/whoami$/, status: 403 });
    assert.equal((await whoAmI(token)).status, 403, "a banned member's key still works");
  });
});

test("the watched-word form asks for a replacement only when there is one, and the Discord bot link can only read", async () => {
  const owner = await ownerAtDesk("owner-small-forms");
  await owner.run("small-forms", async () => {
    const { page } = owner;
    await deskPage(owner, "watched-words", "watched words");
    const replacement = page.locator(".watched-words-form [name=replacement]");
    for (const [action, asksForMore] of [["block", false], ["replace", true], ["flag", false], ["link", true], ["require_approval", false]]) {
      await page.locator(".watched-words-action").selectOption(action);
      assert.equal(await replacement.isVisible(), asksForMore, `the second box for ${action}`);
    }
    await deskPage(owner, "import");
    const id = page.locator(".import-field", { hasText: say("import.bot.appId") }).locator("input");
    const invite = page.getByText(say("import.bot.invite"), { exact: true });
    for (const wrong of ["1".repeat(14), "1".repeat(26), "not a number"]) {
      await id.fill(wrong);
      assert.equal(await invite.isVisible(), false, `a link for "${wrong}"`);
    }
    await id.fill(` ${"1".repeat(15)} `);
    const link = new URL(await invite.getAttribute("href"));
    // View channels and read message history, and nothing else.
    assert.deepEqual([await invite.isVisible(), link.host, link.searchParams.get("client_id"), link.searchParams.get("permissions")],
      [true, "discord.com", "1".repeat(15), String(1024 + 65_536)]);
    const sources = page.locator(".import-sources button");
    assert.deepEqual(await sources.evaluateAll((all) => all.map((one) => one.getAttribute("aria-pressed") === "true").filter(Boolean).length), 1);
    await sources.nth(1).click();
    assert.deepEqual(await sources.evaluateAll((all) => all.map((one) => one.getAttribute("aria-pressed")).slice(0, 2)), ["false", "true"]);
    assert.equal(await id.count(), 0, "the bot steps are Discord's");
    await owner.expectClean("the small forms");
  });
});
